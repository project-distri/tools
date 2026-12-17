/**
 * @module tests/spanAndProject
 * Unit tests covering Zod project normalization, contiguous span clamping (`clampSpanAgainstNeighbours`),
 * gap closing, region coalescing, and clip reordering.
 */
import { describe, expect, it } from "vitest";
import {
  createEmptyProject,
  parseAndNormalizeProject,
  STUDIO_PROJECT_VERSION,
} from "../schema/project";
import {
  clampSpanAgainstNeighbours,
  closeClipGaps,
  coalesceByIdentity,
  regionIdentityKey,
  reorderClipSequence,
  rippleRegionAnchors,
  rippleRegions,
  setClipSpeedAndPack,
  splitClipAtTime,
  type ClipSpanLike,
} from "../schema/spanMath";

function makeClip(
  id: string,
  startMs: number,
  endMs: number,
  speed = 1,
  sourceStartMs = startMs
): ClipSpanLike {
  return {
    id,
    assetId: "asset_1",
    startMs,
    endMs,
    sourceStartMs,
    sourceEndMs: sourceStartMs + Math.round((endMs - startMs) * speed),
    sourceMinMs: 0,
    sourceMaxMs: 60_000,
    speed,
    muted: false,
    gain: 1,
    showSourceAudio: true,
  };
}

describe("Project schema & timeline span math (Step 2)", () => {
  it("parses empty projects and packs clip sequence gaps automatically on load", () => {
    const raw = createEmptyProject("Demo");
    raw.timeline.clipRegions = [
      makeClip("c2", 5000, 9000, 1, 5000),
      makeClip("c1", 1000, 3000, 1, 1000),
    ];

    const normalized = parseAndNormalizeProject(raw);
    expect(normalized.version).toBe(STUDIO_PROJECT_VERSION);
    expect(normalized.timeline.clipRegions[0]).toMatchObject({
      id: "c1",
      startMs: 0,
      endMs: 2000,
      sourceStartMs: 1000,
    });
    expect(normalized.timeline.clipRegions[1]).toMatchObject({
      id: "c2",
      startMs: 2000,
      endMs: 6000,
      sourceStartMs: 5000,
    });
  });

  it("coalesces only touching spans with identical semantic identity", () => {
    const idFast = regionIdentityKey({ id: "1", startMs: 0, endMs: 1000, depth: 2 });
    const idSlow = regionIdentityKey({ id: "2", startMs: 1000, endMs: 2000, depth: 1.5 });

    const merged = coalesceByIdentity([
      { id: "a", start: 0, end: 5, identity: idFast },
      { id: "b", start: 5, end: 9, identity: idFast },
      { id: "c", start: 9, end: 12, identity: idSlow },
      { id: "d", start: 14, end: 16, identity: idFast },
    ]);

    expect(merged).toHaveLength(3);
    expect(merged[0]).toEqual({ start: 0, end: 9, ids: ["a", "b"], identity: idFast });
    expect(merged[1]).toEqual({ start: 9, end: 12, ids: ["c"], identity: idSlow });
    expect(merged[2]).toEqual({ start: 14, end: 16, ids: ["d"], identity: idFast });
  });

  it("clamps dragged/resized spans against neighbours without moving walls", () => {
    // Sliding right into neighbour [5, 12] preserves move span length back toward `from` [0, 3]
    const slidRight = clampSpanAgainstNeighbours(
      { start: 3, end: 6 },
      [{ start: 5, end: 12 }],
      { start: 0, end: 3 }
    );
    expect(slidRight).toEqual({ start: 2, end: 5 });

    // Resizing right edge across [7, 12] stops flush at 7
    const resized = clampSpanAgainstNeighbours(
      { start: 1, end: 10 },
      [{ start: 0, end: 3 }, { start: 7, end: 12 }],
      { start: 3, end: 6 }
    );
    expect(resized).toEqual({ start: 3, end: 7 });
  });

  it("splits, re-speeds, reorders, and ripples modifier regions accurately", () => {
    const initial = [makeClip("c1", 0, 10_000, 1, 0)];
    let counter = 2;
    const split = splitClipAtTime(initial, 4000, () => `c${counter++}`);

    expect(split).toHaveLength(2);
    expect(split[0]).toMatchObject({ id: "c1", startMs: 0, endMs: 4000, sourceStartMs: 0, sourceEndMs: 4000 });
    expect(split[1]).toMatchObject({ id: "c2", startMs: 4000, endMs: 10_000, sourceStartMs: 4000, sourceEndMs: 10_000 });

    // Re-speed c1 to 2x -> halves timeline duration (4000 -> 2000 ms), shifting c2 to 2000..8000
    const sped = setClipSpeedAndPack(split, "c1", 2);
    expect(sped[0]).toMatchObject({ id: "c1", startMs: 0, endMs: 2000, speed: 2 });
    expect(sped[1]).toMatchObject({ id: "c2", startMs: 2000, endMs: 8000 });

    // Zoom spanning across the cut boundary ripples with the compressed c1 + shifted c2
    const zoomed = rippleRegions([{ id: "z1", startMs: 2000, endMs: 6000 }], split, sped);
    expect(zoomed).toEqual([{ id: "z1", startMs: 1000, endMs: 4000 }]);

    // Audio anchor starting on c2 shifts from 5000 -> 3000 while keeping its duration
    const anchored = rippleRegionAnchors([{ startMs: 5000, endMs: 6500 }], split, sped);
    expect(anchored).toEqual([{ startMs: 3000, endMs: 4500 }]);

    // Reorder puts c2 before c1 contiguously from t = 0
    const reordered = reorderClipSequence(sped, "c2", 0);
    expect(reordered[0]).toMatchObject({ id: "c2", startMs: 0, endMs: 6000 });
    expect(reordered[1]).toMatchObject({ id: "c1", startMs: 6000, endMs: 8000 });

    // Deleting c2 packs c1 back cleanly with zero gaps
    const afterDelete = closeClipGaps([reordered[1]!]);
    expect(afterDelete[0]).toMatchObject({ id: "c1", startMs: 0, endMs: 2000 });
  });
});
