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

    // Switching into Multi-Screen mode auto-pairs companion mobile frame so all 6 templates work immediately
    store.resetDocument();
    expect(useStudioStore.getState().subjects.length).toBe(1);
    store.setMode('multi');
    expect(useStudioStore.getState().subjects.length).toBe(2);
    expect(useStudioStore.getState().subjects[1]?.assetId).toBe('sample-mobile');

    // Continuous slider scrub pattern: commit first sample BEFORE pause(), stay paused through drag, resume() on release
    useStudioStore.temporal.getState().clear();
    const initialElevation = useStudioStore.getState().shadow.elevation;
    store.updateDoc((d) => {
      d.shadow.elevation = 20;
    });
    useStudioStore.temporal.getState().pause();
    store.updateDoc((d) => {
      d.shadow.elevation = 55;
      d.shadow.angleDeg = 135;
      d.background.grainOpacity = 0.35;
    });
    store.updateDoc((d) => {
      d.shadow.elevation = 92;
    });
    useStudioStore.temporal.getState().resume();

    expect(useStudioStore.getState().shadow.elevation).toBe(92);
    expect(useStudioStore.getState().shadow.angleDeg).toBe(135);
    expect(useStudioStore.getState().background.grainOpacity).toBe(0.35);

    // One undo reverts the entire scrubbed slider gesture cleanly back to initialElevation
    useStudioStore.temporal.getState().undo();
    expect(useStudioStore.getState().shadow.elevation).toBe(initialElevation);

    store.resetDocument();
  });
});
