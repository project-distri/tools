/**
 * Card Plate, Border Ring, Vector Frames, Photo Hardware Mockups & Content Compositor
 * Synthesizes ShotCandy's vector frame pipeline (MIT) and Screenshot-Studio's
 * masked PNG device hardware mockups (Apache 2.0) on one unified Canvas 2D pass.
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

export interface CardDeps {
  env: RenderEnvironment;
  cache: RenderCache;
  assets: AssetResolver;
  pixelRatio: number;
}

const UI_FONT_STACK = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';

function resolveContentEdgeColor(scene: Scene, deps: CardDeps): string {
  const c = scene.content;
  const src = c.kind === "image" && c.assetId ? deps.assets.get(c.assetId) : undefined;
  if (!src || c.kind !== "image") return "#ffffff";
  const { crop } = effectiveCrop(c, src, scene.card.frame.id);
  return sampleEdgeColor(deps.env, deps.cache, src, crop);
}

/**
 * Render a photorealistic PNG device mockup (`hw:<id>`):
 * 1. Draw the screenshot fitted (`cover` / `contain`) inside `screen` onto an offscreen canvas.
 * 2. Clip it with `-screen-mask.png` via `destination-in` (matching curved OLED corners / notch).
 * 3. Paint the masked screen + full device hardware chassis PNG on top.
 */
function drawHardwareCard(ctx: Ctx2D, scene: Scene, layout: SceneLayout, deps: CardDeps): void {
  const hw = layout.card.hardware!;
  const bodyAsset = deps.assets.get(hw.spec.bodyAssetId);
  const maskAsset = deps.assets.get(hw.spec.maskAssetId);
  const bodyImg = bodyAsset ? pickImage(bodyAsset, Math.ceil(hw.size.width * deps.pixelRatio)) : undefined;
  const maskImg = maskAsset ? pickImage(maskAsset, Math.ceil(hw.maskScreen.width * deps.pixelRatio)) : undefined;

  const sRect = hw.screen;
  const mRect = hw.maskScreen;
  const screenBufW = Math.max(1, Math.min(4096, Math.ceil(mRect.width * deps.pixelRatio)));
  const screenBufH = Math.max(1, Math.min(4096, Math.ceil(mRect.height * deps.pixelRatio)));
  const screenCanvas = deps.env.createCanvas(screenBufW, screenBufH);
  const sg = get2d(screenCanvas);

  const sx = screenBufW / Math.max(1e-6, mRect.width);
  const sy = screenBufH / Math.max(1e-6, mRect.height);
  sg.setTransform(sx, 0, 0, sy, -mRect.x * sx, -mRect.y * sy);

  // Dark OLED screen bed so both "contain" letterboxing and initial asset decode look crisp
  sg.fillStyle = "#09090b";
  sg.fillRect(mRect.x, mRect.y, mRect.width, mRect.height);
  const fit = scene.card.frame.screenFit ?? "cover";
  drawImageContent(sg, scene, sRect, Math.max(deps.pixelRatio, sx), deps, fit);

  if (maskImg) {
    sg.save();
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.globalCompositeOperation = "destination-in";
    sg.imageSmoothingEnabled = true;
    sg.imageSmoothingQuality = "high";
    sg.drawImage(maskImg.image, 0, 0, screenBufW, screenBufH);
    sg.restore();
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(screenCanvas, mRect.x, mRect.y, mRect.width, mRect.height);
  if (bodyImg) {
    ctx.drawImage(bodyImg.image, 0, 0, hw.size.width, hw.size.height);
  }
  ctx.restore();
}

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
      });
    } else {
      drawImageContent(ctx, scene, card.content, deps.pixelRatio, deps);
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
