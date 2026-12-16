/**
 * @fileoverview Unified Card Plate, Vector Frame, Hardware Mockup & Content Compositor
 *
 * Paints one complete card in **card-local units** (`[0, card.size.width] x [0, card.size.height]`)
 * for DistriDash Screenshot Beautifier (`render.ts`), handling both photorealistic
 * masked-PNG device hardware mockups (`hw:<id>`) and vector/bare cards on one Canvas 2D pass.
 *
 * Render Z-Order (vector / bare card):
 * 1. Outer compound border ring (`borderOutline` minus `outline` via `evenodd` winding).
 * 2. Vector frame back plate (`macos`, `browser`, `phone`, `tablet`, `laptop`, `canvas`).
 * 3. Optional letterbox screen bed (`screenFill`: dark OLED `#050506` or sampled edge color).
 * 3b. Optional inset padding plate (`card.inset > 0`, auto-sampled from screenshot edge or custom).
 * 4. Clipped content surface (image, code window, or social post) + bottom tall-capture dissolve gradient.
 * 5. Vector frame front overlays (camera lens/Dynamic Island, hairlines, wireframe size badge).
 * 6. Content-anchored vector annotations (`text`, `arrow`, `rect`, `step`, `loupe`).
 *
 * Primary exports:
 * - {@link CardDeps}, {@link drawCard}.
 */
import { sampleEdgeColor } from "../analysis/tone";
import { type AssetResolver, pickImage } from "../assets/types";
import { resolveFrame } from "../frames/registry";
import type { ResolvedFrameRef } from "../frames/types";
import { type SceneLayout, contentFade, effectiveCrop } from "../layout/layout";
import { toCss } from "../math/color";
import { roundedRectPath } from "../math/path";
import type { Scene } from "../scene/types";
import { drawAnnotation } from "./annotations";
import type { RenderCache } from "./cache";
import { drawImageContent, getContentRenderer } from "./content";
import { clipPath, fillPath, fillRoundedRect, shapePath, withState } from "./draw";
import { type Ctx2D, type RenderEnvironment, get2d } from "./env";

/**
 * Runtime dependencies passed into {@link drawCard} by `render.ts`.
 */
export interface CardDeps {
  /** Platform canvas/ImageData factory. */
  env: RenderEnvironment;
  /** Shared byte-budgeted LRU cache for edge-color sampling and redacted/blurred content buffers. */
  cache: RenderCache;
  /** Synchronous asset resolver providing screenshot, code avatar, and hardware PNG sources. */
  assets: AssetResolver;
  /** Current physical-pixels-per-card-unit ratio (`sqrt(|det(D)|)` or `sMax` during 3D warp). */
  pixelRatio: number;
  /** Lightweight interactive draft flag allowing fast image sampling during active drags. */
  interactive?: boolean;
}

const UI_FONT_STACK = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';

/** Resolves the dominant perimeter color of an image asset for `"auto"` inset plates and tall-capture fades. */
function resolveContentEdgeColor(scene: Scene, deps: CardDeps): string {
  const c = scene.content;
  const src = c.kind === "image" && c.assetId ? deps.assets.get(c.assetId) : undefined;
  if (!src || c.kind !== "image") return "#ffffff";
  const { crop } = effectiveCrop(c, src, scene.card.frame.id);
  return sampleEdgeColor(deps.env, deps.cache, src, crop);
}

/**
 * Renders a photorealistic PNG device hardware mockup (`hw:<id>`):
 * 1. Draws the screenshot fitted (`cover` / `contain`) inside `hw.screen` onto an isolated offscreen canvas (`<= 4096px`).
 * 2. Masks that offscreen canvas with the device's `-screen-mask.png` via `destination-in` (matching rounded OLED corners and notches).
 * 3. Composites the masked screen and overlays the full device hardware chassis PNG (`bodyImg`) on top.
 *
 * @param ctx - Destination 2D context positioned in card-local coordinates.
 * @param scene - Resolved scene specification.
 * @param layout - Computed card layout containing `card.hardware` metrics.
 * @param deps - Render environment, cache, asset resolver, and pixel ratio.
 */
