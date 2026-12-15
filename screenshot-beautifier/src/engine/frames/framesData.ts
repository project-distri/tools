/**
 * Vector Frame Drawing Constants & Theme Tokens
 *
 * Role in DistriDash Screenshot Beautifier:
 * Serves as the single source of truth for proportional geometry metrics, typography
 * sizing, control placements, and light/dark color palettes across all built-in
 * vector frame presets (`macos`, `browser`, `phone`, `tablet`, `laptop`, `canvas`).
 *
 * Architectural pipeline position:
 * Consumed directly by `src/engine/frames/specs.ts` to construct strongly typed
 * {@link FrameSpec} records registered into the runtime frame catalog.
 *
 * Coordinate units & invariants:
 * - Window and browser chrome metrics are authored in chrome units (`ch`), where
 *   `1 ch = min(1, contentWidth / 625) cu` so narrow portrait captures scale chrome down.
 * - Phone, tablet, and laptop proportions are expressed as dimensionless fractions of
 *   the device screen's short side or width.
 * - Design canvas wireframe tokens are expressed directly in card units (`cu`,
 *   reference screenshot side = `1000 cu`).
 *
 * Primary exports:
 * {@link FRAMES_DATA}.
 */

/**
 * Immutable catalog of geometric constants and light/dark theme palettes for
 * all built-in vector frames.
 */
