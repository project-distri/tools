/**
 * @fileoverview App Store / Play Store Multi-Slide Panoramic Set Engine for DistriDash Screenshot Beautifier.
 * Renders 3–10 Store slides at exact Store Connect dimensions with shared synchronized
 * device bezels, reserved consistent caption headroom across all slides, continuous panoramic
 * backgrounds (`span`), and 24-bit opaque RGB PNG ZIP archive packaging (`exportAppStoreSet`).
 */
import type { AssetResolver } from "../assets/types";
import { fontStack } from "../render/fonts";
import { get2d } from "../render/env";
import { measureText, wrapText } from "../render/measure";
import { layoutScene, renderToCanvas } from "../render/render";
import { createScene } from "../scene/defaults";
import { deepMerge } from "../scene/patch";
import type { CropRect, ImageContent, Scene, StylePatch, TextAnnotation } from "../scene/types";
import { encodePngRgb, zipFiles } from "./pack";

export const SET_MIN_SLIDES = 3;
export const SET_MAX_SLIDES = 10;

export interface AppStoreSizePreset {
  id: string;
  label: string;
  hint: string;
  width: number;
  height: number;
  tablet: boolean;
}

export const APPSTORE_SIZE_PRESETS: readonly AppStoreSizePreset[] = [
  { id: "iphone-69", label: 'iPhone 6.9"', hint: "1320 × 2868", width: 1320, height: 2868, tablet: false },
  { id: "iphone-67", label: 'iPhone 6.7"', hint: "1290 × 2796", width: 1290, height: 2796, tablet: false },
  { id: "iphone-65", label: 'iPhone 6.5"', hint: "1242 × 2688", width: 1242, height: 2688, tablet: false },
  { id: "ipad-13", label: 'iPad Pro 13"', hint: "2048 × 2732", width: 2048, height: 2732, tablet: true },
  { id: "play-phone", label: "Google Play Phone", hint: "1080 × 1920", width: 1080, height: 1920, tablet: false },
];

export interface AppStoreSlide {
  id: string;
  headline: string;
  subhead: string;
  assetId: string | null;
  crop?: CropRect;
}

export interface SetText {
  font: "display" | "sans";
  size: number;
  color: string;
  subColor: string;
  position: "top" | "bottom";
  align: "center" | "left";
}

export interface AppStoreSet {
  version: 1;
  sizePresetId: string;
  landscape: boolean;
  /** Continuously paint one seamless background across all slides left-to-right. */
  flow: boolean;
  device: "fit" | "bleed";
  text: SetText;
  slides: AppStoreSlide[];
  activeIndex: number;
  styleId?: string;
}

export interface SetStylePreset {
  id: string;
  name: string;
  swatch: string;
  text: Pick<SetText, "color" | "subColor">;
  patch: StylePatch;
}

