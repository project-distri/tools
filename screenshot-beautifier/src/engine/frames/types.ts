/**
 * Vector Frame System Interfaces & Layout Contracts
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines the strongly typed geometry, theming, and rendering contracts shared across
 * every built-in vector frame family (`window`, `browser`, `device`, `laptop`, `canvas`).
 *
 * Architectural pipeline position:
 * Sits between scene configuration (`FrameRef` in `src/engine/scene/types.ts`) and
 * the layout/render pipeline (`computeCardGeometry` in `layout.ts`, `drawCard` in
 * `render/card.ts`). Concrete implementations live in `kinds.ts`, constants in
 * `framesData.ts` / `specs.ts`, and lookups in `registry.ts`.
 *
 * Coordinate systems & invariants:
 * - All geometry produced by {@link FrameKind.layout} is expressed in card units (`cu`),
 *   where the reference screenshot dimension is `1000 cu` and the frame's top-left
 *   bounding corner sits at `(0, 0)`.
 * - `outline` defines the silhouette used for drop shadows and outer border rings
 *   (intentionally excluding side hardware buttons, canvas labels, and size tags).
 * - `drawBack` executes behind the clipped screenshot content; optional `drawFront`
 *   executes after content and inset borders (for top hairlines, screen cameras,
 *   and design-canvas selection handles).
 *
 * Primary exports:
 * {@link ResolvedFrameTheme}, {@link ResolvedFrameRef}, {@link Shape},
 * {@link FrameGeometry}, {@link FrameLayoutInput}, {@link FrameDrawInput},
 * {@link WindowSpec}, {@link BrowserSpec}, {@link DeviceSpec}, {@link LaptopSpec},
 * {@link CanvasFrameSpec}, {@link FrameSpec}, {@link FrameKind}.
 */
import type { Radii, Rect, Size } from "../math/geometry";
import type { Ctx2D } from "../render/env";
import type { FrameRef } from "../scene/types";

/** Concrete frame chrome theme after `"auto"` tone analysis has been resolved. */
export type ResolvedFrameTheme = "light" | "dark";

/** Scene {@link FrameRef} whose `theme` field is guaranteed to be resolved to `"light"` or `"dark"`. */
export type ResolvedFrameRef = Omit<FrameRef, "theme"> & { theme: ResolvedFrameTheme };

/** A rounded-rectangle silhouette with per-corner radii and squircle smoothing in card units (`cu`). */
export interface Shape {
  /** Bounding rectangle in card units (`cu`). */
  rect: Rect;
  /** Corner radii `[topLeft, topRight, bottomRight, bottomLeft]` in `cu`. */
  radii: Radii;
  /** Squircle corner smoothing factor in `[0, 1]` (`0` = circular arc, `0.6` = Figma-like squircle). */
  smoothing: number;
}

/**
 * Computed layout metrics returned by {@link FrameKind.layout} in local frame card units (`cu`).
 */
export interface FrameGeometry {
  /** Total bounding box of the frame (including buttons, laptop deck, or canvas tags). */
  size: Size;
  /** Destination rectangle where the screen/content plate sits inside the frame. */
  screen: Rect;
  /** Clip radii for the screen area `[tl, tr, br, bl]` in `cu`. */
  screenRadii: Radii;
  /** Squircle smoothing factor applied to the screen clip path. */
  screenSmoothing: number;
  /** Silhouette shapes used for projected drop shadows and outer border rings (buttons excluded). */
  outline: Shape[];
  /**
   * Inner content rectangle when the screenshot does not fill the entire `screen`
   * (e.g., aspect-ratio letterboxing or camera-safe clearance). When absent, content fills `screen`.
   */
  content?: Rect;
  /** Optional corner radii applied to `content` when letterboxed inside `screen`. */
  contentRadii?: Radii;
  /** Backdrop color behind letterboxed content: OLED `"black"` or the screenshot's sampled `"edge"` color. */
  screenFill?: "black" | "edge";
  /** Resolved hardware orientation (landscape rotates side buttons and shifts the camera to a short edge). */
  orientation?: "portrait" | "landscape";
}

/**
 * Geometric inputs supplied to {@link FrameKind.layout} when sizing a frame around a screenshot.
 */
export interface FrameLayoutInput {
  /** Combined size of the content plus optional inset mat, in card units (`cu`). */
  plate: Size;
  /** Size of the screenshot content alone, in card units (`cu`). */
  content: Size;
  /** User-configured card corner radius in `cu`; respected by window-like and canvas frames. */
  radius: number;
  /** User-configured squircle corner smoothing factor in `[0, 1]`. */
  smoothing: number;
  /** Optional explicit orientation override for phone/tablet frames; omitted derives from content aspect. */
  orientation?: "portrait" | "landscape";
}

