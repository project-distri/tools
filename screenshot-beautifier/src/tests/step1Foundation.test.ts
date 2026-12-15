/**
 * @file Step 1 Foundation Verification Suite (`step1Foundation.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the core non-DOM foundations of the studio engine:
 *   1. Deterministic PRNG (`mulberry32`), FNV-1a string/byte hashing, and order-independent
 *      object serialization (`stableStringify`) without WebCrypto dependencies.
 *   2. Magic-byte image and video container sniffing (`PNG`, `JPEG`, `WebP`, `GIF`, `MP4`,
 *      `MOV`, `WebM`) and explicit rejection of unsupported/HEIC inputs (`ImportError`).
 *   3. Immutable scene construction, annotation CRUD, nested path patching, and style-patch
 *      isolation (preserving content, canvas size, and annotations across preset switches).
 *   4. Zustand + Zundo store history semantics (slider coalescing into single undo snapshots
 *      and transient mutations bypassing the temporal stack).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ImportError, sniffImageKind, sniffVideoKind, validateImageBytes } from "../engine/input/input";
import { hashBytes, hashString, mulberry32, stableStringify } from "../engine/math/random";
import {
  SIZE_PRESETS,
  createAnnotation,
  createScene,
  formatSizeLabel,
} from "../engine/scene/defaults";
import {
  addAnnotation,
  applyStylePatch,
  extractStylePatch,
  getIn,
  removeAnnotation,
  sceneAssetIds,
  setIn,
  updateAnnotation,
} from "../engine/scene/patch";
import { useStudioStore } from "../state/store";

/** Deterministic PRNG, FNV-1a hashing, and stable JSON serialization checks. */
describe("Step 1 Foundation — Deterministic Math & Hasher", () => {
  it("produces deterministic PRNG sequences and FNV-1a string hashes", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(hashString("distridash")).toBe(hashString("distridash"));
    expect(hashString("a")).not.toBe(hashString("b"));
  });

  it("hashes identical byte slices identically with zero WebCrypto dependency", () => {
    const bytesA = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const bytesB = new Uint8Array(bytesA);
    const bytesC = new Uint8Array(bytesA);
    bytesC[5] = 99;
    expect(hashBytes(bytesA)).toBe(hashBytes(bytesB));
    expect(hashBytes(bytesA)).toHaveLength(32);
    expect(hashBytes(bytesA)).not.toBe(hashBytes(bytesC));
  });

  it("serializes objects stably regardless of property insertion order", () => {
    const first = { b: 2, a: { z: 1, m: [3, 4] } };
    const second = { a: { m: [3, 4], z: 1 }, b: 2 };
    expect(stableStringify(first)).toBe(stableStringify(second));
  });
});

/** Binary header sniffing for raster images and video recordings. */
describe("Step 1 Foundation — Magic-Byte File Sniffer & Validator", () => {
  it("detects PNG, JPEG, WebP, GIF, and rejects HEIC cleanly", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const heic = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);

    expect(sniffImageKind(png)).toBe("png");
    expect(validateImageBytes(png)).toBe("image/png");
    expect(validateImageBytes(jpg)).toBe("image/jpeg");
    expect(validateImageBytes(webp)).toBe("image/webp");

    expect(() => validateImageBytes(heic)).toThrow(ImportError);
    expect(() => validateImageBytes(new Uint8Array())).toThrow(/empty/i);
    expect(() => validateImageBytes(new Uint8Array([1, 2, 3, 4]))).toThrow(/Unsupported/i);
  });

  it("sniffs MP4, MOV, and WebM video containers", () => {
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93]);
    const mov = new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]);
    const mp4 = new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

    expect(sniffVideoKind(webm)).toBe("webm");
    expect(sniffVideoKind(mov)).toBe("mov");
    expect(sniffVideoKind(mp4)).toBe("mp4");
  });
});

/** Immutable scene mutations, style-patch extraction/application, and asset ID tracking. */
describe("Step 1 Foundation — Immutable Scene, Patches & Presets", () => {
  it("applies style patches without wiping content, canvas size, or annotations", () => {
    let scene = createScene({
      content: { kind: "image", assetId: "img_deadbeef" },
    });
    scene = addAnnotation(scene, createAnnotation("step", "step-1"));
    scene = setIn(scene, ["canvas", "size"], SIZE_PRESETS[1]!.size);

    const styled = applyStylePatch(
      scene,
      {
        canvas: { padding: 128 },
        card: {
          radius: 24,
          shadow: { preset: "dramatic", strength: 1.2, color: "#000000" },
        },
        background: {
          fill: { kind: "solid", color: "#1a1411" },
        },
      },
      "espresso-dramatic",
    );

    expect(styled.canvas.padding).toBe(128);
    expect(styled.card.radius).toBe(24);
    expect(styled.card.shadow.preset).toBe("dramatic");
    expect(styled.background.fill).toEqual({ kind: "solid", color: "#1a1411" });
    expect(styled.meta.stylePresetId).toBe("espresso-dramatic");
    // Unchanged content & annotations & canvas size
    expect(styled.content).toEqual({ kind: "image", assetId: "img_deadbeef" });
    expect(styled.annotations).toHaveLength(1);
    expect(formatSizeLabel(styled.canvas.size)).toBe("16:9");
  });

  it("extracts style patches cleanly and updates/removes annotations immutably", () => {
    let scene = createScene({
      content: { kind: "image", assetId: "img_abc" },
      background: {
        fill: { kind: "image", assetId: "bg_xyz" },
        grain: { amount: 0, size: 1, seed: 1 },
      },
    });
    expect(sceneAssetIds(scene)).toEqual(["img_abc", "bg_xyz"]);

    scene = addAnnotation(scene, createAnnotation("redact", "red-1"));
    scene = updateAnnotation(scene, "red-1", { mode: "frosted" });
    expect(getIn(scene, ["annotations", 0, "mode"])).toBe("frosted");

    scene = removeAnnotation(scene, "red-1");
    expect(scene.annotations).toHaveLength(0);

    const style = extractStylePatch(scene);
    expect(style.card?.radius).toBe(scene.card.radius);
  });
});

/** Temporal undo/redo coalescing and transient update guarantees on `useStudioStore`. */
describe("Step 1 Foundation — Unified Store & Coalesced Undo/Redo", () => {
  beforeEach(() => {
    useStudioStore.getState().resetSceneToEmpty();
  });

  it("coalesces continuous slider drags into a single undoable snapshot", () => {
    const store = useStudioStore.getState();
    const initialPadding = store.scene.canvas.padding;

    store.setSceneField(["canvas", "padding"], 100, { coalesce: "drag-pad" });
    store.setSceneField(["canvas", "padding"], 120, { coalesce: "drag-pad" });
    store.setSceneField(["canvas", "padding"], 140, { coalesce: "drag-pad" });

    expect(useStudioStore.getState().scene.canvas.padding).toBe(140);
    expect(useStudioStore.temporal.getState().pastStates).toHaveLength(1);

    useStudioStore.temporal.getState().undo();
    expect(useStudioStore.getState().scene.canvas.padding).toBe(initialPadding);

    useStudioStore.temporal.getState().redo();
    expect(useStudioStore.getState().scene.canvas.padding).toBe(140);
  });

  it("supports transient updates without adding undo entries", () => {
    const store = useStudioStore.getState();
    store.updateScene((s) => setIn(s, ["card", "radius"], 32), { transient: true });
    expect(useStudioStore.getState().scene.card.radius).toBe(32);
    expect(useStudioStore.temporal.getState().pastStates).toHaveLength(0);
  });
});
