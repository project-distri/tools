/**
 * Frame System Interfaces & Layout Contracts
 * Adapted directly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { Radii, Rect, Size } from "../math/geometry";
import type { Ctx2D } from "../render/env";
import type { FrameRef } from "../scene/types";

/** Frame reference whose Chrome theme has been resolved ("auto" -> "light" | "dark"). */
export type ResolvedFrameTheme = "light" | "dark";
export type ResolvedFrameRef = Omit<FrameRef, "theme"> & { theme: ResolvedFrameTheme };

/** A rounded-rect silhouette in card units. */
export interface Shape {
  rect: Rect;
  radii: Radii;
  smoothing: number;
}

export interface FrameGeometry {
  /** Bounding box of the whole frame (including buttons, laptop deck, etc.). */
  size: Size;
  /** Where the screen/content plate sits. */
  screen: Rect;
  /** Clip radii for the screen area. */
  screenRadii: Radii;
  screenSmoothing: number;
  /** Silhouette used for shadows and the border ring (buttons excluded). */
  outline: Shape[];
  /**
   * Where the content sits when it does not fill the screen (device safe
   * areas, letterboxing). Absent = the content fills the screen.
   */
  content?: Rect;
  contentRadii?: Radii;
  /** What shows around letterboxed content: the display's black, or the screenshot's own edge colour. */
  screenFill?: "black" | "edge";
  /** Device orientation (landscape rotates buttons and moves the camera to a short edge). */
  orientation?: "portrait" | "landscape";
}

export interface FrameLayoutInput {
  /** Size of the plate (content + inset) in card units. */
  plate: Size;
  /** Size of the content alone, in card units. */
  content: Size;
  /** The user's corner radius (cu); window-like frames use it for their corners. */
  radius: number;
  smoothing: number;
  /** Phones and tablets: a chosen orientation; absent follows the content. */
  orientation?: "portrait" | "landscape";
}

export interface FrameDrawInput {
  ref: ResolvedFrameRef;
  geometry: FrameGeometry;
  /** Size of the content alone, in card units. */
  content: Size;
  /** Length of one output pixel at 1x, in card units (for hairlines). */
  onePx: number;
  fontFamily: string;
  /** Natural pixel size of the content (the canvas frame's size tag shows it). */
  pixels?: Size;
}

export interface LightColor {
  fill: string;
  stroke: string;
}

export interface TrafficLightsSpec {
  diameter: number;
  spacing: number;
  firstCenterX: number;
  stroke: number;
  colors: readonly LightColor[];
  mono: readonly LightColor[];
}

export interface WindowTheme {
  barTop: string;
  barBottom: string;
  separator: string;
  border: string;
  title: string;
  topHighlight: string | null;
}

export interface WindowSpec {
  kind: "window";
  id: string;
  label: string;
  barHeight: number;
  hairline: number;
  trafficLights: TrafficLightsSpec;
  title: { size: number; weight: number; maxWidthFraction: number };
  themes: Record<ResolvedFrameTheme, WindowTheme>;
}

export interface BrowserTheme {
  barTop: string;
  barBottom: string;
  separator: string;
  border: string;
  field: string;
  fieldBorder: string;
  url: string;
  lock: string;
  nav: string;
  topHighlight: string | null;
}

export interface BrowserSpec {
  kind: "browser";
  id: string;
  label: string;
  barHeight: number;
  hairline: number;
  trafficLights: TrafficLightsSpec;
  nav: { backX: number; forwardX: number; size: number; stroke: number };
  address: {
    widthFraction: number;
    maxWidth: number;
    height: number;
    radius: number;
    textSize: number;
    lockSize: number;
    lockGap: number;
  };
  themes: Record<ResolvedFrameTheme, BrowserTheme>;
}

export interface DeviceTheme {
  rim: readonly string[];
  rimHighlight: string;
  bezel: string;
  button: string;
  camera: string;
  lens: string;
}

export interface DeviceButton {
  side: "left" | "right" | "top";
  from: number;
  to: number;
}

export interface DeviceSpec {
  kind: "device";
  id: string;
  label: string;
  unit: "width" | "short";
  bezel: number;
  rim: number;
  screenRadius: number;
  buttonProtrusion: number;
  padAllSides: boolean;
  camera: { placement: "screen" | "bezel"; diameter: number; offset?: number };
  buttons: DeviceButton[];
  smoothing: number;
  aspect: { min: number; max: number };
  fullBleed?: { min: number; max: number };
  themes: Record<ResolvedFrameTheme, DeviceTheme>;
}

export interface LaptopTheme {
  rim: string;
  bezel: string;
  camera: string;
  hinge: string;
  deckTop: string;
  deckBottom: string;
  deckHighlight: string;
  notch: string;
}

export interface LaptopSpec {
  kind: "laptop";
  id: string;
  label: string;
  bezelSide: number;
  bezelTop: number;
  bezelBottom: number;
  rim: number;
  lidRadiusTop: number;
  lidRadiusBottom: number;
  screenRadiusTop: number;
  camera: { diameter: number };
  hinge: { widthRatio: number; height: number };
  deck: {
    widthRatio: number;
    height: number;
    bottomRadius: number;
    notchWidth: number;
    notchDepth: number;
  };
  aspect: { min: number; max: number };
  themes: Record<ResolvedFrameTheme, LaptopTheme>;
}

export interface CanvasFrameTheme {
  label: string;
  accent: string;
  handleFill: string;
  tagText: string;
}

export interface CanvasFrameSpec {
  kind: "canvas";
  id: string;
  label: string;
  labelSize: number;
  labelGap: number;
  stroke: number;
  handle: number;
  handleStroke: number;
  tag: { size: number; padX: number; padY: number; gap: number; radius: number };
  themes: Record<ResolvedFrameTheme, CanvasFrameTheme>;
}

export type FrameSpec = WindowSpec | BrowserSpec | DeviceSpec | LaptopSpec | CanvasFrameSpec;

export interface FrameKind<S extends FrameSpec = FrameSpec> {
  kind: S["kind"];
  supportsInset: boolean;
  usesCardRadius: boolean;
  layout(spec: S, input: FrameLayoutInput): FrameGeometry;
  drawBack(ctx: Ctx2D, spec: S, input: FrameDrawInput): void;
  drawFront?(ctx: Ctx2D, spec: S, input: FrameDrawInput): void;
}