/**
 * Runtime rendering inputs passed to {@link FrameKind.drawBack} and {@link FrameKind.drawFront}.
 */
export interface FrameDrawInput {
  /** Resolved frame reference including concrete `"light"` or `"dark"` theme and title/URL metadata. */
  ref: ResolvedFrameRef;
  /** Precomputed {@link FrameGeometry} produced by {@link FrameKind.layout}. */
  geometry: FrameGeometry;
  /** Unpadded screenshot content size in `cu` (used to derive chrome scaling unit `ch`). */
  content: Size;
  /** Size of one exported/rendered pixel at 1x scale in `cu`, used as a hairline minimum clamp. */
  onePx: number;
  /** Resolved CSS font-family stack for window titles, browser URLs, and canvas tags. */
  fontFamily: string;
  /** Natural pixel dimensions of the underlying content, displayed by the `canvas` frame's size badge. */
  pixels?: Size;
}

/** Fill and stroke colors for a single macOS-style window control button. */
export interface LightColor {
  /** Interior fill color hex/CSS value. */
  fill: string;
  /** 0.5ch inner border stroke color hex/CSS value. */
  stroke: string;
}

/**
 * Geometry and color specification for the three top-left traffic-light window controls
 * (dimensions are expressed in chrome units `ch`).
 */
export interface TrafficLightsSpec {
  /** Circle diameter in `ch`. */
  diameter: number;
  /** Center-to-center horizontal distance between adjacent buttons in `ch`. */
  spacing: number;
  /** Horizontal center offset of the leftmost button from the frame left edge in `ch`. */
  firstCenterX: number;
  /** Stroke width of each button ring in `ch`. */
  stroke: number;
  /** Full-color `[close, minimize, zoom]` button palette. */
  colors: readonly LightColor[];
  /** Monochrome neutral `[close, minimize, zoom]` button palette. */
  mono: readonly LightColor[];
}

/** Color tokens for a macOS window title bar in a single theme (`light` or `dark`). */
export interface WindowTheme {
  /** Top stop of the vertical title-bar linear gradient. */
  barTop: string;
  /** Bottom stop of the vertical title-bar linear gradient. */
  barBottom: string;
  /** 1px/hairline separator color along the bottom of the title bar. */
  separator: string;
  /** Outer 1px/hairline frame border stroke drawn in `drawFront`. */
  border: string;
  /** Centered window title text color. */
  title: string;
  /** Optional subtle specular highlight along the top inner edge (used on dark chrome). */
  topHighlight: string | null;
}

/** Specification for a desktop application window frame (`kind: "window"`). */
export interface WindowSpec {
  /** Discriminator matching `windowKind.kind`. */
  kind: "window";
  /** Unique registry identifier (e.g., `"macos"`). */
  id: string;
  /** Human-readable label shown in the frame picker UI. */
  label: string;
  /** Title bar height in chrome units (`ch`). */
  barHeight: number;
  /** Base hairline thickness in `ch` (clamped against `onePx`). */
  hairline: number;
  /** Traffic-light control dimensions and color palettes. */
  trafficLights: TrafficLightsSpec;
  /** Window title typography and max horizontal span ratio (`0..1`). */
  title: { size: number; weight: number; maxWidthFraction: number };
  /** Light and dark theme token sets. */
  themes: Record<ResolvedFrameTheme, WindowTheme>;
}

/** Color tokens for a desktop browser toolbar frame in a single theme (`light` or `dark`). */
export interface BrowserTheme {
  /** Top stop of the toolbar gradient. */
  barTop: string;
  /** Bottom stop of the toolbar gradient. */
  barBottom: string;
  /** Bottom hairline divider separating the toolbar from page content. */
  separator: string;
  /** Outer frame hairline border color drawn in `drawFront`. */
  border: string;
  /** Address bar pill interior fill color. */
  field: string;
  /** Address bar pill outline stroke color. */
  fieldBorder: string;
  /** URL text color (and placeholder bar base color when URL is empty). */
  url: string;
  /** Padlock security icon color inside the address pill. */
  lock: string;
  /** Back/forward chevron and reload icon stroke color. */
  nav: string;
  /** Optional top-edge specular highlight color. */
  topHighlight: string | null;
}

