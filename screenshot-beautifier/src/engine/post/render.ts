/**
 * Social Post & 5-Star Testimonial Card Canvas Renderer
 *
 * Role in DistriDash Screenshot Beautifier:
 * Measures deterministic 1x card geometry and renders crisp vector Social Post and
 * 5-Star Testimonial cards onto Canvas 2D, complete with circular cover-fitted avatars
 * (or initials fallback), verified badges, highlighted `@mentions`/`#tags`/URLs,
 * 5-star vector ratings, and engagement metric icons.
 *
 * Architectural pipeline position:
 * Registers the `"post"` {@link ContentRenderer} via {@link registerContentRenderer},
 * allowing `engine/layout/layout.ts` and `engine/render/render.ts` to compose post cards
 * inside the standard clipping, border, 3D perspective tilt, shadow, and motion pipeline.
 *
 * Coordinate systems & invariants:
 * - {@link postLayout} computes all vertical anchors in logical 1x card space (`width`
 *   clamped to `[400, 1100]`, default `680`), keeping `metricsY` for `"social"` cards
 *   and `quoteY`/`starsY` for `"testimonial"` cards.
 * - {@link drawPost} maps logical units to `dc.rect` via `ctx.translate` + `ctx.scale`
 *   inside `ctx.save()/ctx.restore()` so stage zoom and export DPI remain crisp.
 *
 * Primary exports:
 * {@link PostLayout}, {@link initials}, {@link RichRun}, {@link richRuns},
 * {@link postLayout}, {@link drawPost}.
 */
import { pickImage } from "../assets/types";
import type { PostContent } from "../scene/types";
import { type Ctx2D } from "../render/env";
import {
  type ContentDrawContext,
  registerContentRenderer,
} from "../render/content";
import { measureText, wrapText } from "../render/measure";
import { getPostTheme } from "./themes";

const SANS_STACK = '"Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
const DISPLAY_STACK = '"Plus Jakarta Sans", "Inter", system-ui, sans-serif';

/**
 * Computed 1x geometry and wrapped text lines for either a `"social"` or `"testimonial"` post card.
 */
export interface PostLayout {
  /** Clamped logical card width in pixels (`400..1100`). */
  width: number;
  /** Total derived logical card height in pixels. */
  height: number;
  /** Proportional outer inset margin (`Math.round(width * 0.068)`). */
  padding: number;
  /** Scaled body copy font size in pixels. */
  fontSize: number;
  /** Vertical line advance in pixels (`Math.round(fontSize * 1.48)`). */
  lineHeight: number;
  /** Greedily wrapped body lines produced by `wrapText()`. */
  lines: string[];
  /** Y coordinate of the first wrapped body copy line. */
  bodyY: number;
  /** Diameter in pixels of the circular author avatar. */
  avatarSize: number;
  /** Top Y coordinate of the author row (header in social, footer in testimonial). */
  authorY: number;
  /** Top Y coordinate of the decorative opening quotation mark (testimonial variant only). */
  quoteY?: number;
  /** Font size of the decorative quotation mark (testimonial variant only). */
  quoteSize?: number;
  /** Top Y coordinate of the 5-star row when `rating > 0` (testimonial variant only). */
  starsY?: number;
  /** Bounding size of each star icon in pixels (testimonial variant only). */
  starSize?: number;
  /** Y coordinate of the horizontal hairline rule separating body copy and footer. */
  ruleY?: number;
  /** Top Y coordinate of the replies/reposts/likes footer row (social variant only). */
  metricsY?: number;
}

/**
 * Derive up to two uppercase avatar initials from a display name when no avatar image is set.
 *
 * @param name Author display name string.
 * @returns One- or two-character uppercase initials, or `"?"` when `name` is blank.
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0]![0] ?? "?").toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

/**
 * Contiguous inline text segment classified as plain prose or accented entity.
 */
export interface RichRun {
  /** Substring slice of the original line. */
  text: string;
  /** True when the run represents an `@mention`, `#hashtag`, or `http(s)://` URL. */
  accent: boolean;
}

/**
 * Split a single body line into alternating neutral prose runs and accent-colored
 * `@mentions`, `#tags`, and `http(s)://` URLs.
 *
 * @param text Single line of body copy.
 * @returns Non-empty ordered array of {@link RichRun} tokens covering `text`.
 */
