/**
 * Vector Frame Family Layout & Canvas 2D Renderers
 *
 * Role in DistriDash Screenshot Beautifier:
 * Implements the geometry computation (`layout`) and two-pass Canvas 2D rendering
 * (`drawBack` and optional `drawFront`) for every vector frame family:
 * macOS application windows, desktop browsers, smartphones/tablets, laptops, and
 * design-canvas wireframes.
 *
 * Architectural pipeline position:
 * Registered into `src/engine/frames/registry.ts` and invoked by
 * `computeCardGeometry` (`layout/layout.ts`) and `drawCard` (`render/card.ts`).
 *
 * Coordinate systems & invariants:
 * - All frame coordinates operate in card units (`cu`), with the overall frame top-left
 *   at `(0, 0)`.
 * - Window and browser chrome scale by `ch = min(1, contentWidth / 625)` so narrow mobile
 *   screenshots do not receive oversized title bars.
 * - `drawBack` renders behind the screenshot plate; `drawFront` renders over the plate
 *   and inset mat (outer crisp hairline border, display punch-hole camera, or canvas
 *   selection handles and pixel-size badge).
 *
 * Primary exports:
 * {@link chromeUnit}, {@link fitText}, {@link windowKind}, {@link browserKind},
 * {@link DeviceOrientation}, {@link DeviceScreen}, {@link deviceScreen},
 * {@link deviceKind}, {@link laptopKind}, {@link CANVAS_FRAME_NAME}, {@link canvasKind},
 * {@link BUILTIN_KINDS}.
 */
import { toCss } from "../math/color";
import type { Radii, Rect, Size } from "../math/geometry";
import { roundedRectPath } from "../math/path";
import {
  clipPath,
  fillCircle,
  fillPath,
  fillRoundedRect,
  strokePath,
  withState,
} from "../render/draw";
import type { Ctx2D } from "../render/env";
import type {
  BrowserSpec,
  CanvasFrameSpec,
  DeviceButton,
  DeviceSpec,
  FrameDrawInput,
  FrameGeometry,
  FrameKind,
  LaptopSpec,
  TrafficLightsSpec,
  WindowSpec,
} from "./types";

/**
 * Compute the window/browser chrome scaling unit (`ch`) in card units (`cu`):
 * `1 ch = min(1, contentWidth / 625) cu`.
 * Landscape desktop shots receive full-size chrome (`1 cu`), while narrow portrait shots
 * scale chrome proportionally so traffic lights and URLs never crowd the title bar.
 *
 * @param content Unpadded screenshot dimensions in `cu`.
 * @returns Chrome scale factor in `[0, 1]`.
 */
export function chromeUnit(content: Size): number {
  return Math.min(1, Math.max(0, content.width) / 625);
}

/**
 * Truncate `text` with a trailing `"…"` using binary search on Canvas 2D text metrics
 * so the rendered string never exceeds `maxWidth` in the current context font.
 *
 * @param ctx Canvas 2D context with the target `font` already configured.
 * @param text Raw string to fit.
 * @param maxWidth Maximum allowed horizontal advance in current context units.
 * @returns Original `text` if it fits, truncated text + `"…"`, or `""` when `maxWidth <= 0`.
 */
export function fitText(ctx: Ctx2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  // Binary-search the longest prefix whose trimmed string + ellipsis stays within `maxWidth`.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid).trimEnd() + "…").width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo).trimEnd() + "…" : "";
}

/**
 * Shared layout calculation for top-chrome frames (`window` and `browser`).
 * Places the chrome bar above the plate and rounds only the outer corners.
 */
function windowLayout(
  barHeightCh: number,
  input: { plate: Size; content: Size; radius: number; smoothing: number },
): FrameGeometry {
  const ch = chromeUnit(input.content);
  const barH = barHeightCh * ch;
  const w = input.plate.width;
  const h = input.plate.height + barH;
  // Clamp corner radius to half the shortest total frame edge to avoid self-intersecting arcs.
  const r = Math.max(0, Math.min(input.radius, w / 2, h / 2));
  return {
    size: { width: w, height: h },
    screen: { x: 0, y: barH, width: input.plate.width, height: input.plate.height },
    // Screen top corners meet the bar flush; only bottom corners follow the frame radius.
    screenRadii: [0, 0, r, r],
    screenSmoothing: input.smoothing,
    outline: [
      {
        rect: { x: 0, y: 0, width: w, height: h },
        radii: [r, r, r, r],
        smoothing: input.smoothing,
      },
    ],
  };
}

