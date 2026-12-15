/**
 * @module engine/postCardRenderer
 *
 * Offline ShotCandy-inspired Social Announcement & 5-Star Testimonial Card renderer.
 * Draws crisp vector typography, `#hashtag`/`@mention`/`https://link` inline accents,
 * deterministic initials/uploaded avatars, golden rating stars, and engagement footers
 * onto an offscreen `<canvas>` that plugs straight into the Studio scene composer.
 */
import type { PostCardState, PostCardThemeId } from '../types/studio';
import type { LoadedAssetEntry } from './renderer2d';

/** Contrast theme palette for `social` and `testimonial` cards. */
export interface PostCardTheme {
  id: PostCardThemeId;
  label: string;
  dark: boolean;
  bg: string;
  text: string;
  muted: string;
  line: string;
  star: string;
}

/** Five curated ShotCandy card themes matching paper, dark, and pastel launch backdrops. */
export const POST_CARD_THEMES: PostCardTheme[] = [
  {
    id: 'light',
    label: 'Paper Light',
    dark: false,
    bg: '#FFFFFF',
    text: '#1E1B18',
    muted: '#6E6259',
    line: 'rgba(30, 27, 24, 0.09)',
    star: '#F59E0B',
  },
  {
    id: 'cream',
    label: 'Warm Cream',
    dark: false,
    bg: '#FFF9F0',
    text: '#2A1F1A',
    muted: '#826E60',
    line: 'rgba(42, 31, 26, 0.1)',
    star: '#F59E0B',
  },
  {
    id: 'candy',
    label: 'Candy Tint',
    dark: false,
    bg: '#FFF0F5',
    text: '#3A1622',
    muted: '#96566A',
    line: 'rgba(154, 26, 64, 0.11)',
    star: '#FF4F7B',
  },
  {
    id: 'dark',
    label: 'Charcoal Dark',
    dark: true,
    bg: '#161518',
    text: '#F7EFE8',
    muted: '#A5988E',
    line: 'rgba(255, 255, 255, 0.11)',
    star: '#FFD84D',
  },
  {
    id: 'midnight',
    label: 'Midnight Violet',
    dark: true,
    bg: '#1A152E',
    text: '#F2EEFF',
    muted: '#A399C4',
    line: 'rgba(255, 255, 255, 0.11)',
    star: '#FFD84D',
  },
];

/** Curated 1-click Brand Launch templates for founders sharing releases, praise, and milestones. */
export const POST_CARD_EXAMPLES: Array<{
  id: string;
  label: string;
  patch: Partial<PostCardState>;
}> = [
  {
    id: 'launch-announcement',
    label: 'Launch Drop',
    patch: {
      variant: 'social',
      theme: 'light',
      accentColor: '#6366F1',
      name: 'Maya Chen',
      handle: '@mayabuilds',
      verified: true,
      body: 'Just launched our fastest release yet after 6 weeks of deep polish.\n\nZero setup, 100% browser-based, and built for #indiehackers sharing launches on #ShowHN.\n\nTry it live at distridash.com',
      dateLabel: 'Launch Day · 09:41 AM',
      replies: 48,
      reposts: 164,
      likes: 1240,
      rating: 5,
    },
  },
  {
    id: 'customer-review',
    label: '5★ Customer Quote',
    patch: {
      variant: 'testimonial',
      theme: 'cream',
      accentColor: '#EA580C',
      name: 'Daniel Vance',
      handle: 'Founder, MetricFlow',
      verified: true,
      body: 'Switched our whole changelog workflow over this week and cut launch graphic prep from 2 hours down to 4 minutes. Every #SaaS founder needs this.',
      dateLabel: 'Verified Customer Review',
      rating: 5,
      replies: null,
      reposts: null,
      likes: null,
    },
  },
  {
    id: 'mrr-milestone',
    label: 'MRR Milestone',
    patch: {
      variant: 'social',
      theme: 'midnight',
      accentColor: '#38BDF8',
      name: 'Alex Rivera',
      handle: '@alexships',
      verified: true,
      body: 'Crossed $2,400 MRR with $0 ad spend — purely consistent demos in #buildinpublic and @reddit communities.\n\nTrack which posts convert at distridash.com',
      dateLabel: 'Milestone Update · Q4',
      replies: 32,
      reposts: 89,
      likes: 842,
      rating: 5,
    },
  },
];

const AVATAR_GRADIENTS: Array<[string, string]> = [
  ['#FF4F7B', '#FF9A3C'],
  ['#6366F1', '#8B5CF6'],
  ['#0EA5E9', '#3B82F6'],
  ['#10B981', '#06B6D4'],
  ['#F59E0B', '#EC4899'],
  ['#EC4899', '#8B5CF6'],
];