export function richRuns(text: string): RichRun[] {
  const re = /(https?:\/\/[^\s]+|@[a-zA-Z0-9_]+|#[a-zA-Z0-9_]+)/g;
  const runs: RichRun[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) {
      runs.push({ text: text.slice(cursor, match.index), accent: false });
    }
    runs.push({ text: match[0], accent: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    runs.push({ text: text.slice(cursor), accent: false });
  }
  return runs.length > 0 ? runs : [{ text: "", accent: false }];
}

/**
 * Compute deterministic 1x layout metrics for a {@link PostContent} card.
 *
 * @param c Post content specification (`"social"` or `"testimonial"`).
 * @returns Resolved {@link PostLayout} geometry used by Canvas rendering and card sizing.
 */
export function postLayout(c: PostContent): PostLayout {
  const width = Math.max(400, Math.min(1100, c.width || 680));
  const padding = Math.round(width * 0.068);
  const innerW = width - padding * 2;
  const isTestimonial = c.variant === "testimonial";
  const fontSize = isTestimonial
    ? Math.round(Math.max(19, Math.min(30, width * 0.036)))
    : Math.round(Math.max(18, Math.min(27, width * 0.034)));
  const lineHeight = Math.round(fontSize * 1.48);
  const bodyFont = `400 ${fontSize}px ${SANS_STACK}`;
  const rawBody = c.text.trim() || "Write a customer quote or launch update…";
  const lines = wrapText(bodyFont, rawBody, innerW);
  const bodyH = lines.length * lineHeight;
  const avatarSize = Math.round(width * 0.072);

  if (isTestimonial) {
    const quoteSize = Math.round(width * 0.07);
    const stars = c.rating > 0;
    const starSize = Math.round(width * 0.031);
    const quoteY = padding;
    const starsY = stars ? quoteY + Math.round(quoteSize * 0.85) : undefined;
    const bodyY =
      stars && starsY !== undefined
        ? starsY + starSize + Math.round(padding * 0.45)
        : quoteY + Math.round(quoteSize * 0.9);
    const ruleY = bodyY + bodyH + Math.round(padding * 0.65);
    const authorY = ruleY + Math.round(padding * 0.48);
    const height = authorY + avatarSize + padding;
    return {
      width,
      height,
      padding,
      fontSize,
      lineHeight,
      lines,
      bodyY,
      avatarSize,
      authorY,
      quoteY,
      quoteSize,
      ...(starsY !== undefined ? { starsY, starSize } : {}),
      ruleY,
    };
  }

  // Social post layout (header author row -> body copy -> divider -> date + metrics row)
  const authorY = padding;
  const bodyY = authorY + avatarSize + Math.round(padding * 0.55);
  const ruleY = bodyY + bodyH + Math.round(padding * 0.6);
  const metricsY = ruleY + Math.round(padding * 0.48);
  const height = metricsY + Math.round(fontSize * 1.25) + padding;

  return {
    width,
    height,
    padding,
    fontSize,
    lineHeight,
    lines,
    bodyY,
    avatarSize,
    authorY,
    ruleY,
    metricsY,
  };
}

// Trace a 5-pointed star polygon alternating outer vertices and 0.43x inner vertices starting at 12 o'clock.
function drawStar(ctx: Ctx2D, cx: number, cy: number, outerR: number, fill: string): void {
  const innerR = outerR * 0.43;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawVerifiedBadge(ctx: Ctx2D, cx: number, cy: number, r: number, fill: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
  ctx.lineTo(cx - r * 0.1, cy + r * 0.34);
  ctx.lineTo(cx + r * 0.44, cy - r * 0.28);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(1.5, r * 0.24);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

function drawAuthorRow(
  ctx: Ctx2D,
  c: PostContent,
  lay: PostLayout,
  dc: ContentDrawContext,
  theme: ReturnType<typeof getPostTheme>,
): void {
  const x = lay.padding;
  const y = lay.authorY;
  const sz = lay.avatarSize;
  const cx = x + sz / 2;
  const cy = y + sz / 2;
  const r = sz / 2;

  const avatarSrc = c.avatarAssetId ? dc.assets.get(c.avatarAssetId) : undefined;
  const avatarImg = avatarSrc ? pickImage(avatarSrc, Math.round(sz * dc.pixelRatio)) : undefined;

  // Clip avatar inside its own save/restore scope so circular clipping never leaks to text below.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    // Cover-scale non-square portraits centered inside the circular crop.
    const scale = Math.max(sz / avatarImg.width, sz / avatarImg.height);
    const dw = avatarImg.width * scale;
    const dh = avatarImg.height * scale;
    ctx.drawImage(avatarImg.image, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = theme.avatarBg;
    ctx.fillRect(x, y, sz, sz);
    ctx.fillStyle = theme.avatarFg;
    ctx.font = `700 ${Math.round(sz * 0.4)}px ${DISPLAY_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials(c.name || "Founder"), cx, cy + 1);
  }
  ctx.restore();

  // Subtle avatar outline
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const textX = x + sz + Math.round(sz * 0.34);
  const nameSize = Math.round(lay.fontSize * 0.88);
  const handleSize = Math.round(lay.fontSize * 0.72);
  const nameText = c.name.trim() || "Indie Founder";
  const handleText = c.handle.trim();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `700 ${nameSize}px ${DISPLAY_STACK}`;
  ctx.fillStyle = theme.text;
  const nameY = handleText ? y + sz * 0.08 : y + (sz - nameSize) / 2;
  ctx.fillText(nameText, textX, nameY);

  if (c.verified) {
    const nw = measureText(ctx.font, nameText);
    const br = Math.max(6, Math.round(nameSize * 0.42));
    drawVerifiedBadge(ctx, textX + nw + br + 7, nameY + nameSize * 0.48, br, c.accent || theme.star);
  }

  if (handleText) {
    ctx.font = `500 ${handleSize}px ${SANS_STACK}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(handleText, textX, nameY + nameSize * 1.24);
  }
}

/**
 * Paint a {@link PostContent} card onto Canvas 2D inside `dc.rect`.
 * Preserves caller transform/clip state with outer `ctx.save()/ctx.restore()`.
 *
 * @param ctx Target 2D drawing context (clipped to card geometry by the outer renderer).
 * @param c Post content specification.
 * @param dc Draw context providing destination `rect`, `assets`, and `pixelRatio`.
 */
export function drawPost(ctx: Ctx2D, c: PostContent, dc: ContentDrawContext): void {
  const lay = postLayout(c);
  const theme = getPostTheme(c.theme);
  const accent = c.accent || "#ff5c8a";
  const sx = dc.rect.width / lay.width;
  const sy = dc.rect.height / lay.height;

  ctx.save();
  ctx.translate(dc.rect.x, dc.rect.y);
  ctx.scale(sx, sy);

  // 1. Card background fill
  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, lay.width, lay.height);

  // Subtle top accent hairline on testimonial cards
  if (c.variant === "testimonial") {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, lay.width, 4);
  }

  // 2. Testimonial quotation mark & 5-star bar (or header author row for social cards)
  if (c.variant === "testimonial" && lay.quoteY !== undefined && lay.quoteSize !== undefined) {
    ctx.fillStyle = theme.quote;
    ctx.font = `800 ${lay.quoteSize}px Georgia, serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("“", lay.padding - 4, lay.quoteY - 6);

    if (lay.starsY !== undefined && lay.starSize !== undefined) {
      const gap = Math.round(lay.starSize * 0.3);
      const radius = lay.starSize * 0.48;
      const startX = lay.padding + radius;
      const cy = lay.starsY + lay.starSize * 0.5;
      for (let i = 0; i < 5; i++) {
        const active = i < Math.round(c.rating);
        drawStar(
          ctx,
          startX + i * (lay.starSize + gap),
          cy,
          radius,
          active ? accent || theme.star : theme.starOff,
        );
      }
    }
  } else {
    drawAuthorRow(ctx, c, lay, dc, theme);
  }

  // 3. Body lines with accent highlights on @mentions, #hashtags, and URLs
  const bodyFont = `400 ${lay.fontSize}px ${SANS_STACK}`;
  ctx.font = bodyFont;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  lay.lines.forEach((line, idx) => {
    const y = lay.bodyY + idx * lay.lineHeight;
    let x = lay.padding;
    for (const run of richRuns(line)) {
      ctx.fillStyle = run.accent ? accent : theme.text;
      ctx.fillText(run.text, x, y);
      x += measureText(bodyFont, run.text);
    }
  });

  // 4. Divider rule
  if (lay.ruleY !== undefined) {
    ctx.fillStyle = theme.rule;
    ctx.fillRect(lay.padding, lay.ruleY, lay.width - lay.padding * 2, 1.5);
  }

  // 5. Footer row (author + date for testimonials; engagement icons + date for social posts)
  if (c.variant === "testimonial") {
    drawAuthorRow(ctx, c, lay, dc, theme);
    if (c.date.trim()) {
      ctx.font = `500 ${Math.round(lay.fontSize * 0.68)}px ${SANS_STACK}`;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(c.date.trim(), lay.width - lay.padding, lay.authorY + lay.avatarSize / 2);
    }
  } else if (lay.metricsY !== undefined) {
    const metaSize = Math.round(lay.fontSize * 0.72);
    const metaFont = `500 ${metaSize}px ${SANS_STACK}`;
    ctx.font = metaFont;
    ctx.textBaseline = "top";
    ctx.fillStyle = theme.muted;

    let x = lay.padding;
    const items: Array<{ label: string; value: string; icon: "reply" | "repost" | "like" }> = [
      { label: "Replies", value: c.metrics.replies.trim(), icon: "reply" },
      { label: "Reposts", value: c.metrics.reposts.trim(), icon: "repost" },
      { label: "Likes", value: c.metrics.likes.trim(), icon: "like" },
    ].filter((it) => Boolean(it.value)) as Array<{
      label: string;
      value: string;
      icon: "reply" | "repost" | "like";
    }>;

    for (const it of items) {
      const iy = lay.metricsY + metaSize * 0.55;
      // Isolate vector glyph stroke/fill attributes per metric icon.
      ctx.save();
      ctx.strokeStyle = it.icon === "like" ? accent : theme.muted;
      ctx.fillStyle = it.icon === "like" ? accent : theme.muted;
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const r = metaSize * 0.36;
      if (it.icon === "reply") {
        ctx.beginPath();
        ctx.arc(x + r, iy, r, 0, Math.PI * 1.65);
        ctx.lineTo(x + r * 0.25, iy + r * 1.1);
        ctx.closePath();
        ctx.stroke();
      } else if (it.icon === "repost") {
        ctx.beginPath();
        ctx.moveTo(x + 2, iy - r * 0.45);
        ctx.lineTo(x + r * 1.8, iy - r * 0.45);
        ctx.moveTo(x + r * 1.8, iy + r * 0.45);
        ctx.lineTo(x + 2, iy + r * 0.45);
        ctx.stroke();
      } else {
        ctx.beginPath();
        const hx = x + r;
        const hy = iy - r * 0.15;
        ctx.moveTo(hx, hy + r * 0.9);
        ctx.bezierCurveTo(hx - r * 1.3, hy, hx - r * 0.9, hy - r, hx, hy - r * 0.25);
        ctx.bezierCurveTo(hx + r * 0.9, hy - r, hx + r * 1.3, hy, hx, hy + r * 0.9);
        ctx.fill();
      }
      ctx.restore();

      const labelX = x + metaSize * 1.05;
      ctx.fillStyle = theme.text;
      ctx.font = `600 ${metaSize}px ${SANS_STACK}`;
      ctx.textAlign = "left";
      ctx.fillText(it.value, labelX, lay.metricsY);
      x = labelX + measureText(ctx.font, it.value) + Math.round(lay.padding * 0.65);
    }

    if (c.date.trim()) {
      ctx.font = metaFont;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "right";
      ctx.fillText(c.date.trim(), lay.width - lay.padding, lay.metricsY);
    }
  }

  ctx.restore();
}

// Self-register the `"post"` renderer so `layoutAny` and `renderScene` handle social/testimonial cards.
registerContentRenderer<PostContent>("post", {
  naturalSize(c) {
    const { width, height } = postLayout(c);
    return { width, height };
  },
  draw(ctx, c, dc) {
    drawPost(ctx, c, dc);
  },
});