export const SET_STYLE_PRESETS: readonly SetStylePreset[] = [
  {
    id: "set-sherbet",
    name: "Sherbet",
    swatch: "linear-gradient(135deg, #ffb38a, #ff6f91)",
    text: { color: "#3a1622", subColor: "#7a4150" },
    patch: {
      canvas: { padding: 64 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#ffb38a" },
            { offset: 1, color: "#ff6f91" },
          ],
        },
        grain: { amount: 0, size: 1, seed: 7 },
      },
      card: {
        frame: { id: "phone", theme: "dark" },
        shadow: { preset: "float", strength: 1 },
        tilt: { rotateX: 0, rotateY: 0, rotateZ: 0 },
        border: { width: 0 },
        inset: { width: 0 },
      },
    },
  },
  {
    id: "set-indigo",
    name: "Indigo Mesh",
    swatch: "linear-gradient(135deg, #6366f1, #06b6d4)",
    text: { color: "#ffffff", subColor: "#dbeafe" },
    patch: {
      canvas: { padding: 64 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#4f46e5" },
            { offset: 0.55, color: "#7c3aed" },
            { offset: 1, color: "#0891b2" },
          ],
        },
        grain: { amount: 0, size: 1, seed: 7 },
      },
      card: {
        frame: { id: "phone", theme: "dark" },
        shadow: { preset: "ambient", strength: 1.05 },
        tilt: { rotateX: 0, rotateY: 0, rotateZ: 0 },
        border: { width: 0 },
        inset: { width: 0 },
      },
    },
  },
  {
    id: "set-mint",
    name: "Mint Fresh",
    swatch: "linear-gradient(135deg, #6ee7b7, #10b981)",
    text: { color: "#0b2e23", subColor: "#235c49" },
    patch: {
      canvas: { padding: 64 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#d1fae5" },
            { offset: 1, color: "#6ee7b7" },
          ],
        },
        grain: { amount: 0, size: 1, seed: 7 },
      },
      card: {
        frame: { id: "phone", theme: "dark" },
        shadow: { preset: "float", strength: 0.95 },
        tilt: { rotateX: 0, rotateY: 0, rotateZ: 0 },
        border: { width: 0 },
        inset: { width: 0 },
      },
    },
  },
  {
    id: "set-obsidian",
    name: "Obsidian",
    swatch: "linear-gradient(135deg, #18181b, #09090b)",
    text: { color: "#fafafa", subColor: "#a1a1aa" },
    patch: {
      canvas: { padding: 64 },
      background: {
        fill: {
          kind: "linear",
          angle: 145,
          stops: [
            { offset: 0, color: "#18181b" },
            { offset: 1, color: "#09090b" },
          ],
        },
        grain: { amount: 0, size: 1, seed: 7 },
      },
      card: {
        frame: { id: "phone", theme: "light" },
        shadow: { preset: "ambient", strength: 1.2 },
        tilt: { rotateX: 0, rotateY: 0, rotateZ: 0 },
        border: { width: 0 },
        inset: { width: 0 },
      },
    },
  },
];

let slideSeq = 0;
/**
 * Generate a session-unique slide identifier for a new App Store set slide.
 *
 * @param salt - Optional prefix identifying the slide batch.
 */
export function newSlideId(salt = "s"): string {
  slideSeq++;
  return `${salt}_${slideSeq.toString(36)}`;
}

const DEFAULT_HEADLINES: readonly [string, string][] = [
  ["Know which posts drive MRR", "Attribution from first click to subscription"],
  ["Spot high-converting channels", "X, Reddit, Product Hunt & newsletter ROI"],
  ["Share crisp launch visuals", "Zero-backend screenshot beautifier built in"],
  ["Clean funnel breakdown", "See real trial-to-paid conversion rates"],
  ["Fast, private & browser-first", "Everything stays locally on your device"],
];

/**
 * Construct a default App Store panoramic set pre-populated with `slides` starter frames.
 *
 * @param slides - Initial slide count (clamped between `SET_MIN_SLIDES` and `SET_MAX_SLIDES`).
 */
export function createAppStoreSet(slides = 4): AppStoreSet {
  const count = Math.max(SET_MIN_SLIDES, Math.min(SET_MAX_SLIDES, slides));
  const preset = SET_STYLE_PRESETS[0]!;
  return {
    version: 1,
    styleId: preset.id,
    sizePresetId: APPSTORE_SIZE_PRESETS[0]!.id,
    landscape: false,
    flow: true,
    device: "fit",
    text: {
      font: "display",
      size: 1,
      color: preset.text.color,
      subColor: preset.text.subColor,
      position: "top",
      align: "center",
    },
    activeIndex: 0,
    slides: Array.from({ length: count }, (_, i) => ({
      id: newSlideId("app"),
      headline: DEFAULT_HEADLINES[i % DEFAULT_HEADLINES.length]![0],
      subhead: DEFAULT_HEADLINES[i % DEFAULT_HEADLINES.length]![1],
      assetId: null,
    })),
  };
}

export function isTabletSet(id: string): boolean {
  return APPSTORE_SIZE_PRESETS.find((p) => p.id === id)?.tablet ?? false;
}

export function setCanvasSize(set: AppStoreSet): { width: number; height: number } {
  const preset =
    APPSTORE_SIZE_PRESETS.find((p) => p.id === set.sizePresetId) ?? APPSTORE_SIZE_PRESETS[0]!;
  return set.landscape
    ? { width: preset.height, height: preset.width }
    : { width: preset.width, height: preset.height };
}

export function createSetTemplate(): Scene {
  const st = SET_STYLE_PRESETS[0]!;
  return deepMerge(
    createScene({ meta: { name: "appstore", stylePresetId: st.id } }),
    st.patch as unknown as Partial<Scene>,
  );
}

