/**
 * Code Window Syntax Palettes & Semantic Token Categories
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines the 16 canonical semantic syntax categories and curated dark/light {@link CodeTheme}
 * palettes used to colorize Code mode cards cleanly across Canvas 2D and vector SVG export.
 *
 * Architectural pipeline position:
 * Consumed by `engine/code/render.ts`, `engine/code/svg.ts`, and `src/lib/code/highlight.ts`.
 *
 * Data flow & invariants:
 * - {@link CODE_CATEGORIES} order (`0..15`) is ABI-coupled to the `#0000NN` sentinel hex palette
 *   used inside Shiki tokenization so any Shiki theme switch can re-skin cached tokens
 *   synchronously without re-tokenizing source text.
 * - Unknown theme IDs fall back deterministically to `CODE_THEMES[0]` (`"midnight-candy"`),
 *   and out-of-range category indices fall back to `"plain"`.
 *
 * Primary exports:
 * {@link CODE_CATEGORIES}, {@link CodeCategory}, {@link CodeTheme}, {@link CODE_THEMES},
 * {@link getCodeTheme}, {@link categoryColor}.
 */

/**
 * Ordered tuple of 16 semantic syntax token slots mapped 1:1 with Shiki sentinel indices `0..15`.
 */
export const CODE_CATEGORIES = [
  "plain",
  "comment",
  "keyword",
  "string",
  "number",
  "constant",
  "function",
  "type",
  "variable",
  "property",
  "tag",
  "operator",
  "regexp",
  "heading",
  "inserted",
  "deleted",
] as const;

/** Union of valid semantic syntax token category keys. */
export type CodeCategory = (typeof CODE_CATEGORIES)[number];

/**
 * Complete visual palette for a Code card window, chrome bar, line highlights, and syntax tokens.
 */
export interface CodeTheme {
  /** Stable theme identifier stored in `CodeContent.theme`. */
  id: string;
  /** Human-readable theme name shown in the Code inspector selector. */
  name: string;
  /** Main code editor background color. */
  surface: string;
  /** Window title bar background color. */
  bar: string;
  /** 1px separator rule drawn below the window title bar. */
  barBorder: string;
  /** Text color for the centered window filename/title. */
  title: string;
  /** Default text color for line numbers in the left gutter. */
  gutter: string;
  /** Translucent row fill drawn behind highlighted line numbers. */
  highlight: string;
  /** Left 3px accent bar and active line-number color for highlighted lines. */
  highlightAccent: string;
  /** Whether the theme represents a dark editor surface (informs UI chrome contrast). */
  dark: boolean;
  /** Foreground CSS color table covering every {@link CodeCategory}. */
  colors: Record<CodeCategory, string>;
}

/**
 * Built-in collection of dark and light syntax color themes for Code mode.
 */
