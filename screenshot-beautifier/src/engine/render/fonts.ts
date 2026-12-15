/**
 * @fileoverview Beautifier Font Registry
 *
 * Maps logical font identifiers (`"ui"`, `"sans"`, `"display"`, `"serif"`, `"mono"`)
 * to deterministic CSS font-family stacks shared across Canvas 2D text measurement
 * (`measure.ts`), captions (`caption.ts`), vector annotations (`annotations.ts`), and
 * device/window frame chrome (`card.ts`).
 *
 * Primary exports:
 * - {@link FontDefinition}: Font metadata & CSS stack entry.
 * - {@link UI_FONT_ID}: Default UI stack identifier (`"ui"`).
 * - {@link ANNOTATION_FONTS}: Ordered font choices surfaced in annotation/caption controls.
 * - {@link registerFont}, {@link getFont}, {@link fontStack}.
 */

/** Logical font entry binding an internal ID to a UI label and CSS `font-family` stack. */
export interface FontDefinition {
  /** Stable font ID stored in scene specs (e.g. `"sans"`, `"display"`, `"serif"`, `"mono"`). */
  id: string;
  /** Human-readable label shown in typography pickers. */
  label: string;
  /** CSS `font-family` fallback chain assigned to `ctx.font`. */
  stack: string;
}

const SYSTEM_UI =
  '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';

const fonts = new Map<string, FontDefinition>([
  ["ui", { id: "ui", label: "UI", stack: SYSTEM_UI }],
  ["sans", { id: "sans", label: "Sans", stack: SYSTEM_UI }],
  [
    "display",
    {
      id: "display",
      label: "Display",
      stack: `"SF Pro Display", "Plus Jakarta Sans", ${SYSTEM_UI}`,
    },
  ],
  [
    "serif",
    {
      id: "serif",
      label: "Serif",
      stack: 'ui-serif, "New York", Georgia, "Times New Roman", serif',
    },
  ],
  [
    "mono",
    {
      id: "mono",
      label: "Mono",
      stack: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace',
    },
  ],
]);

/** Default logical font ID for window/device chrome labels. */
export const UI_FONT_ID = "ui";

/** Curated font options available to text annotations and scene captions. */
export const ANNOTATION_FONTS: readonly FontDefinition[] = [
  fonts.get("sans")!,
  fonts.get("display")!,
  fonts.get("serif")!,
  fonts.get("mono")!,
];

/**
 * Registers or overrides a font definition in the global font registry.
 *
 * @param def - Font entry keyed by `def.id`.
 */
export function registerFont(def: FontDefinition): void {
  fonts.set(def.id, def);
}

/**
 * Resolves a logical font ID to its {@link FontDefinition}, falling back to `"sans"`
 * when `id` is unknown.
 *
 * @param id - Logical font identifier.
 * @returns Matching `FontDefinition` or the default `"sans"` entry.
 */
export function getFont(id: string): FontDefinition {
  return fonts.get(id) ?? fonts.get("sans")!;
}

/**
 * Resolves a logical font ID directly to its CSS `font-family` stack string.
 *
 * @param id - Logical font identifier.
 * @returns CSS font stack string safe to interpolate into `ctx.font`.
 */
export function fontStack(id: string): string {
  return getFont(id).stack;
}