function drawHardwareCard(ctx: Ctx2D, scene: Scene, layout: SceneLayout, deps: CardDeps): void {
  const hw = layout.card.hardware!;
  const bodyAsset = deps.assets.get(hw.spec.bodyAssetId);
  const maskAsset = deps.assets.get(hw.spec.maskAssetId);
  const bodyImg = bodyAsset ? pickImage(bodyAsset, Math.ceil(hw.size.width * deps.pixelRatio)) : undefined;
  const maskImg = maskAsset ? pickImage(maskAsset, Math.ceil(hw.maskScreen.width * deps.pixelRatio)) : undefined;

  const sRect = hw.screen;
  const mRect = hw.maskScreen;
  // Cap intermediate screen buffer to 4096px per axis to respect browser/GPU max canvas bounds.
  const screenBufW = Math.max(1, Math.min(4096, Math.ceil(mRect.width * deps.pixelRatio)));
  const screenBufH = Math.max(1, Math.min(4096, Math.ceil(mRect.height * deps.pixelRatio)));
  const screenCanvas = deps.env.createCanvas(screenBufW, screenBufH);
  const sg = get2d(screenCanvas);

  // Map card-local coordinates inside `mRect` directly into `[0, screenBufW) x [0, screenBufH)`.
  const sx = screenBufW / Math.max(1e-6, mRect.width);
  const sy = screenBufH / Math.max(1e-6, mRect.height);
  sg.setTransform(sx, 0, 0, sy, -mRect.x * sx, -mRect.y * sy);

  // Dark OLED screen bed so both "contain" letterboxing and initial asset decode look crisp
  sg.fillStyle = "#09090b";
  sg.fillRect(mRect.x, mRect.y, mRect.width, mRect.height);
  const fit = scene.card.frame.screenFit ?? "cover";
  drawImageContent(sg, scene, sRect, Math.max(deps.pixelRatio, sx), deps, fit, Boolean(deps.interactive));

  if (maskImg) {
    sg.save();
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.globalCompositeOperation = "destination-in";
    sg.imageSmoothingEnabled = true;
    sg.imageSmoothingQuality = deps.interactive ? "medium" : "high";
    sg.drawImage(maskImg.image, 0, 0, screenBufW, screenBufH);
    sg.restore();
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = deps.interactive ? "medium" : "high";
  ctx.drawImage(screenCanvas, mRect.x, mRect.y, mRect.width, mRect.height);
  if (bodyImg) {
    ctx.drawImage(bodyImg.image, 0, 0, hw.size.width, hw.size.height);
  }
  ctx.restore();
}

/**
 * Renders the complete card (hardware mockup or vector frame + border + inset + clipped
 * content + tall-capture dissolve + content-anchored annotations) in card-local space.
 *
 * Invariant: expects `ctx` to already have the card-to-device transform applied (either
 * directly for flat/affine cards or scaled onto the supersampled `flat` buffer for 3D warp).
 *
 * @param ctx - Destination Canvas 2D context in card-local coordinates.
 * @param scene - Resolved scene specification (with `"auto"` frame theme already resolved).
 * @param layout - Computed `SceneLayout` describing outline, plate, frame, and content rects.
 * @param deps - Render environment, cache, assets, and current `pixelRatio`.
 */
export function drawCard(ctx: Ctx2D, scene: Scene, layout: SceneLayout, deps: CardDeps): void {
  const { card } = layout;
  const style = scene.card;

  if (card.hardware) {
    drawHardwareCard(ctx, scene, layout, deps);
    return;
  }

  // 1. Border ring (even-odd compound ring outside card silhouette)
  if (card.borderOutline) {
    card.borderOutline.forEach((outer, i) => {
      const inner = card.outline[i]!;
      fillPath(ctx, [...shapePath(outer), ...shapePath(inner)], style.border.color, "evenodd");
    });
  }

  // 2. Vector Frame Back (`macos`, `browser`, `phone`, `tablet`, `laptop`, `canvas`)
  const frame = card.frame ? resolveFrame(card.frame.id) : null;
  const resolvedRef: ResolvedFrameRef = {
    ...style.frame,
    theme: style.frame.theme === "auto" ? "light" : style.frame.theme,
  };
  const frameInput = card.frame
    ? {
        ref: resolvedRef,
        geometry: card.frame.geometry,
        content: { width: card.content.width, height: card.content.height },
        onePx: 1 / Math.max(1e-6, layout.k),
        fontFamily: UI_FONT_STACK,
        pixels: layout.contentPixels,
      }
    : null;

  if (frame && card.frame && frameInput) {
    withState(ctx, () => {
      ctx.translate(card.frame!.origin.x, card.frame!.origin.y);
      frame.kind.drawBack(ctx, frame.spec, frameInput);
    });
  }

  // 3. Letterboxed screens fill the screen's spare bed with black or screenshot edge color
  if (card.frame?.geometry.screenFill && card.frame.geometry.content) {
    const g = card.frame.geometry;
    const o = card.frame.origin;
    const fill =
      g.screenFill === "edge" ? resolveContentEdgeColor(scene, deps) : "#050506";
    fillRoundedRect(
      ctx,
      { ...g.screen, x: g.screen.x + o.x, y: g.screen.y + o.y },
      g.screenRadii,
      fill,
      g.screenSmoothing,
    );
  }

  // 3b. Inset plate
  if (card.inset > 0) {
    const insetColor =
      style.inset.color === "auto" ? resolveContentEdgeColor(scene, deps) : style.inset.color;
    fillRoundedRect(ctx, card.plate, card.plateRadii, insetColor, card.smoothing);
  }

  // 4. Clipped Card Content (image, code window, or social post) + Tall-Capture Dissolve
  withState(ctx, () => {
    clipPath(ctx, roundedRectPath(card.content, card.contentRadii, card.smoothing));
    const renderer = getContentRenderer(scene.content.kind);
    if (renderer) {
      renderer.draw(ctx, scene.content, {
        scene,
        rect: card.content,
        scale: card.content.width / Math.max(1, layout.contentPixels.width),
        pixelRatio: deps.pixelRatio,
        env: deps.env,
        cache: deps.cache,
        assets: deps.assets,
        interactive: deps.interactive,
      });
    } else {
      drawImageContent(ctx, scene, card.content, deps.pixelRatio, deps, "stretch", Boolean(deps.interactive));
    }

    const c = scene.content;
    const src = c.kind === "image" && c.assetId ? deps.assets.get(c.assetId) : undefined;
    if (c.kind === "image" && src) {
      const { capped } = effectiveCrop(c, src, style.frame.id);
      const fade = contentFade(c, capped);
      if (fade > 0) {
        const r = card.content;
        const y0 = r.y + r.height * (1 - fade);
        const edge = resolveContentEdgeColor(scene, deps);
        const g = ctx.createLinearGradient(0, y0, 0, r.y + r.height);
        g.addColorStop(0, toCss(edge, 0));
        g.addColorStop(0.55, toCss(edge, 0.7));
        g.addColorStop(1, toCss(edge, 1));
        ctx.fillStyle = g;
        ctx.fillRect(r.x, y0, r.width, r.y + r.height - y0);
      }
    }
  });

  // 5. Vector Frame Front overlays (camera lenses on screen, hairlines, canvas handles & W×H badge)
  if (frame && card.frame && frameInput && frame.kind.drawFront) {
    withState(ctx, () => {
      ctx.translate(card.frame!.origin.x, card.frame!.origin.y);
      frame.kind.drawFront!(ctx, frame.spec, frameInput);
    });
  }

  // 6. Content-anchored vector annotations (text, arrows, highlights/spotlights, step badges, zoom loupes)
  const contentAnns = scene.annotations.filter((a) => a.anchor === "content" && a.kind !== "redact");
  if (contentAnns.length > 0) {
    const c = scene.content;
    const src = c.kind === "image" && c.assetId ? deps.assets.get(c.assetId) : undefined;
    const crop =
      c.kind === "image" && src
        ? effectiveCrop(c, { width: src.width, height: src.height }, style.frame.id).crop
        : { x: 0, y: 0, width: 1, height: 1 };
    // Inside drawCard, `ctx` is already in card units (`unit: 1`), and annotations normalize over `card.content`.
    const box = {
      rect: card.content,
      unit: 1,
      clip: { rect: card.content, radii: card.contentRadii, smoothing: card.smoothing },
      ...(src ? { loupeSource: { src, crop, pixelRatio: deps.pixelRatio } } : {}),
    };
    for (const ann of contentAnns) {
      drawAnnotation(ctx, ann, box);
    }
  }
}