/** Specification for a desktop web browser frame (`kind: "browser"`). */
export interface BrowserSpec {
  /** Discriminator matching `browserKind.kind`. */
  kind: "browser";
  /** Unique registry identifier (e.g., `"browser"`). */
  id: string;
  /** Human-readable label shown in the frame picker UI. */
  label: string;
  /** Toolbar height in chrome units (`ch`). */
  barHeight: number;
  /** Base hairline stroke width in `ch`. */
  hairline: number;
  /** Traffic-light control dimensions and color palettes. */
  trafficLights: TrafficLightsSpec;
  /** Back/forward chevron positions, icon size, and stroke weight in `ch`. */
  nav: { backX: number; forwardX: number; size: number; stroke: number };
  /** Centered address bar sizing and inner padlock/URL layout parameters. */
  address: {
    widthFraction: number;
    maxWidth: number;
    height: number;
    radius: number;
    textSize: number;
    lockSize: number;
    lockGap: number;
  };
  /** Light and dark theme token sets. */
  themes: Record<ResolvedFrameTheme, BrowserTheme>;
}

/** Color tokens for a vector mobile/tablet hardware device frame. */
export interface DeviceTheme {
  /** Multi-stop metallic gradient colors swept across the outer chassis rim. */
  rim: readonly string[];
  /** Specular edge highlight stroked inside the rim perimeter. */
  rimHighlight: string;
  /** Dark bezel surface behind the active display. */
  bezel: string;
  /** Hardware side/top button fill color. */
  button: string;
  /** Camera housing cutout fill color. */
  camera: string;
  /** Inner optical glass tint for the camera lens. */
  lens: string;
}

/** Proportional placement of a physical hardware button along a portrait-oriented device edge. */
export interface DeviceButton {
  /** Edge of the portrait chassis where the button sits (`"left"`, `"right"`, or `"top"`). */
  side: "left" | "right" | "top";
  /** Normalized start offset `[0..1]` along that edge. */
  from: number;
  /** Normalized end offset `[0..1]` along that edge. */
  to: number;
}

/** Specification for a vector mobile phone or tablet frame (`kind: "device"`). */
export interface DeviceSpec {
  /** Discriminator matching `deviceKind.kind`. */
  kind: "device";
  /** Unique registry identifier (`"phone"` or `"tablet"`). */
  id: string;
  /** Human-readable label shown in the frame picker UI. */
  label: string;
  /** Reference unit axis (`"width"` uses portrait width; `"short"` always uses `min(screenW, screenH)`). */
  unit: "width" | "short";
  /** Bezel thickness as a fraction of the reference unit. */
  bezel: number;
  /** Metallic outer rim thickness as a fraction of the reference unit. */
  rim: number;
  /** Screen corner radius as a fraction of the reference unit. */
  screenRadius: number;
  /** Side button protrusion beyond the chassis body as a fraction of the reference unit. */
  buttonProtrusion: number;
  /** Whether button protrusion padding is reserved symmetrically on all four edges. */
  padAllSides: boolean;
  /** Camera lens placement (`"screen"` punch-hole/island vs `"bezel"`) and relative diameter/offset. */
  camera: { placement: "screen" | "bezel"; diameter: number; offset?: number };
  /** Portrait-space hardware button intervals. */
  buttons: DeviceButton[];
  /** Squircle smoothing applied to the chassis and display corners. */
  smoothing: number;
  /** Supported `long / short` screen aspect ratio bounds for letterboxing. */
  aspect: { min: number; max: number };
  /** Optional wider aspect window where matching-orientation screenshots render full-bleed without bars. */
  fullBleed?: { min: number; max: number };
  /** Light and dark metallic finish theme sets. */
  themes: Record<ResolvedFrameTheme, DeviceTheme>;
}

/** Color tokens for a vector laptop frame (`kind: "laptop"`). */
export interface LaptopTheme {
  /** Outer aluminum lid rim color. */
  rim: string;
  /** Inner display bezel fill color. */
  bezel: string;
  /** Webcam dot color centered in the top bezel. */
  camera: string;
  /** Dark hinge recess bar along the bottom of the lid. */
  hinge: string;
  /** Top stop of the lower keyboard-deck front-lip gradient. */
  deckTop: string;
  /** Bottom stop of the lower keyboard-deck front-lip gradient. */
  deckBottom: string;
  /** Crisp top-edge highlight on the lower deck lip. */
  deckHighlight: string;
  /** Recessed thumb-opening notch color centered on the deck lip. */
  notch: string;
}