export const FRAMES_DATA = {
  /** macOS desktop application window title bar metrics and themes (in `ch`). */
  macos: {
    barHeight: 20,
    hairline: 0.7,
    trafficLights: {
      diameter: 8.4,
      spacing: 13.9,
      firstCenterX: 13.9,
      stroke: 0.5,
      colors: [
        { fill: "#F96057", stroke: "#DA4A42" },
        { fill: "#F8BE3B", stroke: "#D9A02A" },
        { fill: "#3AC553", stroke: "#2BA841" },
      ],
      mono: [
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
      ],
    },
    title: { size: 9, weight: 600, maxWidthFraction: 0.6, sample: "DistriDash — Analytics" },
    themes: {
      light: {
        barTop: "#F7F5F3",
        barBottom: "#ECE9E6",
        separator: "#0000001A",
        border: "#00000024",
        title: "#4D4843",
        topHighlight: null as string | null,
      },
      dark: {
        barTop: "#3B3937",
        barBottom: "#2E2C2B",
        separator: "#00000073",
        border: "#FFFFFF24",
        title: "#D3CEC9",
        topHighlight: "#FFFFFF14" as string | null,
      },
    },
  },
  /** Desktop browser toolbar, nav arrows, address bar pill, and theme palettes (in `ch`). */
  browser: {
    barHeight: 32,
    hairline: 0.7,
    trafficLights: {
      diameter: 8.4,
      spacing: 13.9,
      firstCenterX: 13.9,
      stroke: 0.5,
      colors: [
        { fill: "#F96057", stroke: "#DA4A42" },
        { fill: "#F8BE3B", stroke: "#D9A02A" },
        { fill: "#3AC553", stroke: "#2BA841" },
      ],
      mono: [
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
        { fill: "#CFCAC4", stroke: "#BDB7B0" },
      ],
    },
    nav: { backX: 66, forwardX: 80, size: 7, stroke: 1.3 },
    address: {
      widthFraction: 0.46,
      maxWidth: 520,
      height: 20,
      radius: 6,
      textSize: 8.6,
      lockSize: 6.2,
      lockGap: 4,
      sample: "distridash.com",
    },
    themes: {
      light: {
        barTop: "#F4F2F0",
        barBottom: "#F0EDEA",
        separator: "#00000017",
        border: "#00000024",
        field: "#FFFFFF",
        fieldBorder: "#00000012",
        url: "#57524D",
        lock: "#8E8983",
        nav: "#9A958F",
        topHighlight: null as string | null,
      },
      dark: {
        barTop: "#2E2D31",
        barBottom: "#29282C",
        separator: "#00000080",
        border: "#FFFFFF1F",
        field: "#1E1D21",
        fieldBorder: "#FFFFFF10",
        url: "#C3BEC8",
        lock: "#8D8993",
        nav: "#7F7B85",
        topHighlight: "#FFFFFF12" as string | null,
      },
    },
  },
  /** Modern bezel-less vector smartphone proportions (fractions of short display axis). */
  phone: {
    bezel: 0.038,
    rim: 0.011,
    screenRadius: 0.135,
    buttonProtrusion: 0.009,
    camera: { placement: "screen" as const, diameter: 0.03, offset: 0.026 },
    buttons: [
      { side: "left" as const, from: 0.2, to: 0.26 },
      { side: "left" as const, from: 0.285, to: 0.345 },
      { side: "right" as const, from: 0.24, to: 0.34 },
    ],
    themes: {
      dark: {
        rim: ["#3C3D42", "#1F2023", "#2A2B2F", "#1F2023", "#3C3D42"],
        rimHighlight: "#FFFFFF1A",
        bezel: "#09090A",
        button: "#2A2B2F",
        camera: "#050506",
        lens: "#2C3448",
      },
      light: {
        rim: ["#C9CCD1", "#F2F3F5", "#DDDFE3", "#F2F3F5", "#C9CCD1"],
        rimHighlight: "#FFFFFF99",
        bezel: "#0B0B0C",
        button: "#C4C7CC",
        camera: "#050506",
        lens: "#2C3448",
      },
    },
  },
  /** Vector tablet chassis proportions with bezel-mounted camera and top power button. */
  tablet: {
    bezel: 0.05,
    rim: 0.008,
    screenRadius: 0.03,
    buttonProtrusion: 0.006,
    camera: { placement: "bezel" as const, diameter: 0.012 },
    buttons: [
      { side: "top" as const, from: 0.78, to: 0.86 },
      { side: "right" as const, from: 0.1, to: 0.18 },
      { side: "right" as const, from: 0.2, to: 0.28 },
    ],
    themes: {
      dark: {
        rim: ["#3A3B40", "#232427", "#2C2D31", "#232427", "#3A3B40"],
        rimHighlight: "#FFFFFF1A",
        bezel: "#0A0A0B",
        button: "#2C2D31",
        camera: "#16171B",
        lens: "#262A36",
      },
      light: {
        rim: ["#CDD0D5", "#F3F4F6", "#E1E3E6", "#F3F4F6", "#CDD0D5"],
        rimHighlight: "#FFFFFFA6",
        bezel: "#0C0C0D",
        button: "#C8CBD0",
        camera: "#16171B",
        lens: "#262A36",
      },
    },
  },
  /** Vector aluminum laptop lid, hinge, and front-lip deck proportions (fractions of screen width). */
  laptop: {
    bezelSide: 0.018,
    bezelTop: 0.03,
    bezelBottom: 0.034,
    rim: 0.0035,
    lidRadiusTop: 0.022,
    lidRadiusBottom: 0.004,
    screenRadiusTop: 0.008,
    camera: { diameter: 0.0055 },
    hinge: { widthRatio: 0.9, height: 0.004 },
    deck: {
      widthRatio: 1.16,
      height: 0.024,
      bottomRadius: 0.9,
      notchWidth: 0.13,
      notchDepth: 0.38,
    },
    themes: {
      dark: {
        rim: "#2E2F33",
        bezel: "#0C0C0E",
        camera: "#1E2026",
        hinge: "#141518",
        deckTop: "#55565C",
        deckBottom: "#26272B",
        deckHighlight: "#FFFFFF2E",
        notch: "#1F2023",
      },
      light: {
        rim: "#C3C6CB",
        bezel: "#0C0C0E",
        camera: "#1E2026",
        hinge: "#8E9197",
        deckTop: "#EBEDF0",
        deckBottom: "#B3B6BC",
        deckHighlight: "#FFFFFFB3",
        notch: "#A3A6AC",
      },
    },
  },
  /** Design-tool artboard wireframe metrics and accent colors (in card units `cu`). */
  canvas: {
    labelSize: 17,
    labelGap: 9,
    stroke: 2.4,
    handle: 10,
    handleStroke: 1.8,
    tag: { size: 15, padX: 8, padY: 4.5, gap: 10, radius: 4 },
    themes: {
      light: {
        label: "#6E6E73",
        accent: "#0D99FF",
        handleFill: "#FFFFFF",
        tagText: "#FFFFFF",
      },
      dark: {
        label: "#B4B4BB",
        accent: "#0D99FF",
        handleFill: "#FFFFFF",
        tagText: "#FFFFFF",
      },
    },
  },
} as const;
