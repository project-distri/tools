/**
 * Card Plate, Border Ring, Basic Chrome & Content Compositor
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Step 3 plugs ShotCandy's full vector `frames/kinds.ts` + hardware mockups into this slot.
 */
import type { AssetResolver } from "../assets/types";
import { type SceneLayout, contentFade, effectiveCrop } from "../layout/layout";
import { toCss } from "../math/color";
import { roundedRectPath } from "../math/path";
import type { Scene } from "../scene/types";
import type { RenderCache } from "./cache";
import { drawImageContent } from "./content";
import { clipPath, fillCircle, fillPath, fillRoundedRect, shapePath, strokePath, vGradient, withState } from "./draw";
import type { Ctx2D, RenderEnvironment } from "./env";

export interface CardDeps {
  env: RenderEnvironment;
  cache: RenderCache;
  assets: AssetResolver;
  pixelRatio: number;
}

export function drawCard(ctx: Ctx2D, scene: Scene, layout: SceneLayout, deps: CardDeps): void {
  const { card } = layout;
  const style = scene.card;

  // 1. Border ring (even-odd compound ring outside card silhouette)
  if (card.borderOutline) {
    card.borderOutline.forEach((outer, i) => {
      const inner = card.outline[i]!;
      fillPath(ctx, [...shapePath(outer), ...shapePath(inner)], style.border.color, "evenodd");
    });
  }

  // 2. Frame body & chrome header (upgraded to full vector frames + device PNGs in Step 3)
  const isDarkFrame = style.frame.theme === "dark";
  if (card.frame) {
    const outer = card.outline[0]!;
    if (card.frame.id === "phone" || card.frame.id === "tablet" || card.frame.id === "laptop") {
      fillPath(ctx, shapePath(outer), isDarkFrame ? "#111113" : "#e2e4e9");
      strokePath(ctx, shapePath(outer), isDarkFrame ? "#3a3b40" : "#b8bcc4", Math.max(1, card.frame.bezelPad * 0.25));
    } else if (card.frame.id === "macos" || card.frame.id === "browser") {
      withState(ctx, () => {
        clipPath(ctx, shapePath(outer));
        const r = outer.rect;
        const barH = card.frame!.barHeight;
        const barGrad = vGradient(
          ctx,
          r.y,
          r.y + barH,
          isDarkFrame ? "#3b3937" : "#f7f5f3",
          isDarkFrame ? "#2e2c2b" : "#ece9e6",
        );
        ctx.fillStyle = barGrad;
        ctx.fillRect(r.x, r.y, r.width, barH);
        const cy = r.y + barH / 2;
        const dotR = Math.max(2.5, barH * 0.16);
        const startX = r.x + barH * 0.72;
        const gap = barH * 0.58;
        fillCircle(ctx, startX, cy, dotR, "#f96057");
        fillCircle(ctx, startX + gap, cy, dotR, "#f8be3b");
        fillCircle(ctx, startX + gap * 2, cy, dotR, "#3ac553");

        if (card.frame!.id === "browser") {
          const url = style.frame.url || "distridash.com";
          const addrW = Math.min(r.width * 0.45, 360);
          const addrH = barH * 0.62;
          const ax = r.x + (r.width - addrW) / 2;
          const ay = cy - addrH / 2;
          fillRoundedRect(
            ctx,
            { x: ax, y: ay, width: addrW, height: addrH },
            6,
            isDarkFrame ? "#1e1d21" : "#ffffff",
          );
          ctx.fillStyle = isDarkFrame ? "#c3bec8" : "#57524d";
          ctx.font = `500 ${Math.max(7, barH * 0.34)}px system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(url, r.x + r.width / 2, cy + 0.5, addrW - 14);
        } else if (style.frame.title) {
          ctx.fillStyle = isDarkFrame ? "#d3cec9" : "#4d4843";
          ctx.font = `600 ${Math.max(7, barH * 0.38)}px system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(style.frame.title, r.x + r.width / 2, cy + 0.5, r.width * 0.55);
        }
      });
    }
  }

  // 3. Inset plate
  if (card.inset > 0) {
    const insetColor = style.inset.color === "auto" ? "#ffffff" : style.inset.color;
    fillRoundedRect(ctx, card.plate, card.plateRadii, insetColor, card.smoothing);
  }

  // 4. Clipped Screenshot Content + Tall-Capture Bottom Edge Dissolve
  withState(ctx, () => {
    clipPath(ctx, roundedRectPath(card.content, card.contentRadii, card.smoothing));
    drawImageContent(ctx, scene, card.content, deps.pixelRatio, deps);

    const c = scene.content;
    const src = c.kind === "image" && c.assetId ? deps.assets.get(c.assetId) : undefined;
    if (c.kind === "image" && src) {
      const { capped } = effectiveCrop(c, src, style.frame.id);
      const fade = contentFade(c, capped);
      if (fade > 0) {
        const r = card.content;
        const y0 = r.y + r.height * (1 - fade);
        const edge = src.palette?.edge ?? "#ffffff";
        const g = ctx.createLinearGradient(0, y0, 0, r.y + r.height);
        g.addColorStop(0, toCss(edge, 0));
        g.addColorStop(0.55, toCss(edge, 0.7));
        g.addColorStop(1, toCss(edge, 1));
        ctx.fillStyle = g;
        ctx.fillRect(r.x, y0, r.width, r.y + r.height - y0);
      }
    }
  });
}