/** Specification for a two-piece vector laptop mockup frame (`kind: "laptop"`). */
export interface LaptopSpec {
  /** Discriminator matching `laptopKind.kind`. */
  kind: "laptop";
  /** Unique registry identifier (`"laptop"`). */
  id: string;
  /** Human-readable label shown in the frame picker UI. */
  label: string;
  /** Left/right lid bezel width as a fraction of screen width `W`. */
  bezelSide: number;
  /** Top lid bezel height (housing the webcam) as a fraction of `W`. */
  bezelTop: number;
  /** Bottom lid bezel height (housing the hinge) as a fraction of `W`. */
  bezelBottom: number;
  /** Outer lid aluminum rim thickness as a fraction of `W`. */
  rim: number;
  /** Upper lid corner radius as a fraction of `W`. */
  lidRadiusTop: number;
  /** Lower lid corner radius (meeting the deck) as a fraction of `W`. */
  lidRadiusBottom: number;
  /** Upper display glass corner radius as a fraction of `W`. */
  screenRadiusTop: number;
  /** Top-bezel webcam diameter as a fraction of `W`. */
  camera: { diameter: number };
  /** Hinge bar width ratio (relative to lid width) and height (fraction of `W`). */
  hinge: { widthRatio: number; height: number };
  /** Lower base deck proportions relative to the lid and `W`. */
  deck: {
    widthRatio: number;
    height: number;
    bottomRadius: number;
    notchWidth: number;
    notchDepth: number;
  };
  /** Supported `width / height` screen aspect bounds before horizontal/vertical edge-fill letterboxing. */
  aspect: { min: number; max: number };
  /** Light and dark anodized chassis theme sets. */
  themes: Record<ResolvedFrameTheme, LaptopTheme>;
}

/** Color tokens for the design-tool artboard wireframe frame (`kind: "canvas"`). */
export interface CanvasFrameTheme {
  /** Top-left artboard name text color. */
  label: string;
  /** Selection outline, handle stroke, and dimension badge background color. */
  accent: string;
  /** Interior fill color of the four corner resize handles. */
  handleFill: string;
  /** Text color inside the bottom `W × H` dimension pill. */
  tagText: string;
}

/** Specification for a Figma-style design canvas selection wireframe (`kind: "canvas"`). */
export interface CanvasFrameSpec {
  /** Discriminator matching `canvasKind.kind`. */
  kind: "canvas";
  /** Unique registry identifier (`"canvas"`). */
  id: string;
  /** Human-readable label shown in the frame picker UI. */
  label: string;
  /** Font size of the top-left artboard name label in `cu`. */
  labelSize: number;
  /** Vertical gap between the label baseline and the top edge of the screen in `cu`. */
  labelGap: number;
  /** Selection outline stroke width in `cu`. */
  stroke: number;
  /** Side length of each square corner resize handle in `cu`. */
  handle: number;
  /** Stroke width of each corner handle square in `cu`. */
  handleStroke: number;
  /** Typography, padding, gap, and corner radius of the bottom dimension badge. */
  tag: { size: number; padX: number; padY: number; gap: number; radius: number };
  /** Light and dark canvas-chrome theme sets. */
  themes: Record<ResolvedFrameTheme, CanvasFrameTheme>;
}

/** Union of all built-in and extensible vector frame specifications. */
export type FrameSpec = WindowSpec | BrowserSpec | DeviceSpec | LaptopSpec | CanvasFrameSpec;

/**
 * Behavioral implementation for a family of {@link FrameSpec} presets.
 */
export interface FrameKind<S extends FrameSpec = FrameSpec> {
  /** Frame family discriminant matching {@link FrameSpec.kind}. */
  kind: S["kind"];
  /** Whether user-configured inner mat (`card.inset`) is permitted around the screenshot. */
  supportsInset: boolean;
  /** Whether `card.radius` controls the frame's outer corner radii (`true` for window/browser/canvas). */
  usesCardRadius: boolean;
  /**
   * Compute frame dimensions, screen/content placement, and silhouette outlines in `cu`.
   *
   * @param spec Concrete frame specification from the registry.
   * @param input Plate/content sizes, corner radius, smoothing, and optional orientation.
   * @returns Pure {@link FrameGeometry} describing the laid-out frame.
   */
  layout(spec: S, input: FrameLayoutInput): FrameGeometry;
  /**
   * Paint frame elements that sit behind the clipped screenshot (bar gradients, device body, lid/deck, canvas label).
   *
   * @param ctx Canvas 2D context already translated to the frame's local `(0, 0)` origin in `cu`.
   * @param spec Concrete frame specification.
   * @param input Resolved frame reference, geometry, scale hairlines, and font stack.
   */
  drawBack(ctx: Ctx2D, spec: S, input: FrameDrawInput): void;
  /**
   * Optional foreground pass painted above the screenshot and inset mat
   * (outer hairline border, punch-hole camera lens, or canvas selection handles/size pill).
   *
   * @param ctx Canvas 2D context in local frame `cu` space.
   * @param spec Concrete frame specification.
   * @param input Resolved frame reference, geometry, scale hairlines, font stack, and natural pixel dimensions.
   */
  drawFront?(ctx: Ctx2D, spec: S, input: FrameDrawInput): void;
}