interface BarTheme {
  barTop: string;
  barBottom: string;
  separator: string;
  topHighlight: string | null;
}

/**
 * Paint the shared window/browser header bar, opaque body backing, hairline separator,
 * optional dark-mode top highlight, and the three macOS traffic-light buttons.
 */
function drawBar(
  ctx: Ctx2D,
  geo: FrameGeometry,
  barH: number,
  hair: number,
  theme: BarTheme,
  body: string,
  lights: TrafficLightsSpec,
  mono: boolean,
  ch: number,
): void {
  const o = geo.outline[0]!;
  const r = o.radii[0];
  const path = roundedRectPath(o.rect, o.radii, o.smoothing);
  withState(ctx, () => {
    clipPath(ctx, path);
    // Solid body fill behind the screen region avoids transparent corner fringe before content draws.
    ctx.fillStyle = toCss(body);
    ctx.fillRect(0, barH, geo.size.width, geo.size.height - barH);
    const g = ctx.createLinearGradient(0, 0, 0, barH);
    g.addColorStop(0, toCss(theme.barTop));
    g.addColorStop(1, toCss(theme.barBottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, geo.size.width, barH);
    ctx.fillStyle = toCss(theme.separator);
    ctx.fillRect(0, barH - hair, geo.size.width, hair);
    if (theme.topHighlight) {
      // Span between top corner tangents so the highlight hugs the flat upper edge cleanly.
      ctx.fillStyle = toCss(theme.topHighlight);
      ctx.fillRect(r, hair / 2, Math.max(0, geo.size.width - 2 * r), hair);
    }
  });
  const palette = mono ? lights.mono : lights.colors;
  const d = lights.diameter * ch;
  const sw = lights.stroke * ch;
  for (let i = 0; i < 3; i++) {
    const c = palette[i] ?? palette[0]!;
    const cx = (lights.firstCenterX + i * lights.spacing) * ch;
    const cy = barH / 2;
    fillCircle(ctx, cx, cy, d / 2, c.fill);
    // Inset stroke by half its line width so the ring fits strictly inside diameter `d`.
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, d / 2 - sw / 2), 0, Math.PI * 2);
    ctx.strokeStyle = toCss(c.stroke);
    ctx.lineWidth = sw;
    ctx.stroke();
  }
}

/**
 * Stroke the outer 1px/hairline window border inset by `hair / 2` in `drawFront`
 * so the border sits cleanly atop both chrome bar and screenshot content edges.
 */
function drawWindowBorder(ctx: Ctx2D, geo: FrameGeometry, hair: number, color: string): void {
  const o = geo.outline[0]!;
  const rect: Rect = {
    x: hair / 2,
    y: hair / 2,
    width: o.rect.width - hair,
    height: o.rect.height - hair,
  };
  const radii = o.radii.map((r) => Math.max(0, r - hair / 2)) as unknown as Radii;
  strokePath(ctx, roundedRectPath(rect, radii, o.smoothing), color, hair);
}

// Never let scaled hairlines drop below one output pixel so borders stay crisp at low zoom.
const hairOf = (spec: { hairline: number }, ch: number, onePx: number) =>
  Math.max(onePx, spec.hairline * ch);

/**
 * macOS-style desktop application window frame (`kind: "window"`).
 * Renders a 20ch gradient title bar with traffic lights and centered title text, plus
 * a foreground hairline outline in `drawFront`. Supports card insets and corner radii.
 */
export const windowKind: FrameKind<WindowSpec> = {
  kind: "window",
  supportsInset: true,
  usesCardRadius: true,
  layout: (spec, input) => windowLayout(spec.barHeight, input),
  drawBack(ctx, spec, { ref, geometry, content, onePx, fontFamily }: FrameDrawInput) {
    const t = spec.themes[ref.theme];
    const ch = chromeUnit(content);
    const barH = spec.barHeight * ch;
    const hair = hairOf(spec, ch, onePx);
    const body = ref.theme === "dark" ? "#1c1b1a" : "#ffffff";
    const mono = ref.lights ? ref.lights === "mono" : Boolean(ref.monoLights);
    drawBar(ctx, geometry, barH, hair, t, body, spec.trafficLights, mono, ch);
    const title = ref.title?.trim();
    if (title) {
      withState(ctx, () => {
        ctx.font = `${spec.title.weight} ${spec.title.size * ch}px ${fontFamily}`;
        ctx.fillStyle = toCss(t.title);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const text = fitText(ctx, title, spec.title.maxWidthFraction * geometry.size.width);
        ctx.fillText(text, geometry.size.width / 2, barH / 2);
      });
    }
  },
  drawFront(ctx, spec, { ref, geometry, content, onePx }) {
    const ch = chromeUnit(content);
    drawWindowBorder(ctx, geometry, hairOf(spec, ch, onePx), spec.themes[ref.theme].border);
  },
};

