/**
 * Studio Font Registry
 * Maps logical font IDs (`sans`, `display`, `serif`, `mono`) to CSS stacks shared
 * across Canvas rendering, captions, text annotations, and frame chrome.
 */
export interface FontDefinition {
  id: string;
  label: string;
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

export const UI_FONT_ID = "ui";

export const ANNOTATION_FONTS: readonly FontDefinition[] = [
  fonts.get("sans")!,
  fonts.get("display")!,
  fonts.get("serif")!,
  fonts.get("mono")!,
];

export function registerFont(def: FontDefinition): void {
  fonts.set(def.id, def);
}

export function getFont(id: string): FontDefinition {
  return fonts.get(id) ?? fonts.get("sans")!;
}

export function fontStack(id: string): string {
  return getFont(id).stack;
}
