/**
 * Standalone Vector SVG Serializer for Code Mode
 *
 * Role in DistriDash Screenshot Beautifier:
 * Produces infinitely sharp, self-contained `<svg>` exports for Code-mode scenes with a
 * backdrop fill/gradient, drop-shadowed rounded window card, optional macOS/minimal title
 * bar, line-highlight accent strips, gutter line numbers, and syntax-colored `<tspan>` runs.
 *
 * Architectural pipeline position:
 * Dedicated vector export path parallel to the raster `exportSceneBlob` pipeline, sharing
 * layout measurements from {@link codeLayout} and palette lookups from `engine/code/themes.ts`.
 *
 * Coordinate systems & invariants:
 * - Output `<svg>` dimensions equal `(lay.width + 2 * pad) x (lay.height + 2 * pad)` where
 *   `pad` clamps `round(scene.canvas.padding * 0.85)` into `[24, 160]`.
 * - Because SVG 1.1 lacks native mesh and conic gradient primitives, `mesh` fills degrade to
 *   a two-stop diagonal `<linearGradient>` and `conic` fills map to `<radialGradient>`.
 * - All interpolated strings, colors, and token segments are XML-escaped via `escapeXml` and
 *   rendered with `xml:space="preserve"` so indentation whitespace is retained faithfully.
 *
 * Primary exports:
 * {@link exportCodeSvg}.
 */
import type { BackgroundFill, CodeContent, Scene } from "../scene/types";
import { codeLayout } from "./render";
import { categoryColor, getCodeTheme } from "./themes";

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Convert scene backdrop fill variants into SVG `<defs>` gradient markup and a `fill` attribute.
function backdropDefAndFill(fill: BackgroundFill): { defs: string; fillAttr: string } {
  if (fill.kind === "none") {
    return { defs: "", fillAttr: "none" };
  }
  if (fill.kind === "solid") {
    return { defs: "", fillAttr: escapeXml(fill.color) };
  }
  if (fill.kind === "linear") {
    // Convert CSS-style clockwise degrees (0 = bottom-to-top) into SVG percentage endpoints.
    const rad = ((fill.angle - 90) * Math.PI) / 180;
    const x1 = (50 - Math.cos(rad) * 50).toFixed(2);
    const y1 = (50 - Math.sin(rad) * 50).toFixed(2);
    const x2 = (50 + Math.cos(rad) * 50).toFixed(2);
    const y2 = (50 + Math.sin(rad) * 50).toFixed(2);
    const stops = fill.stops
      .map(
        (s) =>
          `<stop offset="${(s.offset * 100).toFixed(1)}%" stop-color="${escapeXml(s.color)}" />`,
      )
      .join("");
    return {
      defs: `<linearGradient id="bg-grad" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`,
      fillAttr: "url(#bg-grad)",
    };
  }
  if (fill.kind === "mesh") {
    // Approximate multi-point mesh fills as a diagonal gradient between the first two points.
    const first = fill.points[0]?.color ?? fill.base;
    const second = fill.points[1]?.color ?? first;
    return {
      defs: `<linearGradient id="bg-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${escapeXml(first)}" /><stop offset="100%" stop-color="${escapeXml(second)}" /></linearGradient>`,
      fillAttr: "url(#bg-grad)",
    };
  }
  if (fill.kind === "radial" || fill.kind === "conic") {
    const first = fill.stops[0]?.color ?? "#ffb38a";
    const last = fill.stops[fill.stops.length - 1]?.color ?? "#ff6f91";
    return {
      defs: `<radialGradient id="bg-grad" cx="50%" cy="50%" r="75%"><stop offset="0%" stop-color="${escapeXml(first)}" /><stop offset="100%" stop-color="${escapeXml(last)}" /></radialGradient>`,
      fillAttr: "url(#bg-grad)",
    };
  }
  return { defs: "", fillAttr: "#ffb38a" };
}

/**
 * Serialize a Code-mode {@link Scene} into a standalone vector `<svg>` XML string.
 *
 * @param scene Scene whose `content.kind` must be `"code"`.
 * @returns Complete UTF-8 `<svg>` markup ready for `.svg` download or clipboard copy.
 * @throws {Error} When `scene.content.kind !== "code"`.
 */