/**
 * Draw a symmetric back (`dir: -1`) or forward (`dir: 1`) navigation chevron centered at `(cx, cy)`.
 */
function drawChevron(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  size: number,
  dir: -1 | 1,
  width: number,
): void {
  const half = size / 2;
  const q = size / 4;
  ctx.beginPath();
  ctx.moveTo(cx - dir * q, cy - half);
  ctx.lineTo(cx + dir * q, cy);
  ctx.lineTo(cx - dir * q, cy + half);
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

/**
 * Desktop web browser frame (`kind: "browser"`).
 * Renders a 32ch toolbar with traffic lights, back/forward chevrons (when space permits),
 * Safari/Chrome-styled address pill, centered padlock + URL or skeleton placeholder,
 * and a reload arrow glyph. Supports card insets and corner radii.
 */
export const browserKind: FrameKind<BrowserSpec> = {
  kind: "browser",
  supportsInset: true,
  usesCardRadius: true,
  layout: (spec, input) => windowLayout(spec.barHeight, input),
  drawBack(ctx, spec, { ref, geometry, content, onePx, fontFamily }) {
    const t = spec.themes[ref.theme];
    const ch = chromeUnit(content);
    const barH = spec.barHeight * ch;
    const hair = hairOf(spec, ch, onePx);
    const body = ref.theme === "dark" ? "#1c1b1f" : "#ffffff";
    const mono = ref.lights ? ref.lights === "mono" : Boolean(ref.monoLights);
    drawBar(ctx, geometry, barH, hair, t, body, spec.trafficLights, mono, ch);
    const w = geometry.size.width;
    const cy = barH / 2;
    const a = spec.address;
    const aw = Math.min(a.widthFraction * w, a.maxWidth * ch);
    const ah = a.height * ch;
    const ax = (w - aw) / 2;

    const nav = spec.nav;
    // Omit back/forward chevrons if the centered address pill would collide with them on narrow frames.
    if ((nav.forwardX + nav.size) * ch < ax) {
      withState(ctx, () => {
        ctx.strokeStyle = toCss(t.nav);
        drawChevron(ctx, nav.backX * ch, cy, nav.size * ch, -1, nav.stroke * ch);
        ctx.strokeStyle = toCss(t.nav, 0.45);
        drawChevron(ctx, nav.forwardX * ch, cy, nav.size * ch, 1, nav.stroke * ch);
      });
    }

    if (aw <= ah) return;
    const field: Rect = { x: ax, y: cy - ah / 2, width: aw, height: ah };
    const pillRadius = ref.browserVariant === "chrome" ? ah / 2 : a.radius * ch;
    fillRoundedRect(ctx, field, pillRadius, t.field);
    strokePath(
      ctx,
      roundedRectPath(
        {
          x: field.x + hair / 2,
          y: field.y + hair / 2,
          width: field.width - hair,
          height: field.height - hair,
        },
        Math.max(0, pillRadius - hair / 2),
      ),
      t.fieldBorder,
      hair,
    );

    withState(ctx, () => {
      ctx.font = `500 ${a.textSize * ch}px ${fontFamily}`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      const k = a.lockSize * ch;
      const gap = a.lockGap * ch;
      const reload = aw > 150 * ch;
      const room = aw - 24 * ch - k - gap - (reload ? 2 * k : 0);
      const rawUrl = (ref.url ?? "").trim();
      const text = rawUrl ? fitText(ctx, rawUrl, room) : "";
      const tw = text ? ctx.measureText(text).width : Math.min(room, 76 * ch);
      const groupW = k + gap + tw;
      // Center the `[lock + url]` pair inside the full frame width rather than the pill box.
      const lx = w / 2 - groupW / 2;

      // Padlock body and upper semicircular shackle.
      fillRoundedRect(
        ctx,
        { x: lx, y: cy - 0.1 * k, width: k, height: 0.62 * k },
        0.14 * k,
        t.lock,
      );
      ctx.beginPath();
      ctx.arc(lx + k / 2, cy - 0.1 * k, 0.26 * k, Math.PI, 2 * Math.PI);
      ctx.strokeStyle = toCss(t.lock);
      ctx.lineWidth = 1.1 * ch;
      ctx.stroke();

      if (text) {
        ctx.fillStyle = toCss(t.url);
        ctx.fillText(text, lx + k + gap, cy);
      } else if (tw > 0) {
        // Render a subtle rounded placeholder pill when the URL string is blank.
        const bh = a.textSize * 0.42 * ch;
        fillRoundedRect(
          ctx,
          { x: lx + k + gap, y: cy - bh / 2, width: tw, height: bh },
          bh / 2,
          toCss(t.url, 0.22),
        );
      }

      if (reload) {
        // Circular reload arrow arc + triangular arrowhead positioned near the right pill edge.
        const rx = field.x + field.width - 1.6 * k;
        const r = 0.42 * k;
        ctx.beginPath();
        ctx.arc(rx, cy, r, -0.35 * Math.PI, 1.45 * Math.PI);
        ctx.strokeStyle = toCss(t.nav);
        ctx.lineWidth = 0.95 * ch;
        ctx.lineCap = "round";
        ctx.stroke();

        const ax0 = rx + r * Math.cos(-0.35 * Math.PI);
        const ay0 = cy + r * Math.sin(-0.35 * Math.PI);
        const hs = 0.34 * k;
        ctx.beginPath();
        ctx.moveTo(ax0 - hs * 0.9, ay0 - hs * 0.35);
        ctx.lineTo(ax0 + hs * 0.15, ay0 + hs * 0.05);
        ctx.lineTo(ax0 - hs * 0.2, ay0 + hs * 0.95);
        ctx.fillStyle = toCss(t.nav);
        ctx.fill();
      }
    });
  },
  drawFront(ctx, spec, { ref, geometry, content, onePx }) {
    const ch = chromeUnit(content);
    drawWindowBorder(ctx, geometry, hairOf(spec, ch, onePx), spec.themes[ref.theme].border);
  },
};

/** Orientation of a vector phone or tablet hardware chassis. */
export type DeviceOrientation = "portrait" | "landscape";

/**
 * Resolved screen and inner letterboxed content placement returned by {@link deviceScreen}.
 */
export interface DeviceScreen {
  /** Outer display glass dimensions in card units (`cu`). */
  screen: Size;
  /** Content rectangle relative to the top-left of `screen` in `cu`. */
  content: Rect;
  /** Corner radius applied to `content` (`screenRadius` when full-bleed, smaller when inset). */
  contentRadius: number;
  /** Outer display glass corner radius in `cu`. */
  screenRadius: number;
  /** Resolved device chassis orientation (`"portrait"` or `"landscape"`). */
  orientation: DeviceOrientation;
}

/**
 * Compute how `content` sits inside a vector phone or tablet screen.
 * Standard same-orientation captures whose aspect ratio falls within `spec.fullBleed`
 * (or `spec.aspect`) render edge-to-edge; mismatched shots expand the display glass
 * symmetrically and reserve camera-safe clearance for punch-hole/island lenses.
 *
 * @param spec Device specification (`PHONE` or `TABLET`).
 * @param content Screenshot dimensions in `cu`.
 * @param want Optional explicit orientation override; when omitted, tracks content aspect (`w > h * 1.001`).
 * @returns Screen dimensions, content rect, corner radii, and resolved orientation.
 */
export function deviceScreen(
  spec: DeviceSpec,
  content: Size,
  want?: DeviceOrientation,
): DeviceScreen {
  const { width: w, height: h } = content;
  const short = Math.max(1e-9, Math.min(w, h));
  const long = Math.max(w, h);
  const wide = w > h * 1.001;
  const landscape = want ? want === "landscape" : wide;
  const orientation = landscape ? "landscape" : "portrait";
  const cS = Math.max(1e-9, landscape ? h : w);
  const cL = landscape ? w : h;
  const A = long / short;
  const fb = spec.fullBleed;
  // Phones allow full-bleed only in portrait; tablets and aspect-matched screens may fill either orientation.
  const bleedOk =
    landscape === wide &&
    (fb
      ? A >= fb.min && A <= fb.max && (!landscape || spec.id !== "phone")
      : A >= spec.aspect.min && A <= spec.aspect.max);
  if (bleedOk) {
    const rs = Math.min(spec.screenRadius * short, short / 2);
    return {
      screen: { width: w, height: h },
      content: { x: 0, y: 0, width: w, height: h },
      contentRadius: rs,
      screenRadius: rs,
      orientation,
    };
  }
  // Expand the short screen axis slightly so rounded display corners clear rectangular screenshots.
  let dS = cS * spec.screenRadius * 0.26;
  let S = cS + 2 * dS;
  let rs = spec.screenRadius * S;
  const cam = spec.camera;
  // Screen-mounted cameras reserve additional clearance on the long ends so content is never occluded.
  const camClear = cam.placement === "screen" ? ((cam.offset ?? 0) + cam.diameter * 1.5) * S : 0;
  const dLmin = Math.max(camClear, 0.6 * rs);
  let L = Math.max(cL + 2 * dLmin, spec.aspect.min * S);
  if (L > spec.aspect.max * S) {
    // Re-expand short side `S` when `L` would otherwise exceed the device's max aspect ratio.
    S = L / spec.aspect.max;
    dS = (S - cS) / 2;
    rs = spec.screenRadius * S;
    L = Math.max(cL + 2 * Math.max(camClear, 0.6 * rs), spec.aspect.min * S);
  }
  const dL = (L - cL) / 2;
  const screen = landscape ? { width: L, height: S } : { width: S, height: L };
  const rect: Rect = landscape
    ? { x: dL, y: dS, width: w, height: h }
    : { x: dS, y: dL, width: w, height: h };
  return {
    screen,
    content: rect,
    contentRadius: Math.max(0, rs - Math.max(dL, dS)),
    screenRadius: rs,
    orientation,
  };
}

interface DeviceMetrics {
  u: number;
  b: number;
  rim: number;
  rs: number;
  rb: number;
  p: number;
  body: Rect;
  landscape: boolean;
}

/**
 * Derive physical chassis dimensions (`body`), bezel, metallic rim, and button protrusion
 * in `cu` from a resolved screen box and orientation.
 */
function deviceMetrics(
  spec: DeviceSpec,
  screen: Size,
  orientation: "portrait" | "landscape" = "portrait",
): DeviceMetrics {
  const landscape = orientation === "landscape";
  const u =
    spec.unit === "width" && !landscape ? screen.width : Math.min(screen.width, screen.height);
  const b = spec.bezel * u;
  const rim = spec.rim * u;
  const rs = Math.min(spec.screenRadius * u, Math.min(screen.width, screen.height) / 2);
  const p = spec.buttonProtrusion * u;
  const padX = landscape ? spec.padAllSides : true;
  const padY = landscape ? true : spec.padAllSides;
  const body: Rect = {
    x: padX ? p : 0,
    y: padY ? p : 0,
    width: screen.width + 2 * b,
    height: screen.height + 2 * b,
  };
  return { u, b, rim, rs, rb: rs + b, p, body, landscape };
}

/**
 * Project portrait-defined hardware button intervals onto the active device orientation.
 * Rotating 90° counter-clockwise to landscape maps: right -> top, left -> bottom, top -> left (inverted).
 */
function deviceButtons(spec: DeviceSpec, m: DeviceMetrics): Rect[] {
  const { body, p } = m;
  return spec.buttons.map((btn) => {
    let side: DeviceButton["side"] | "bottom" = btn.side;
    let from = btn.from;
    let to = btn.to;
    if (m.landscape) {
      if (btn.side === "right") side = "top";
      else if (btn.side === "left") side = "bottom";
      else {
        side = "left";
        [from, to] = [1 - btn.to, 1 - btn.from];
      }
    }
    if (side === "top" || side === "bottom") {
      return {
        x: body.x + from * body.width,
        y: side === "top" ? body.y - p : body.y + body.height - p,
        width: (to - from) * body.width,
        height: 2 * p,
      };
    }
    return {
      x: side === "left" ? body.x - p : body.x + body.width - p,
      y: body.y + from * body.height,
      width: 2 * p,
      height: (to - from) * body.height,
    };
  });
}

/**
 * Draw a multi-layered circular camera housing with a faint bevel ring, dark glass lens,
 * and top-left specular glint.
 */
function drawCameraLens(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  d: number,
  housing: string,
  lens: string,
): void {
  fillCircle(ctx, cx, cy, d / 2, housing);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, d / 2 - Math.max(0.5, d * 0.03), 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.75, d * 0.06);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.stroke();
  ctx.restore();
  fillCircle(ctx, cx, cy, (d * 0.56) / 2, lens);
  fillCircle(ctx, cx - d * 0.1, cy - d * 0.1, d * 0.08, "#ffffff8c");
}

