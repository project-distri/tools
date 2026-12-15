/**
 * @file Step 6 Specialized Studios & Multi-Screen Groups Suite (`step6StudiosAndGroups.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the three specialized composition subsystems and workspace mode transitions:
 *   1. Social Post & 5-Star Testimonial Engine: avatar initials, rich `@mention` / `#tag` / URL
 *      run splitting, deterministic `postLayout`, and `ContentRenderer` registration.
 *   2. Shiki Code Studio & Vector SVG Export: heuristic programming language auto-detection,
 *      highlighted line-range parsing/formatting, async Shiki JS RegExp tokenization,
 *      and standalone SVG serialization (`exportCodeSvg`).
 *   3. Multi-Screen Group Engine: slot lifecycle (`setLayout`, `fillEmptySlots`, `swapSlots`,
 *      `clearSlot`, `setScreenCount`), geometry across all 6 arrangements (`side-by-side`,
 *      `overlap`, `hero`, `cascade`, `fan`, `grid`), `slotAt` hit-testing, and stage
 *      placeholder vs export skip behavior.
 *   4. Store mode switches (`post` / `code` / `multi` / `screenshot`) preserving the underlying
 *      screenshot asset reference cleanly.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { MapAssetResolver } from "../engine/assets/types";
import { detectLanguage, resolveLanguage } from "../engine/code/languages";
import { codeLayout, codeLines } from "../engine/code/render";
import { exportCodeSvg } from "../engine/code/svg";
import { categoryColor, getCodeTheme } from "../engine/code/themes";
import { balanceSizes, computeGroupLayout, fanPositions } from "../engine/layout/group";
import { computeLayout } from "../engine/layout/layout";
import { initials, postLayout, richRuns } from "../engine/post/render";
import { RenderCache } from "../engine/render/cache";
import { getContentRenderer } from "../engine/render/content";
import type { CanvasLike, ImageLike, RenderEnvironment } from "../engine/render/env";
import { layoutAny, renderScene, slotAt, slotRects } from "../engine/render/render";
import { DEFAULT_CODE_CONTENT, DEFAULT_POST_CONTENT, createScene } from "../engine/scene/defaults";
import { activeLayout, screenSlotAt } from "../engine/scene/layouts";
import {
  clearSlot,
  emptySlots,
  fillEmptySlots,
  fillSlot,
  screenCount,
  setLayout,
  setLayoutParam,
  setScreenCount,
  swapSlots,
} from "../engine/scene/slots";
import { formatLineList, parseLineList } from "../lib/code/lines";
import { highlightCode } from "../lib/code/highlight";
import { useStudioStore } from "../state/store";

/** Lightweight Canvas 2D mock recording draw/text calls in `ops` for headless tests. */
function createHeadlessCanvas(w: number, h: number) {
  const noop = () => undefined;
  let fillStyle = "#000000";
  const ops: string[] = [];

  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: unknown) {
      if (typeof v === "string") fillStyle = v;
    },
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    font: "14px sans-serif",
    textAlign: "left",
    textBaseline: "top",
    shadowColor: "transparent",
    shadowBlur: 0,
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    stroke: () => ops.push("stroke"),
    fill: () => ops.push("fill"),
    fillRect: () => ops.push("fillRect"),
    clearRect: noop,
    setLineDash: noop,
    fillText: (t: string) => ops.push(`text:${t}`),
    measureText: (t: string) => ({ width: t.length * 8.2 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    drawImage: () => ops.push("drawImage"),
    getImageData: (_x: number, _y: number, sw: number, sh: number) => ({
      data: new Uint8ClampedArray(sw * sh * 4),
      width: sw,
      height: sh,
    }),
    putImageData: noop,
  };

  return { width: w, height: h, ops, ctx: ctx as unknown as CanvasRenderingContext2D };
}

/** Constructs a `RenderEnvironment` backed by `createHeadlessCanvas` and an `opsLog`. */
function createMockEnv(): { env: RenderEnvironment; opsLog: string[] } {
  const opsLog: string[] = [];
  const env: RenderEnvironment = {
    createCanvas(w: number, h: number): CanvasLike {
      const c = createHeadlessCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
      const origFill = c.ctx.fill;
      c.ctx.fill = () => {
        opsLog.push("fill");
        origFill();
      };
      return {
        width: c.width,
        height: c.height,
        getContext: () => c.ctx,
      } as unknown as CanvasLike;
    },
  };
  return { env, opsLog };
}

/** Builds a synthetic multi-resolution asset record for layout and hit-test assertions. */
function makeDummyAsset(id: string, width = 1280, height = 800) {
  const fakeImg = { width, height } as unknown as ImageLike;
  return {
    id,
    name: `${id}.png`,
    mime: "image/png",
    width,
    height,
    levels: [{ width, height, image: fakeImg }],
    palette: null,
    lightness: null,
    edgeColor: null,
  };
}

