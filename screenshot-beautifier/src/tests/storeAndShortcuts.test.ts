import { describe, expect, it } from 'vitest';
import { decodeStyleFromHash, encodeStyleToHash } from '../state/persistence';
import { useStudioStore } from '../state/store';

describe('Zustand Store, Store Compliance & Shareable Hash Roundtrip', () => {
  it('enforces Google Play 24-bit no-alpha compliance when applying store presets', () => {
    const store = useStudioStore.getState();
    store.updateDoc((d) => {
      d.background.mode = 'transparent';
      d.exportPrefs.transparentBackground = true;
    });

    store.applyPlatformPreset('google-play-phone');
    const after = useStudioStore.getState();
    expect(after.canvas.width).toBe(1080);
    expect(after.canvas.height).toBe(1920);
    expect(after.exportPrefs.noAlpha24Bit).toBe(true);
    expect(after.exportPrefs.transparentBackground).toBe(false);
    expect(after.background.mode).not.toBe('transparent');
    store.resetDocument();
  });

  it('respects layer locking, reordering, duplication & temporal single-gesture undo', () => {
    const store = useStudioStore.getState();
    store.resetDocument();
    useStudioStore.temporal.getState().clear();

    store.addLayer({
      id: 'l-lock',
      name: 'Locked Step',
      type: 'step-badge',
      zPlacement: 'above',
      visible: true,
      locked: true,
      x: 0.2,
      y: 0.2,
      w: 0.05,
      h: 0.05,
      stepNumber: 1,
      color: '#FFFFFF',
      backgroundFill: '#3B82F6',
    });

    // Attempt deletion of locked layer must preserve it
    store.selectLayer('l-lock', false);
    store.deleteSelectedLayers();
    expect(useStudioStore.getState().layers.some((l) => l.id === 'l-lock')).toBe(true);

    // Duplicate & collapse continuous gesture via temporal pause/resume
    store.duplicateLayer('l-lock');
    expect(useStudioStore.getState().layers.length).toBe(2);
    const dupId = useStudioStore.getState().layers[1]!.id;

    // Simulate single drag gesture (1st move records pre-drag snapshot, then pause until release)
    store.updateLayer(dupId, { x: 0.35 });
    useStudioStore.temporal.getState().pause();
    store.updateLayer(dupId, { x: 0.45 });
    store.updateLayer(dupId, { x: 0.6 });
    useStudioStore.temporal.getState().resume();

    expect(
      (useStudioStore.getState().layers.find((l) => l.id === dupId) as { x: number }).x
    ).toBeCloseTo(0.6, 4);

    // Single Undo restores back to before the continuous drag gesture (0.23)
    useStudioStore.temporal.getState().undo();
    expect(
      (useStudioStore.getState().layers.find((l) => l.id === dupId) as { x: number }).x
    ).toBeCloseTo(0.23, 2);

    // Ephemeral UI transitions (tab switch, tool selection, export toast) must NOT pollute undo history
    const undoDepthBeforeUi = useStudioStore.temporal.getState().pastStates.length;
    store.setUi({ inspectorTab: 'layers', activeTool: 'arrow', zoomUi: 1 });
    store.selectLayer(dupId, false);
    store.selectLayer(null);
    expect(useStudioStore.temporal.getState().pastStates.length).toBe(undoDepthBeforeUi);

    store.resetDocument();
  });

  it('round-trips complete style configuration cleanly through URL #s= hash without mutating subjects', () => {
    const store = useStudioStore.getState();
    store.resetDocument();
    store.updateDoc((d) => {
      d.background.mode = 'solid';
      d.background.solidColor = '#059669';
      d.shadow.elevation = 80;
      d.subjects[0]!.frameStyle = 'device-iphone-17-pro';
      d.subjects[0]!.tiltY = -18;
    });

    const hash = encodeStyleToHash(useStudioStore.getState());
    expect(hash.startsWith('#s=')).toBe(true);
    const decoded = decodeStyleFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.background.solidColor).toBe('#059669');
    expect(decoded!.shadow.elevation).toBe(80);
    expect(decoded!.subjectStyle?.frameStyle).toBe('device-iphone-17-pro');
    expect(decoded!.subjectStyle?.tiltY).toBe(-18);

    store.resetDocument();
  });
});