/**
 * Vector phone and tablet hardware chassis renderer (`kind: "device"`).
 * Renders side hardware buttons, metallic gradient rim, dark bezel, inner rim highlight,
 * and either a bezel-mounted (`drawBack`) or screen punch-hole (`drawFront`) camera lens.
 * Disables user insets and custom card corner radii.
 */
export const deviceKind: FrameKind<DeviceSpec> = {
  kind: "device",
  supportsInset: false,
  usesCardRadius: false,
  layout(spec, { plate, orientation }) {
    const ds = deviceScreen(spec, plate, orientation);
    const m = deviceMetrics(spec, ds.screen, ds.orientation);
    const landscape = ds.orientation === "landscape";
    const padW = landscape ? (spec.padAllSides ? 2 * m.p : 0) : 2 * m.p;
    const padH = landscape ? 2 * m.p : spec.padAllSides ? 2 * m.p : 0;
    const sx = m.body.x + m.b;
    const sy = m.body.y + m.b;
    const rb = ds.screenRadius + m.b;
    return {
      size: { width: m.body.width + padW, height: m.body.height + padH },
      screen: { x: sx, y: sy, width: ds.screen.width, height: ds.screen.height },
      screenRadii: [ds.screenRadius, ds.screenRadius, ds.screenRadius, ds.screenRadius],
      screenSmoothing: spec.smoothing,
      // Shadow & border silhouette follows `m.body` so protruding buttons do not distort shadows.
      outline: [{ rect: m.body, radii: [rb, rb, rb, rb], smoothing: spec.smoothing }],
      content: { ...ds.content, x: sx + ds.content.x, y: sy + ds.content.y },
      contentRadii: [ds.contentRadius, ds.contentRadius, ds.contentRadius, ds.contentRadius],
      screenFill: "black",
      orientation: ds.orientation,
    };
  },
  drawBack(ctx, spec, { ref, geometry, onePx }) {
    const t = spec.themes[ref.theme];
    const m = deviceMetrics(spec, geometry.screen, geometry.orientation);
    const { body } = m;
    const rb = (geometry.screenRadii[0] ?? m.rs) + m.b;
    // Draw buttons first so the metallic body sits cleanly over their inner half.
    for (const r of deviceButtons(spec, m)) {
      fillRoundedRect(ctx, r, Math.min(r.width, r.height) / 2, t.button);
    }
    const g = m.landscape
      ? ctx.createLinearGradient(0, body.y, 0, body.y + body.height)
      : ctx.createLinearGradient(body.x, 0, body.x + body.width, 0);
    t.rim.forEach((c, i) =>
      g.addColorStop(t.rim.length > 1 ? i / (t.rim.length - 1) : 0, toCss(c)),
    );
    fillPath(ctx, roundedRectPath(body, rb, spec.smoothing), g);
    const inner: Rect = {
      x: body.x + m.rim,
      y: body.y + m.rim,
      width: body.width - 2 * m.rim,
      height: body.height - 2 * m.rim,
    };
    fillRoundedRect(ctx, inner, rb - m.rim, t.bezel, spec.smoothing);
    const edge: Rect = {
      x: body.x + m.rim / 2,
      y: body.y + m.rim / 2,
      width: body.width - m.rim,
      height: body.height - m.rim,
    };
    strokePath(
      ctx,
      roundedRectPath(edge, rb - m.rim / 2, spec.smoothing),
      t.rimHighlight,
      Math.max(onePx, 0.35 * m.rim),
    );
    if (spec.camera.placement === "bezel" && ref.camera !== false) {
      const d = spec.camera.diameter * m.u;
      const cx = body.x + body.width / 2;
      const cy = body.y + m.b / 2;
      drawCameraLens(ctx, cx, cy, d, t.camera, t.lens);
    }
  },
  drawFront(ctx, spec, { ref, geometry }) {
    if (spec.camera.placement !== "screen" || ref.camera === false) return;
    const t = spec.themes[ref.theme];
    const m = deviceMetrics(spec, geometry.screen, geometry.orientation);
    const d = spec.camera.diameter * m.u;
    const along = m.b + (spec.camera.offset ?? 0) * m.u + d / 2;
    const cx = m.landscape ? m.body.x + along : m.body.x + m.body.width / 2;
    const cy = m.landscape ? m.body.y + m.body.height / 2 : m.body.y + along;
    drawCameraLens(ctx, cx, cy, d, t.camera, t.lens);
  },
};