export const CODE_THEMES: readonly CodeTheme[] = [
  {
    id: "midnight-candy",
    name: "Midnight Candy",
    surface: "#12131c",
    bar: "#181a26",
    barBorder: "#25283a",
    title: "#8c93b0",
    gutter: "#4c5372",
    highlight: "rgba(255, 111, 145, 0.14)",
    highlightAccent: "#ff6f91",
    dark: true,
    colors: {
      plain: "#e7e9f4",
      comment: "#666e8f",
      keyword: "#ff79a9",
      string: "#ffd18c",
      number: "#ffb38a",
      constant: "#ff9b82",
      function: "#8be9fd",
      type: "#b8c7ff",
      variable: "#f3f4fa",
      property: "#a5f3c8",
      tag: "#ff79a9",
      operator: "#ff9cc2",
      regexp: "#f7a8b8",
      heading: "#ffd18c",
      inserted: "#7ae6ad",
      deleted: "#ff758f",
    },
  },
  {
    id: "sherbet",
    name: "Sherbet Warm",
    surface: "#1e161b",
    bar: "#271d23",
    barBorder: "#392b33",
    title: "#b59ca6",
    gutter: "#6e5662",
    highlight: "rgba(255, 179, 138, 0.14)",
    highlightAccent: "#ffb38a",
    dark: true,
    colors: {
      plain: "#f8ebe4",
      comment: "#866d76",
      keyword: "#ff85a1",
      string: "#ffd699",
      number: "#ffae85",
      constant: "#ffb3c6",
      function: "#99e2d8",
      type: "#ffc9a9",
      variable: "#fff4ee",
      property: "#bfe8c9",
      tag: "#ff85a1",
      operator: "#ffb38a",
      regexp: "#f4a3c4",
      heading: "#ffd699",
      inserted: "#8ae3a8",
      deleted: "#ff7a8a",
    },
  },
  {
    id: "licorice",
    name: "Licorice Ink",
    surface: "#0d0d10",
    bar: "#141418",
    barBorder: "#232329",
    title: "#8b8b96",
    gutter: "#4c4c58",
    highlight: "rgba(255, 255, 255, 0.08)",
    highlightAccent: "#e4e4ec",
    dark: true,
    colors: {
      plain: "#ececf2",
      comment: "#686875",
      keyword: "#f28bb2",
      string: "#a6e3a1",
      number: "#fab387",
      constant: "#cba6f7",
      function: "#89b4fa",
      type: "#f9e2af",
      variable: "#ececf2",
      property: "#94e2d5",
      tag: "#f38ba8",
      operator: "#a6adc8",
      regexp: "#f5c2e7",
      heading: "#89b4fa",
      inserted: "#a6e3a1",
      deleted: "#f38ba8",
    },
  },
  {
    id: "blueberry",
    name: "Blueberry Dusk",
    surface: "#0e1526",
    bar: "#141e35",
    barBorder: "#223052",
    title: "#8da2cb",
    gutter: "#4a5c85",
    highlight: "rgba(96, 165, 250, 0.16)",
    highlightAccent: "#60a5fa",
    dark: true,
    colors: {
      plain: "#e6edf9",
      comment: "#6479a5",
      keyword: "#c4b5fd",
      string: "#99f6e4",
      number: "#fbcfe8",
      constant: "#fcd34d",
      function: "#7dd3fc",
      type: "#a5b4fc",
      variable: "#f1f5ff",
      property: "#6ee7b7",
      tag: "#f9a8d4",
      operator: "#93c5fd",
      regexp: "#f472b6",
      heading: "#93c5fd",
      inserted: "#6ee7b7",
      deleted: "#fda4af",
    },
  },
  {
    id: "mint-julep",
    name: "Mint Terminal",
    surface: "#0d1917",
    bar: "#132320",
    barBorder: "#1f3732",
    title: "#89aea6",
    gutter: "#486b63",
    highlight: "rgba(52, 211, 153, 0.14)",
    highlightAccent: "#34d399",
    dark: true,
    colors: {
      plain: "#e3f4ef",
      comment: "#5e8279",
      keyword: "#6ee7b7",
      string: "#fde68a",
      number: "#fdba74",
      constant: "#a7f3d0",
      function: "#7dd3fc",
      type: "#99f6e4",
      variable: "#effaf7",
      property: "#a5f3fc",
      tag: "#5eead4",
      operator: "#6ee7b7",
      regexp: "#fbcfe8",
      heading: "#fde68a",
      inserted: "#6ee7b7",
      deleted: "#fca5a5",
    },
  },
  {
    id: "paper",
    name: "Paper Crisp",
    surface: "#ffffff",
    bar: "#f8f7f5",
    barBorder: "#ebe8e4",
    title: "#7a736e",
    gutter: "#b4aca5",
    highlight: "rgba(255, 92, 138, 0.08)",
    highlightAccent: "#ff5c8a",
    dark: false,
    colors: {
      plain: "#241f1c",
      comment: "#998f88",
      keyword: "#d6336c",
      string: "#0c8599",
      number: "#d9480f",
      constant: "#ae3ec9",
      function: "#3b5bdb",
      type: "#b06500",
      variable: "#241f1c",
      property: "#2b8a3e",
      tag: "#d6336c",
      operator: "#6e6560",
      regexp: "#c2255c",
      heading: "#3b5bdb",
      inserted: "#2b8a3e",
      deleted: "#c92a2a",
    },
  },
  {
    id: "cotton-candy",
    name: "Cotton Candy",
    surface: "#fff9fc",
    bar: "#fdf1f7",
    barBorder: "#f5dfeb",
    title: "#9a768a",
    gutter: "#c7a9ba",
    highlight: "rgba(219, 39, 119, 0.08)",
    highlightAccent: "#ec4899",
    dark: false,
    colors: {
      plain: "#2d1a26",
      comment: "#9c7c8e",
      keyword: "#db2777",
      string: "#0f766e",
      number: "#ea580c",
      constant: "#9333ea",
      function: "#2563eb",
      type: "#b45309",
      variable: "#2d1a26",
      property: "#059669",
      tag: "#db2777",
      operator: "#7c586d",
      regexp: "#be185d",
      heading: "#2563eb",
      inserted: "#059669",
      deleted: "#dc2626",
    },
  },
];

/**
 * Resolve a {@link CodeTheme} by identifier, falling back to `"midnight-candy"` when unknown.
 *
 * @param id Theme ID from `CodeContent.theme`.
 * @returns Matching {@link CodeTheme} palette definition.
 */
export function getCodeTheme(id: string): CodeTheme {
  return CODE_THEMES.find((t) => t.id === id) ?? CODE_THEMES[0]!;
}

/**
 * Look up the CSS foreground color for a numeric Shiki token category index in `theme`.
 *
 * @param theme Active {@link CodeTheme} palette.
 * @param categoryIndex Zero-based slot index into {@link CODE_CATEGORIES}.
 * @returns CSS color string (defaults to `theme.colors.plain` for out-of-range indices).
 */
export function categoryColor(theme: CodeTheme, categoryIndex: number): string {
  const cat = CODE_CATEGORIES[categoryIndex] ?? "plain";
  return theme.colors[cat];
}