export function exportCodeSvg(scene: Scene): string {
  if (scene.content.kind !== "code") {
    throw new Error("exportCodeSvg requires scene.content.kind === 'code'");
  }
  const c: CodeContent = scene.content;
  const lay = codeLayout(c);
  const theme = getCodeTheme(c.theme);
  const pad = Math.max(24, Math.min(160, Math.round(scene.canvas.padding * 0.85)));
  const totalW = lay.width + pad * 2;
  const totalH = lay.height + pad * 2;
  const radius = Math.max(0, Math.min(40, scene.card.radius || 16));
  const highlightSet = new Set(c.highlight ?? []);
  const { defs, fillAttr } = backdropDefAndFill(scene.background.fill);

  const linesSvg: string[] = [];
  for (let i = 0; i < lay.lines.length; i++) {
    const lineNo = i + 1;
    const y = lay.codeY + i * lay.lineHeight;
    // Slight downward optical bias (+0.04 * lineHeight) matches Canvas 2D middle baseline alignment.
    const textY = y + lay.lineHeight * 0.54;

    if (highlightSet.has(lineNo)) {
      linesSvg.push(
        `<rect x="0" y="${y}" width="${lay.width}" height="${lay.lineHeight}" fill="${escapeXml(theme.highlight)}" />`,
        `<rect x="0" y="${y}" width="3" height="${lay.lineHeight}" fill="${escapeXml(theme.highlightAccent)}" />`,
      );
    }

    if (c.lineNumbers) {
      const gx = lay.padding + lay.gutterWidth - Math.round(lay.fontSize * 0.9);
      const gc = highlightSet.has(lineNo) ? theme.highlightAccent : theme.gutter;
      linesSvg.push(
        `<text x="${gx}" y="${textY.toFixed(1)}" text-anchor="end" dominant-baseline="middle" font-family="JetBrains Mono, SF Mono, Menlo, monospace" font-size="${Math.round(lay.fontSize * 0.86)}" fill="${escapeXml(gc)}">${lineNo}</text>`,
      );
    }

    const tspans = lay.lines[i]!
      .filter(([seg]) => seg.length > 0)
      .map(
        ([seg, cat]) =>
          `<tspan fill="${escapeXml(categoryColor(theme, cat))}">${escapeXml(seg)}</tspan>`,
      )
      .join("");

    linesSvg.push(
      `<text x="${lay.codeX}" y="${textY.toFixed(1)}" dominant-baseline="middle" xml:space="preserve" font-family="JetBrains Mono, SF Mono, Menlo, monospace" font-size="${lay.fontSize}">${tspans}</text>`,
    );
  }

  const barSvg =
    lay.titleBarHeight > 0
      ? [
          `<rect x="0" y="0" width="${lay.width}" height="${lay.titleBarHeight}" fill="${escapeXml(theme.bar)}" />`,
          `<rect x="0" y="${lay.titleBarHeight - 1}" width="${lay.width}" height="1" fill="${escapeXml(theme.barBorder)}" />`,
          ...(c.chrome === "mac"
            ? [
                `<circle cx="${lay.padding}" cy="${lay.titleBarHeight / 2}" r="6" fill="#ff5f57" />`,
                `<circle cx="${lay.padding + 20}" cy="${lay.titleBarHeight / 2}" r="6" fill="#febc2e" />`,
                `<circle cx="${lay.padding + 40}" cy="${lay.titleBarHeight / 2}" r="6" fill="#28c840" />`,
              ]
            : []),
          ...(c.title.trim()
            ? [
                `<text x="${lay.width / 2}" y="${lay.titleBarHeight / 2}" text-anchor="middle" dominant-baseline="middle" font-family="Inter, system-ui, sans-serif" font-size="13" font-weight="500" fill="${escapeXml(theme.title)}">${escapeXml(c.title.trim())}</text>`,
              ]
            : []),
        ].join("\n    ")
      : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
    `  <defs>`,
    ...(defs ? [`    ${defs}`] : []),
    `    <clipPath id="card-clip"><rect x="0" y="0" width="${lay.width}" height="${lay.height}" rx="${radius}" ry="${radius}" /></clipPath>`,
    `    <filter id="card-shadow" x="-15%" y="-15%" width="130%" height="145%"><feDropShadow dx="0" dy="22" stdDeviation="20" flood-color="#000000" flood-opacity="0.32" /></filter>`,
    `  </defs>`,
    ...(fillAttr !== "none"
      ? [`  <rect width="${totalW}" height="${totalH}" fill="${fillAttr}" />`]
      : []),
    `  <g transform="translate(${pad}, ${pad})" filter="url(#card-shadow)">`,
    `    <g clip-path="url(#card-clip)">`,
    `      <rect width="${lay.width}" height="${lay.height}" fill="${escapeXml(theme.surface)}" />`,
    ...(barSvg ? [`      ${barSvg}`] : []),
    `      ${linesSvg.join("\n      ")}`,
    `    </g>`,
    // Crisp 1px inner hairline stroke offset by 0.5px for half-pixel alignment on rounded edges.
    `    <rect x="0.5" y="0.5" width="${lay.width - 1}" height="${lay.height - 1}" rx="${radius}" ry="${radius}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1" />`,
    `  </g>`,
    `</svg>`,
  ].join("\n");
}