/**
 * Compute proportional lid, bezel, and lower deck rectangles for a laptop frame in `cu`.
 */
function laptopMetrics(spec: LaptopSpec, screen: Size) {
  const W = screen.width;
  const bs = spec.bezelSide * W;
  const bt = spec.bezelTop * W;
  const bb = spec.bezelBottom * W;
  const lidW = W + 2 * bs;
  const lidH = screen.height + bt + bb;
  const deckW = spec.deck.widthRatio * lidW;
  const deckH = spec.deck.height * W;
  const lid: Rect = { x: (deckW - lidW) / 2, y: 0, width: lidW, height: lidH };
  const deck: Rect = { x: 0, y: lidH, width: deckW, height: deckH };
  const rt = spec.lidRadiusTop * W;
  const rbm = spec.lidRadiusBottom * W;
  return { W, bs, bt, bb, lid, deck, rim: spec.rim * W, lidRadii: [rt, rt, rbm, rbm] as Radii };
}

/**
 * Vector aluminum laptop frame renderer (`kind: "laptop"`).
 * Produces a two-shape `outline` (`[lid, deck]`) so drop shadows and border rings trace
 * both the upper display lid and wider lower keyboard lip. Letterboxes off-aspect shots
 * using `screenFill: "edge"`. Disables user insets and custom card corner radii.
 */