const RICH_TOKEN_RE = /(https?:\/\/[^\s]+|(?<![\w.])#[A-Za-z0-9_]+|(?<![\w.])@[A-Za-z0-9_.-]+|\b[a-z0-9-]+\.(?:com|io|dev|app|co|ai)(?:\/[^\s]*)?)/gi;

/** Resolves a `PostCardTheme` cleanly by ID with fallback to `'light'`. */
export function getPostCardTheme(id: PostCardThemeId | string): PostCardTheme {
  return POST_CARD_THEMES.find((t) => t.id === id) ?? POST_CARD_THEMES[0]!;
}

/** Formats large counts succinctly (`1240` -> `'1.2K'`, `1200000` -> `'1.2M'`). */
export function formatCompactMetric(n: number): string {
  const safe = Math.max(0, Math.round(n));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(safe);
}

/** Extracts up to 2 uppercase avatar initials from a display name. */
export function computeAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0]!)[0] ?? '';
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1]!)[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function hashFnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Wraps multiline text paragraph-by-paragraph onto exact pixel width boundaries. */
export function wrapPostParagraphs(
  measureWidth: (txt: string) => number,
  text: string,
  maxWidth: number
): string[] {
  const out: string[] = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || measureWidth(candidate) <= maxWidth) {
        current = candidate;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/**
 * Splits pre-wrapped lines into styled segments (`[substring, isAccent]`) matched against the
 * full post body so URLs or `#tags` remain uniformly accented even when broken across lines.
 */
export function parseRichPostRuns(
  fullText: string,
  wrappedLines: string[]
): Array<Array<[string, boolean]>> {
  const normalizedFull = fullText.replace(/\r\n/g, '\n');
  const accentMask = new Uint8Array(normalizedFull.length);
  RICH_TOKEN_RE.lastIndex = 0;
  for (const m of normalizedFull.matchAll(RICH_TOKEN_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    accentMask.fill(1, start, end);
  }

  let cursor = 0;
  return wrappedLines.map((line) => {
    if (!line) {
      const nlIdx = normalizedFull.indexOf('\n', cursor);
      if (nlIdx >= 0) cursor = nlIdx + 1;
      return [];
    }
    const at = normalizedFull.indexOf(line, cursor);
    if (at < 0) return [[line, false]];
    cursor = at + line.length;

    const runs: Array<[string, boolean]> = [];
    for (let i = 0; i < line.length; i++) {
      const highlighted = accentMask[at + i] === 1;
      const prev = runs[runs.length - 1];
      if (prev && prev[1] === highlighted) {
        prev[0] += line[i]!;
      } else {
        runs.push([line[i]!, highlighted]);
      }
    }
    return runs;
  });
}

function drawStarPolygon(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 1 ? radius * 0.44 : radius;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawQuoteMarkGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  for (const ox of [0, 24]) {
    ctx.beginPath();
    ctx.arc(x + (ox + 10) * scale, y + 22 * scale, 9.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + (ox + 1.5) * scale, y + 20 * scale);
    ctx.quadraticCurveTo(x + (ox + 1.5) * scale, y + 4 * scale, x + (ox + 16) * scale, y);
    ctx.lineTo(x + (ox + 17) * scale, y + 4 * scale);
    ctx.quadraticCurveTo(x + (ox + 9.5) * scale, y + 8 * scale, x + (ox + 9.5) * scale, y + 16 * scale);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawVerifiedBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accentColor: string
): void {
  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.6, radius * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.42, cy + radius * 0.04);
  ctx.lineTo(cx - radius * 0.1, cy + radius * 0.36);
  ctx.lineTo(cx + radius * 0.46, cy - radius * 0.32);
  ctx.stroke();
  ctx.restore();
}

function drawMetricIcon(
  ctx: CanvasRenderingContext2D,
  kind: 'reply' | 'repost' | 'like',
  x: number,
  y: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'reply') {
    ctx.moveTo(4, 4.5);
    ctx.arcTo(16.5, 4.5, 16.5, 13, 3.5);
    ctx.arcTo(16.5, 13, 8, 13, 3.5);
    ctx.lineTo(8, 13);
    ctx.lineTo(4.5, 16.5);
    ctx.lineTo(4.5, 13);
    ctx.arcTo(2, 13, 2, 4.5, 2.5);
    ctx.arcTo(2, 4.5, 16.5, 4.5, 2.5);
    ctx.closePath();
  } else if (kind === 'repost') {
    ctx.moveTo(3, 9);
    ctx.lineTo(3, 7);
    ctx.arcTo(3, 4.5, 6, 4.5, 2.5);
    ctx.lineTo(15.5, 4.5);
    ctx.moveTo(13, 2);
    ctx.lineTo(15.5, 4.5);
    ctx.lineTo(13, 7);
    ctx.moveTo(17, 11);
    ctx.lineTo(17, 13);
    ctx.arcTo(17, 15.5, 14, 15.5, 2.5);
    ctx.lineTo(4.5, 15.5);
    ctx.moveTo(7, 13);
    ctx.lineTo(4.5, 15.5);
    ctx.lineTo(7, 18);
  } else {
    ctx.moveTo(10, 16.8);
    ctx.bezierCurveTo(4, 12.8, 2, 10, 2, 7.4);
    ctx.bezierCurveTo(2, 5, 3.9, 3.2, 6.1, 3.2);
    ctx.bezierCurveTo(7.8, 3.2, 9.2, 4.2, 10, 5.6);
    ctx.bezierCurveTo(10.8, 4.2, 12.2, 3.2, 13.9, 3.2);
    ctx.bezierCurveTo(16.1, 3.2, 18, 5, 18, 7.4);
    ctx.bezierCurveTo(18, 10, 16, 12.8, 10, 16.8);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}

function drawCircularAvatar(
  ctx: CanvasRenderingContext2D,
  card: PostCardState,
  assets: Map<string, LoadedAssetEntry>,
  x: number,
  y: number,
  diameter: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + diameter / 2, y + diameter / 2, diameter / 2, 0, Math.PI * 2);
  ctx.clip();

  const asset = card.avatarAssetId ? assets.get(card.avatarAssetId) : undefined;
  if (asset && asset.source) {
    const s = Math.min(asset.width, asset.height);
    const sx = (asset.width - s) / 2;
    const sy = (asset.height - s) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(asset.source, sx, sy, s, s, x, y, diameter, diameter);
  } else {
    const [colA, colB] = AVATAR_GRADIENTS[hashFnv1a(card.name || '?') % AVATAR_GRADIENTS.length]!;
    const grad = ctx.createLinearGradient(x, y, x + diameter, y + diameter);
    grad.addColorStop(0, colA);
    grad.addColorStop(1, colB);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, diameter, diameter);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(diameter * 0.38)}px Inter, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(computeAvatarInitials(card.name), x + diameter / 2, y + diameter / 2 + diameter * 0.02);
  }
  ctx.restore();
}

