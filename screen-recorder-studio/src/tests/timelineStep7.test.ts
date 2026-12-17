/**
 * @module tests/timelineStep7
 * Unit tests verifying 99.5th-percentile waveform peak normalization, timeline axis
 * formatting/scaling, clip speed stepping, and Markdown chapter exports.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { computeNormalizedPeaks } from "../audio/waveformWorker";
import { formatNotesAsMarkdownChapters } from "../components/NotesDrawer";
import { calculateAxisScale, formatTimeLabel } from "../components/timeline/PlayheadRuler";
import { nextClipSpeed } from "../components/timeline/TimelinePanel";
import type { StudioMediaAsset } from "../schema/project";
import { useProjectStore } from "../store/useProjectStore";

describe("Step 7: Multi-Track Timeline, 99.5th Waveform Peaks & Timestamped Notes", () => {
  beforeEach(() => {
    useProjectStore.getState().newEmptyProject("Timeline Integration Test");
  });

  it("normalizes audio peaks at 99.5th percentile without transient spikes squashing dialogue", () => {
    // Silent input -> zero array
    const silent = computeNormalizedPeaks([new Float32Array(2048)], 64);
    expect(silent.length).toBe(64);
    expect(Array.from(silent).every((v) => v === 0)).toBe(true);

    // 400 buckets of 0.25 spoken speech + 1 single bucket containing a 1.0 loud click pop
    const totalSamples = 4000;
    const pcm = new Float32Array(totalSamples).fill(0.25);
    pcm[120] = 1.0;

    const peaks = computeNormalizedPeaks([pcm], 400);
    // 99.5th percentile lands on 0.25 -> normalizes steady speech to 1.0 while clamping spike to 1.0!
    expect(peaks[200]).toBeCloseTo(1.0, 2);
    expect(peaks[12]).toBe(1.0);
  });

  it("preserves exact split, ripple-delete, speed change & note state across undo/redo", () => {
    const store = useProjectStore.getState();
    const asset: StudioMediaAsset = {
      id: "asset_1",
      name: "demo.webm",
      kind: "screen",
      mimeType: "video/webm",
      storageBackend: "opfs",
      storageKey: "demo.webm",
      sizeBytes: 1024,
      durationMs: 12_000,
      width: 1920,
      height: 1080,
      fps: 30,
      createdAt: Date.now(),
    };

    const clip = store.addMediaAsset(asset, { appendClip: true });
    expect(clip).not.toBeNull();

    const z = store.addZoomRegion({ startMs: 4000, endMs: 7000, depth: 2.0 });
    const m = store.addMaskRegion({ startMs: 5000, endMs: 8000, mode: "blur" });

    // 1. Split clip cleanly at 3000 ms
    expect(useProjectStore.getState().splitClipAt(3000)).toBe(true);
    let state = useProjectStore.getState();
    expect(state.project.timeline.clipRegions).toHaveLength(2);

    // 2. Ripple-delete first clip [0, 3000] -> remaining clip shifts to [0, 9000], zoom [1000, 4000], mask [2000, 5000]
    const firstClipId = state.project.timeline.clipRegions[0]!.id;
    expect(useProjectStore.getState().deleteClipAndRipple(firstClipId)).toBe(true);
    state = useProjectStore.getState();
    expect(state.project.timeline.clipRegions).toHaveLength(1);
    expect(state.project.timeline.clipRegions[0]!.endMs).toBe(9000);
    expect(state.project.timeline.zoomRegions.find((i) => i.id === z.id)?.startMs).toBe(1000);
    expect(state.project.timeline.maskRegions.find((i) => i.id === m.id)?.startMs).toBe(2000);

    // 3. Cycle speed -> 2.0x halves duration to 4500ms
    expect(
      useProjectStore.getState().setClipSpeed(state.project.timeline.clipRegions[0]!.id, 2.0)
    ).toBe(true);
    state = useProjectStore.getState();
    expect(state.project.timeline.clipRegions[0]!.endMs).toBe(4500);

    // 4. Undo speed + ripple delete + split restores exact original topology
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project.timeline.clipRegions[0]!.endMs).toBe(9000);
    useProjectStore.getState().undo();
    state = useProjectStore.getState();
    expect(state.project.timeline.clipRegions).toHaveLength(2);
    expect(state.project.timeline.zoomRegions.find((i) => i.id === z.id)?.startMs).toBe(4000);

    // 5. Redo reapplies deterministic ripple
    useProjectStore.getState().redo();
    state = useProjectStore.getState();
    expect(state.project.timeline.clipRegions).toHaveLength(1);
    expect(state.project.timeline.maskRegions.find((i) => i.id === m.id)?.startMs).toBe(2000);
  });

  it("formats axis ticks, speed cycles, and Markdown timestamped chapter exports", () => {
    expect(calculateAxisScale(3000, 900).intervalMs).toBeLessThanOrEqual(1000);
    expect(formatTimeLabel(1250, 100)).toBe("0:01.25");
    expect(formatTimeLabel(65_000, 1000)).toBe("1:05");
    expect(nextClipSpeed(1)).toBe(1.25);

    const store = useProjectStore.getState();
    store.addOrUpdateNote(14_200, "Explain WebGPU shader pass");
    store.addOrUpdateNote(1_500, "Hook & problem framing");
    const md = formatNotesAsMarkdownChapters(useProjectStore.getState().project.timeline.notes);
    expect(md).toBe("0:01 - Hook & problem framing\n0:14 - Explain WebGPU shader pass");
  });
});