export const laptopKind: FrameKind<LaptopSpec> = {
  kind: "laptop",
  supportsInset: false,
  usesCardRadius: false,
  layout(spec, { plate }) {
    const A = plate.width / Math.max(1e-9, plate.height);
    // Clamp aspect ratio into `[spec.aspect.min, spec.aspect.max]` by expanding the screen rect.
    const screen: Size =
      A < spec.aspect.min
        ? { width: plate.height * spec.aspect.min, height: plate.height }
        : A > spec.aspect.max
          ? { width: plate.width, height: plate.width / spec.aspect.max }
          : plate;
    const m = laptopMetrics(spec, screen);
    const h = m.deck.height;
    const sr = spec.screenRadiusTop * m.W;
    const sx = m.lid.x + m.bs;
    const letterboxed = screen !== plate;
    return {
      size: { width: m.deck.width, height: m.lid.height + h },
      screen: { x: sx, y: m.bt, width: screen.width, height: screen.height },
      screenRadii: [sr, sr, 0, 0],
      ...(letterboxed
        ? {
            content: {
              x: sx + (screen.width - plate.width) / 2,
              y: m.bt + (screen.height - plate.height) / 2,
              width: plate.width,
              height: plate.height,
            },
            contentRadii: [0, 0, 0, 0] as Radii,
            screenFill: "edge" as const,
          }
        : {}),
      screenSmoothing: 0,
      outline: [
        { rect: m.lid, radii: m.lidRadii, smoothing: 0 },
        {
          rect: m.deck,
          radii: [0.15 * h, 0.15 * h, spec.deck.bottomRadius * h, spec.deck.bottomRadius * h],
          smoothing: 0,
        },
      ],
    };
  },
  drawBack(ctx, spec, { ref, geometry, onePx }) {
    const t = spec.themes[ref.theme];
    const m = laptopMetrics(spec, geometry.screen);
    // 1. Upper display lid: rim, bezel, top webcam, and dark hinge recess.
    fillPath(ctx, roundedRectPath(m.lid, m.lidRadii), t.rim);
    const inner: Rect = {
      x: m.lid.x + m.rim,
      y: m.rim,
      width: m.lid.width - 2 * m.rim,
      height: m.lid.height - 2 * m.rim,
    };
    fillRoundedRect(
      ctx,
      inner,
      m.lidRadii.map((r) => Math.max(0, r - m.rim)) as unknown as Radii,
      t.bezel,
    );
    fillCircle(
      ctx,
      m.lid.x + m.lid.width / 2,
      m.bt / 2,
      (spec.camera.diameter * m.W) / 2,
      t.camera,
    );
    const hw = spec.hinge.widthRatio * m.lid.width;
    const hh = spec.hinge.height * m.W;
    ctx.fillStyle = toCss(t.hinge);
    ctx.fillRect(m.lid.x + (m.lid.width - hw) / 2, m.lid.height - hh, hw, hh);

    // 2. Lower deck front lip: vertical metallic gradient, top specular line, and thumb notch.
    const deckShape = geometry.outline[1]!;
    const deckPath = roundedRectPath(deckShape.rect, deckShape.radii, 0);
    const g = ctx.createLinearGradient(0, m.deck.y, 0, m.deck.y + m.deck.height);
    g.addColorStop(0, toCss(t.deckTop));
    g.addColorStop(1, toCss(t.deckBottom));
    fillPath(ctx, deckPath, g);
    withState(ctx, () => {
      clipPath(ctx, deckPath);
      ctx.fillStyle = toCss(t.deckHighlight);
      ctx.fillRect(0, m.deck.y, m.deck.width, Math.max(onePx, 0.06 * m.deck.height));
    });
    const nw = spec.deck.notchWidth * m.W;
    const nd = spec.deck.notchDepth * m.deck.height;
    fillRoundedRect(
      ctx,
      { x: (m.deck.width - nw) / 2, y: m.deck.y, width: nw, height: nd },
      [0, 0, 0.9 * nd, 0.9 * nd],
      t.notch,
    );
  },
};