function textBlocks(set: AppStoreSet, slide: AppStoreSlide, W: number, H: number) {
  const t = set.text;
  const short = Math.min(W, H);
  const hp = Math.round(short * 0.074 * t.size);
  const sp = Math.round(short * 0.04 * t.size);
  const maxW = W * (set.landscape ? 0.62 : 0.84);
  const hFont = `800 ${hp}px ${fontStack(t.font)}`;
  const sFont = `500 ${sp}px ${fontStack("sans")}`;
  const headAll = slide.headline.trim() ? wrapText(hFont, slide.headline.trim(), maxW) : [];
  const headLinesSlice = headAll.slice(0, 4);
  const subLinesSlice = slide.subhead.trim()
    ? wrapText(sFont, slide.subhead.trim(), maxW).slice(0, 4)
    : [];
  const hlh = hp * 1.2;
  const slh = sp * 1.2;
  const gap = headLinesSlice.length && subLinesSlice.length ? sp * 0.8 : 0;
  const height = headLinesSlice.length * hlh + gap + subLinesSlice.length * slh;
  return {
    head: { lines: headLinesSlice, px: hp, lh: hlh },
    sub: { lines: subLinesSlice, px: sp, lh: slh },
    gap,
    height,
    maxW,
    hFont,
    headLines: headAll.length,
  };
}

export function headlineLineCount(set: AppStoreSet, slide: AppStoreSlide): number {
  const { width: W, height: H } = setCanvasSize(set);
  return textBlocks(set, slide, W, H).headLines;
}

export function headlineWidth(set: AppStoreSet, slide: AppStoreSlide): number {
  const { width: W, height: H } = setCanvasSize(set);
  const tb = textBlocks(set, slide, W, H);
  return Math.max(0, ...tb.head.lines.map((l) => measureText(tb.hFont, l)));
}

export function reservedTextHeight(set: AppStoreSet): number {
  const { width: W, height: H } = setCanvasSize(set);
  return Math.max(0, ...set.slides.map((sl) => textBlocks(set, sl, W, H).height));
}

export function orientationMismatch(
  set: Pick<AppStoreSet, "landscape">,
  size: { width: number; height: number },
): boolean {
  if (!size.width || !size.height || size.width === size.height) return false;
  return size.width > size.height !== set.landscape;
}

export function deviceCrop(set: AppStoreSet, size: { width: number; height: number }): CropRect {
  const tablet = isTabletSet(set.sizePresetId);
  const ratio = (tablet ? 2732 / 2048 : 2796 / 1290) ** (set.landscape ? -1 : 1);
  const srcRatio = size.height / Math.max(1, size.width);
  if (srcRatio < ratio) {
    const w = size.height / ratio / size.width;
    return { x: (1 - w) / 2, y: 0, width: w, height: 1 };
  }
  const h = (size.width * ratio) / size.height;
  return { x: 0, y: 0, width: 1, height: h };
}