/** Integration suite covering Post Studio, Code Studio, Multi-Screen Groups, and Mode transitions. */
describe("Step 6 — Post & Testimonial Cards, Shiki Code Studio & Multi-Screen Groups", () => {
  beforeEach(() => {
    useStudioStore.getState().resetSceneToEmpty();
  });

  describe("Social Post & 5-Star Testimonial Engine", () => {
    it("computes initials cleanly and splits rich @mentions, #tags, and URLs", () => {
      expect(initials("Maya Lin")).toBe("ML");
      expect(initials("Alex")).toBe("A");
      expect(initials("   ")).toBe("?");

      const runs = richRuns("Love @distridash for #buildinpublic at https://distridash.com!");
      const accents = runs.filter((r) => r.accent).map((r) => r.text);
      expect(accents).toEqual(["@distridash", "#buildinpublic", "https://distridash.com!"]);
    });

    it("sizes social and testimonial layouts deterministically via ContentRenderer registry", () => {
      const social = { ...DEFAULT_POST_CONTENT, variant: "social" as const };
      const testimonial = { ...DEFAULT_POST_CONTENT, variant: "testimonial" as const, rating: 5 };

      const ls = postLayout(social);
      const lt = postLayout(testimonial);
      expect(ls.metricsY).toBeDefined();
      expect(lt.starsY).toBeDefined();
      expect(lt.height).toBeGreaterThan(220);

      const renderer = getContentRenderer("post");
      expect(renderer).toBeDefined();
      const nat = renderer!.naturalSize(testimonial, new MapAssetResolver());
      expect(nat).toEqual({ width: lt.width, height: lt.height });

      const scene = createScene({ content: testimonial });
      const sceneLay = computeLayout(scene, null, new MapAssetResolver());
      expect(sceneLay.contentPixels).toEqual(nat);
    });
  });

  describe("Shiki Code-to-Image Studio + Crisp Vector SVG Export", () => {
    it("auto-detects programming languages accurately across realistic snippets", () => {
      expect(detectLanguage("const x: Promise<string> = fetch('/api');")).toBe("typescript");
      expect(detectLanguage("export function App() { return <HeroCard />; }")).toBe("jsx");
      expect(detectLanguage("def train_model(steps: int):\n  return steps")).toBe("python");
      expect(detectLanguage("fn main() {\n  let mut count = 0;\n}")).toBe("rust");
      expect(detectLanguage("package main\nfunc main() {}")).toBe("go");
      expect(detectLanguage('{"name": "distridash", "version": 1}')).toBe("json");
      expect(detectLanguage("SELECT id, mrr FROM subscriptions;")).toBe("sql");
      expect(resolveLanguage("auto", "npm run build")).toBe("bash");
    });

    it("parses and formats highlighted line ranges concisely", () => {
      expect(parseLineList("2, 5-7, 7, 10")).toEqual([2, 5, 6, 7, 10]);
      expect(formatLineList([7, 5, 6, 2, 10])).toBe("2, 5-7, 10");
    });

    it("tokenizes TypeScript with Shiki JS RegExp engine and serializes valid vector SVG", async () => {
      const snippet = `export async function track(id: string) {\n  return id.trim();\n}`;
      const tokens = await highlightCode(snippet, "typescript");
      expect(tokens.language).toBe("typescript");
      expect(tokens.lines.length).toBe(3);

      const hasSyntaxHighlight = tokens.lines.flat().some(([, cat]) => cat > 0);
      expect(hasSyntaxHighlight).toBe(true);

      const codeContent = {
        ...DEFAULT_CODE_CONTENT,
        code: snippet,
        language: "typescript",
        highlight: [2],
        tokens,
      };
      expect(codeLines(codeContent).length).toBe(3);

      const lay = codeLayout(codeContent);
      expect(lay.width).toBeGreaterThanOrEqual(420);
      expect(lay.titleBarHeight).toBe(44);

      const scene = createScene({ content: codeContent });
      const svg = exportCodeSvg(scene);
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
      expect(svg).toContain("<linearGradient");
      expect(svg).toContain("track");
      expect(categoryColor(getCodeTheme("midnight-candy"), 2)).toBe("#ff79a9");
    });
  });

  describe("Multi-Screen Group Layouts, Slots & Hit-Testing", () => {
    it("manages group transitions, empty slot filling, and slot swapping cleanly", () => {
      const s0 = createScene({ content: { kind: "image", assetId: "shot-a" } });
      expect(activeLayout(s0)).toBeNull();
      expect(screenCount(s0)).toBe(1);

      let s1 = setLayout(s0, "cascade");
      expect(activeLayout(s1)?.id).toBe("cascade");
      expect(screenCount(s1)).toBe(3);
      expect(emptySlots(s1)).toEqual([1, 2]);

      s1 = fillEmptySlots(s1, [
        { assetId: "shot-b" },
        { assetId: "shot-c" },
        { assetId: "shot-d" },
      ]);
      expect(screenCount(s1)).toBe(4);
      expect(emptySlots(s1)).toEqual([]);
      expect(screenSlotAt(s1, 0).assetId).toBe("shot-a");
      expect(screenSlotAt(s1, 3).assetId).toBe("shot-d");

      s1 = swapSlots(s1, 0, 2);
      expect(screenSlotAt(s1, 0).assetId).toBe("shot-c");
      expect(screenSlotAt(s1, 2).assetId).toBe("shot-a");

      s1 = setLayoutParam(s1, "step", 20);
      expect(s1.layout?.params?.step).toBe(20);

      s1 = clearSlot(s1, 2);
      expect(emptySlots(s1)).toContain(2);

      s1 = setScreenCount(s1, 3);
      expect(screenCount(s1)).toBe(3);

      const back = setLayout(s1, "single");
      expect(activeLayout(back)).toBeNull();
    });

    it("computes valid non-degenerate geometry for all 6 multi-screen arrangements and hit-tests slots", () => {
      const assets = new MapAssetResolver([
        ["a1", makeDummyAsset("a1", 1600, 1000)],
        ["a2", makeDummyAsset("a2", 900, 1600)],
        ["a3", makeDummyAsset("a3", 1400, 900)],
        ["a4", makeDummyAsset("a4", 1200, 800)],
      ]);

      const layoutIds = ["side-by-side", "overlap", "hero", "cascade", "fan", "grid"] as const;
      for (const id of layoutIds) {
        let scene = createScene({ content: { kind: "image", assetId: "a1" } });
        scene = setLayout(scene, id);
        scene = fillSlot(scene, 1, "a2");
        if (screenCount(scene) >= 3) scene = fillSlot(scene, 2, "a3");
        if (screenCount(scene) >= 4) scene = fillSlot(scene, 3, "a4");

        const grp = computeGroupLayout(scene, assets);
        expect(grp.slots.length).toBe(screenCount(scene));
        expect(grp.canvas.width).toBeGreaterThan(200);
        expect(grp.canvas.height).toBeGreaterThan(200);

        const rects = slotRects(scene, assets);
        expect(rects.length).toBe(screenCount(scene));
        const r0 = rects[0]!;
        const cx = (r0.quad[0].x + r0.quad[2].x) / 2;
        const cy = (r0.quad[0].y + r0.quad[2].y) / 2;
        expect(slotAt(scene, assets, cx, cy)).not.toBeNull();
      }

      const balanced = balanceSizes([
        computeLayout(createScene(), { width: 2400, height: 400 }).card,
        computeLayout(createScene(), { width: 1000, height: 1000 }).card,
      ]);
      expect(balanced[1]!).toBeGreaterThan(balanced[0]!);

      const fan = fanPositions(
        [
          { w: 500, h: 400, scale: 1, empty: false },
          { w: 500, h: 400, scale: 1, empty: false },
          { w: 500, h: 400, scale: 1, empty: false },
        ],
        0.3,
        12,
      );
      expect(fan[0]!.rotate).toBeLessThan(0);
      expect(fan[1]!.rotate).toBe(0);
      expect(fan[2]!.rotate).toBeGreaterThan(0);
    });

    it("renders multi-screen group placeholders in stage mode and skips empties in export mode", () => {
      const assets = new MapAssetResolver([["a1", makeDummyAsset("a1", 1200, 800)]]);
      let scene = createScene({ content: { kind: "image", assetId: "a1" } });
      scene = setLayout(scene, "side-by-side");

      const { env } = createMockEnv();
      const canvasStage = env.createCanvas(100, 100);
      const resStage = renderScene(canvasStage.getContext("2d")!, scene, assets, {
        env,
        cache: new RenderCache(),
        emptySlots: "placeholder",
      });
      expect(resStage.width).toBeGreaterThan(100);
      expect(layoutAny(scene, assets).canvas).toEqual(resStage.layout.canvas);

      const canvasExport = env.createCanvas(100, 100);
      const resExport = renderScene(canvasExport.getContext("2d")!, scene, assets, {
        env,
        cache: new RenderCache(),
        emptySlots: "skip",
      });
      expect(resExport.width).toBe(resStage.width);
    });
  });

  describe("Store Mode Transitions", () => {
    it("switches cleanly between Post, Code, Multi, and Screenshot while preserving screenshot asset", () => {
      const store = useStudioStore.getState();
      store.updateScene((prev) => ({
        ...prev,
        content: { kind: "image", assetId: "my-shot" },
      }));

      store.setMode("post");
      expect(useStudioStore.getState().scene.content.kind).toBe("post");

      store.setMode("code");
      expect(useStudioStore.getState().scene.content.kind).toBe("code");

      store.setMode("multi");
      const multiState = useStudioStore.getState();
      expect(multiState.scene.content).toEqual({ kind: "image", assetId: "my-shot" });
      expect(activeLayout(multiState.scene)?.id).toBe("side-by-side");

      multiState.setMode("screenshot");
      expect(activeLayout(useStudioStore.getState().scene)).toBeNull();
      expect(useStudioStore.getState().scene.content).toEqual({
        kind: "image",
        assetId: "my-shot",
      });
    });
  });
});