/** Default artboard name rendered above the `canvas` frame when `ref.title` is empty. */
export const CANVAS_FRAME_NAME = "Frame 1";

/** Compute top label band, bottom dimension-pill band, and side handle overhang in `cu`. */
function canvasBands(spec: CanvasFrameSpec) {
  const top = spec.labelSize * 1.25 + spec.labelGap;
  const bottom = spec.tag.gap + spec.tag.size + 2 * spec.tag.padY;
  const side = spec.handle / 2 + spec.handleStroke;
  return { top, bottom, side };
}

/**
 * Design-tool selection wireframe frame (`kind: "canvas"`).
 * Keeps `outline` tightly fitted around the screenshot plate so shadows hug the card,
 * while painting the artboard name above (`drawBack`) and the accent border, corner
 * resize handles, and pixel `W × H` pill below (`drawFront`).
 */
export const canvasKind: FrameKind<CanvasFrameSpec> = {
  kind: "canvas",
  supportsInset: true,
  usesCardRadius: true,
  layout(spec, input) {
    const { top, bottom, side } = canvasBands(spec);
    const w = input.plate.width;
    const h = input.plate.height;
    const r = Math.max(0, Math.min(input.radius, w / 2, h / 2));
    const screen: Rect = { x: side, y: top, width: w, height: h };
    const radii: Radii = [r, r, r, r];
    return {
      size: { width: w + 2 * side, height: top + h + bottom },
      screen,
      screenRadii: radii,
      screenSmoothing: input.smoothing,
      // Exclude top label, bottom size tag, and outer handle overhang from shadow/border outline.
      outline: [{ rect: screen, radii, smoothing: input.smoothing }],
    };
  },
  drawBack(ctx, spec, { ref, geometry, fontFamily }) {
    const t = spec.themes[ref.theme];
    const s = geometry.screen;
    withState(ctx, () => {
      ctx.font = `500 ${spec.labelSize}px ${fontFamily}`;
      ctx.fillStyle = toCss(t.label);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      const name = (ref.title ?? "").trim() || CANVAS_FRAME_NAME;
      ctx.fillText(fitText(ctx, name, s.width), s.x, s.y - spec.labelGap);
    });
  },
  drawFront(ctx, spec, { ref, geometry, onePx, fontFamily, pixels }) {
    const t = spec.themes[ref.theme];
    const s = geometry.screen;
    const line = Math.max(onePx, spec.stroke);
    strokePath(
      ctx,
      roundedRectPath(s, geometry.screenRadii, geometry.screenSmoothing),
      t.accent,
      line,
    );
    // Draw the four square corner resize handles centered on the screen bounding corners.
    const hs = spec.handle;
    const hw = Math.max(onePx, spec.handleStroke);
    for (const [x, y] of [
      [s.x, s.y],
      [s.x + s.width, s.y],
      [s.x + s.width, s.y + s.height],
      [s.x, s.y + s.height],
    ] as const) {
      const box: Rect = { x: x - hs / 2, y: y - hs / 2, width: hs, height: hs };
      fillRoundedRect(ctx, box, 0, t.handleFill);
      strokePath(ctx, roundedRectPath(box, 0), t.accent, hw);
    }
    if (ref.sizeTag === false || !pixels) return;
    withState(ctx, () => {
      const text = `${Math.round(pixels.width)} × ${Math.round(pixels.height)}`;
      ctx.font = `600 ${spec.tag.size}px ${fontFamily}`;
      const tw = ctx.measureText(text).width;
      const w = tw + 2 * spec.tag.padX;
      const h = spec.tag.size + 2 * spec.tag.padY;
      const box: Rect = {
        x: s.x + s.width / 2 - w / 2,
        y: s.y + s.height + spec.tag.gap,
        width: w,
        height: h,
      };
      fillRoundedRect(ctx, box, spec.tag.radius, t.accent);
      ctx.fillStyle = toCss(t.tagText);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // Slight downward optical offset centers tabular digits inside the rounded pill.
      ctx.fillText(text, box.x + w / 2, box.y + h / 2 + spec.tag.size * 0.04);
    });
  },
};

/** Ordered tuple of all built-in vector {@link FrameKind} renderers registered at startup. */
export const BUILTIN_KINDS = [
  windowKind,
  browserKind,
  deviceKind,
  laptopKind,
  canvasKind,
] as const;