export function slideScene(
  set: AppStoreSet,
  template: Scene,
  index: number,
  assets: AssetResolver,
): Scene {
  const slide = set.slides[index] ?? set.slides[0]!;
  const { width: W, height: H } = setCanvasSize(set);
  const count = set.slides.length;
  const tablet = isTabletSet(set.sizePresetId);
  const pw = tablet ? 2048 : 1290;
  const ph = tablet ? 2732 : 2796;
  const content: ImageContent =
    slide.assetId && assets.get(slide.assetId)
      ? { kind: "image", assetId: slide.assetId, ...(slide.crop ? { crop: slide.crop } : {}) }
      : {
          kind: "image",
          assetId: null,
          widthHint: set.landscape ? ph : pw,
          heightHint: set.landscape ? pw : ph,
        };

  const { caption: _cap, layout: _lay, slots: _sl, ...tpl } = template;
  void _cap;
  void _lay;
  void _sl;

  let scene: Scene = {
    ...tpl,
    canvas: { size: { kind: "fixed", width: W, height: H }, padding: template.canvas.padding },
    background: {
      ...template.background,
      ...(set.flow && count > 1 ? { span: { index, count } } : {}),
    },
    content,
    card: {
      ...template.card,
      frame: {
        ...template.card.frame,
        id:
          template.card.frame.id === "none"
            ? tablet
              ? "tablet"
              : "phone"
            : template.card.frame.id,
      },
      transform: { scale: 1, offsetX: 0, offsetY: 0 },
    },
    annotations: [],
    meta: { ...template.meta, name: `slide-${index + 1}` },
  };
  if (!set.flow) {
    const bg = { ...scene.background };
    delete bg.span;
    scene = { ...scene, background: bg };
  }

  const tb = textBlocks(set, slide, W, H);
  const reserved = reservedTextHeight(set);
  const margin = Math.min(W, H) * 0.075;
  const textTop = set.text.position === "top" ? margin : H - margin - reserved;
  const textGap = reserved ? Math.min(W, H) * 0.06 : 0;
  const region =
    set.text.position === "top"
      ? { y0: textTop + reserved + textGap, y1: set.device === "bleed" ? H + H * 0.2 : H - margin * 0.8 }
      : { y0: set.device === "bleed" ? -H * 0.2 : margin * 0.8, y1: textTop - textGap };
  const regionW = W - margin * 2;

  const base = layoutScene(scene, assets);
  const xs = base.cardQuad.map((p) => p.x);
  const ys = base.cardQuad.map((p) => p.y);
  const bw = Math.max(1, Math.max(...xs) - Math.min(...xs));
  const bh = Math.max(1, Math.max(...ys) - Math.min(...ys));
  const regionH = Math.max(1, region.y1 - region.y0);
  let s = Math.min(regionW / bw, regionH / bh);
  if (set.device === "bleed") {
    s = Math.min((W * (set.landscape ? 0.62 : 0.8)) / bw, (regionH * 1.4) / bh);
  }
  const cardH = bh * s;
  const cy = set.text.position === "top" ? region.y0 + cardH / 2 : region.y1 - cardH / 2;
  const cx0 = (Math.max(...xs) + Math.min(...xs)) / 2;

  scene = {
    ...scene,
    card: {
      ...scene.card,
      transform: { scale: s, offsetX: (W / 2 - cx0) / W, offsetY: (cy - H / 2) / H },
    },
  };

  const k = Math.max(0.01, layoutScene(scene, assets).k);
  const t = set.text;
  const x = t.align === "center" ? 0.5 : (W - tb.maxW) / 2 / W;
  const ann: TextAnnotation[] = [];
  const blockTop = textTop;

  if (tb.head.lines.length) {
    const h = tb.head.lines.length * tb.head.lh;
    ann.push({
      id: "headline",
      kind: "text",
      anchor: "canvas",
      x,
      y: (blockTop + h / 2) / H,
      text: tb.head.lines.join("\n"),
      font: t.font,
      size: tb.head.px / k,
      weight: 800,
      color: t.color,
      align: t.align,
      background: null,
    });
  }
  if (tb.sub.lines.length) {
    const top = blockTop + tb.head.lines.length * tb.head.lh + tb.gap;
    const h = tb.sub.lines.length * tb.sub.lh;
    ann.push({
      id: "subhead",
      kind: "text",
      anchor: "canvas",
      x,
      y: (top + h / 2) / H,
      text: tb.sub.lines.join("\n"),
      font: "sans",
      size: tb.sub.px / k,
      weight: 500,
      color: t.subColor,
      align: t.align,
      background: null,
    });
  }

  return { ...scene, annotations: ann };
}

/** Export all slides as 24-bit opaque RGB PNGs bundled inside a single ZIP archive. */
export async function exportAppStoreZip(
  set: AppStoreSet,
  template: Scene,
  assets: AssetResolver,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const files: { name: string; data: Uint8Array }[] = [];
  const total = set.slides.length;
  for (let i = 0; i < total; i++) {
    onProgress?.(i, total);
    const sc = slideScene(set, template, i, assets);
    const { canvas, width, height } = renderToCanvas(sc, assets, { scale: 1, matte: "#ffffff" });
    const ctx = get2d(canvas);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const png = encodePngRgb(rgba, width, height);
    const num = String(i + 1).padStart(2, "0");
    files.push({ name: `${num}-${set.sizePresetId}.png`, data: png });
  }
  onProgress?.(total, total);
  return zipFiles(files);
}