/**
 * Renders a complete Social Post or 5-Star Testimonial Launch Card onto a high-DPI offscreen
 * `<canvas>` (`cardWidth * renderScale` physical pixels) ready for `renderScene`.
 */
export function renderPostCardToCanvas(
  card: PostCardState,
  assets: Map<string, LoadedAssetEntry>,
  renderScale = 2
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const scale = Math.max(1, renderScale);
  const fScale = Math.max(0.8, Math.min(1.35, card.fontScale || 1));
  const width = Math.max(420, Math.min(840, card.cardWidth || 640));
  const pad = Math.round(36 * fScale);
  const innerW = width - pad * 2;
  const theme = getPostCardTheme(card.theme);

  const bodySize = Math.round((card.variant === 'testimonial' ? 23 : 21) * fScale);
  const lineH = Math.round(bodySize * 1.44);
  const nameSize = Math.round(17 * fScale);
  const handleSize = Math.round(14 * fScale);
  const avatarD = Math.round((card.variant === 'testimonial' ? 48 : 52) * fScale);

  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d');
  if (!pCtx) return null;

  const bodyFont = `${card.variant === 'testimonial' ? 500 : 400} ${bodySize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  pCtx.font = bodyFont;
  const wrappedLines = wrapPostParagraphs(
    (s) => pCtx.measureText(s).width,
    card.body || 'Write your launch update or customer praise here.',
    innerW
  ).slice(0, 14);
  const richLines = parseRichPostRuns(card.body || '', wrappedLines);

  const hasMetrics =
    card.variant === 'social' &&
    (card.replies !== null || card.reposts !== null || card.likes !== null);
  const hasFooter = hasMetrics || Boolean(card.dateLabel.trim());

  // Compute exact dynamic height cleanly
  let height = pad * 2;
  let bodyY = pad;
  if (card.variant === 'testimonial') {
    const quoteH = Math.round(44 * fScale);
    const bodyH = Math.max(lineH, wrappedLines.length * lineH);
    const attrGap = Math.round(28 * fScale);
    height = pad + quoteH + bodyH + attrGap + avatarD + pad;
    bodyY = pad + quoteH;
  } else {
    const headerH = avatarD + Math.round(20 * fScale);
    const bodyH = Math.max(lineH, wrappedLines.length * lineH);
    const footerH = hasFooter ? Math.round(22 * fScale) + Math.round(32 * fScale) : 0;
    height = pad + headerH + bodyH + footerH + pad;
    bodyY = pad + headerH;
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(scale, scale);

  // Card Surface Fill
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  if (card.variant === 'testimonial') {
    // 1. Opening quotation marks left + golden 1-5 rating stars top-right
    drawQuoteMarkGlyph(ctx, pad, pad, fScale * 0.9, card.accentColor || '#F59E0B');
    const starCount = Math.max(0, Math.min(5, Math.round(card.rating || 0)));
    if (starCount > 0) {
      ctx.fillStyle = theme.star;
      const starR = 9.5 * fScale;
      const step = 23 * fScale;
      for (let i = 0; i < starCount; i++) {
        drawStarPolygon(
          ctx,
          width - pad - starR - (starCount - 1 - i) * step,
          pad + 16 * fScale,
          starR
        );
      }
    }

    // 2. Quote lines with rich #tags/@mentions inline accents
    ctx.font = bodyFont;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (let i = 0; i < richLines.length; i++) {
      const runs = richLines[i]!;
      let cx = pad;
      const cy = bodyY + (i + 0.5) * lineH;
      for (const [seg, isAcc] of runs) {
        ctx.fillStyle = isAcc ? card.accentColor : theme.text;
        ctx.fillText(seg, cx, cy);
        cx += ctx.measureText(seg).width;
      }
    }

    // 3. Bottom Attribution (Avatar + Name + Handle / Company + Optional Date Badge)
    const ay = height - pad - avatarD;
    drawCircularAvatar(ctx, card, assets, pad, ay, avatarD);
    const tx = pad + avatarD + Math.round(14 * fScale);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.font = `700 ${nameSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = theme.text;
    const displayName = card.name.trim() || 'Happy Customer';
    ctx.fillText(displayName, tx, ay + avatarD * 0.34, innerW - avatarD - 40);
    if (card.verified) {
      const nw = ctx.measureText(displayName).width;
      drawVerifiedBadge(ctx, Math.min(width - pad - 12, tx + nw + 12), ay + avatarD * 0.34, 7.5 * fScale, card.accentColor);
    }

    ctx.font = `500 ${handleSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = theme.muted;
    const subLabel = [card.handle.trim(), card.dateLabel.trim()].filter(Boolean).join(' · ') || 'Founder';
    ctx.fillText(subLabel, tx, ay + avatarD * 0.72, innerW - avatarD - 20);
  } else {
    // 1. Social Header: Avatar + Display Name + Verified + @handle
    drawCircularAvatar(ctx, card, assets, pad, pad, avatarD);
    const tx = pad + avatarD + Math.round(14 * fScale);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.font = `700 ${nameSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = theme.text;
    const displayName = card.name.trim() || 'Founder';
    ctx.fillText(displayName, tx, pad + avatarD * 0.34, innerW - avatarD - 40);
    if (card.verified) {
      const nw = ctx.measureText(displayName).width;
      drawVerifiedBadge(ctx, Math.min(width - pad - 12, tx + nw + 12), pad + avatarD * 0.34, 7.5 * fScale, card.accentColor);
    }

    ctx.font = `500 ${handleSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(card.handle.trim() || '@founder', tx, pad + avatarD * 0.72, innerW - avatarD - 20);

    // 2. Social Copy Lines with inline rich highlights
    ctx.font = bodyFont;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (let i = 0; i < richLines.length; i++) {
      const runs = richLines[i]!;
      let cx = pad;
      const cy = bodyY + (i + 0.5) * lineH;
      for (const [seg, isAcc] of runs) {
        ctx.fillStyle = isAcc ? card.accentColor : theme.text;
        ctx.fillText(seg, cx, cy);
        cx += ctx.measureText(seg).width;
      }
    }

    // 3. Hairline Separator + Reply/Repost/Like Metrics & Timestamp
    if (hasFooter) {
      const footerTop = height - pad - Math.round(32 * fScale);
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, footerTop);
      ctx.lineTo(width - pad, footerTop);
      ctx.stroke();

      const rowY = footerTop + Math.round(22 * fScale);
      let mx = pad;
      const items: Array<{ kind: 'reply' | 'repost' | 'like'; val: number | null }> = [
        { kind: 'reply', val: card.replies },
        { kind: 'repost', val: card.reposts },
        { kind: 'like', val: card.likes },
      ];
      ctx.font = `600 ${Math.round(13.5 * fScale)}px Inter, ui-sans-serif, sans-serif`;
      for (const item of items) {
        if (item.val === null) continue;
        drawMetricIcon(ctx, item.kind, mx, rowY - 10, theme.muted);
        mx += 26;
        const label = formatCompactMetric(item.val);
        ctx.fillStyle = theme.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, rowY);
        mx += ctx.measureText(label).width + 24;
      }

      if (card.dateLabel.trim()) {
        ctx.font = `500 ${Math.round(12.5 * fScale)}px Inter, sans-serif`;
        ctx.fillStyle = theme.muted;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(card.dateLabel.trim(), width - pad, rowY, Math.max(90, width - mx - pad));
      }
    }
  }

  ctx.restore();
  return canvas;
}
