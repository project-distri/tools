/**
 * Built-in Vector Frame Specs
 * Adapted directly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import { FRAMES_DATA } from "./framesData";
import type {
  BrowserSpec,
  CanvasFrameSpec,
  DeviceSpec,
  FrameSpec,
  LaptopSpec,
  WindowSpec,
} from "./types";

type Side = "left" | "right" | "top";
const buttons = (list: readonly { side: string; from: number; to: number }[]) =>
  list.map((b) => ({ side: b.side as Side, from: b.from, to: b.to }));

export const MACOS_WINDOW: WindowSpec = {
  kind: "window",
  id: "macos",
  label: "macOS window",
  barHeight: FRAMES_DATA.macos.barHeight,
  hairline: FRAMES_DATA.macos.hairline,
  trafficLights: FRAMES_DATA.macos.trafficLights,
  title: FRAMES_DATA.macos.title,
  themes: FRAMES_DATA.macos.themes,
};

export const BROWSER_WINDOW: BrowserSpec = {
  kind: "browser",
  id: "browser",
  label: "Browser window",
  barHeight: FRAMES_DATA.browser.barHeight,
  hairline: FRAMES_DATA.browser.hairline,
  trafficLights: FRAMES_DATA.browser.trafficLights,
  nav: FRAMES_DATA.browser.nav,
  address: FRAMES_DATA.browser.address,
  themes: FRAMES_DATA.browser.themes,
};

export const PHONE: DeviceSpec = {
  kind: "device",
  id: "phone",
  label: "Phone",
  unit: "short",
  bezel: FRAMES_DATA.phone.bezel,
  rim: FRAMES_DATA.phone.rim,
  screenRadius: FRAMES_DATA.phone.screenRadius,
  buttonProtrusion: FRAMES_DATA.phone.buttonProtrusion,
  padAllSides: false,
  camera: {
    placement: FRAMES_DATA.phone.camera.placement,
    diameter: FRAMES_DATA.phone.camera.diameter,
    offset: FRAMES_DATA.phone.camera.offset,
  },
  buttons: buttons(FRAMES_DATA.phone.buttons),
  smoothing: 0,
  aspect: { min: 1.9, max: 2.4 },
  fullBleed: { min: 1.8, max: 2.5 },
  themes: FRAMES_DATA.phone.themes,
};

export const TABLET: DeviceSpec = {
  kind: "device",
  id: "tablet",
  label: "Tablet",
  unit: "short",
  bezel: FRAMES_DATA.tablet.bezel,
  rim: FRAMES_DATA.tablet.rim,
  screenRadius: FRAMES_DATA.tablet.screenRadius,
  buttonProtrusion: FRAMES_DATA.tablet.buttonProtrusion,
  padAllSides: true,
  camera: {
    placement: FRAMES_DATA.tablet.camera.placement,
    diameter: FRAMES_DATA.tablet.camera.diameter,
  },
  buttons: buttons(FRAMES_DATA.tablet.buttons),
  smoothing: 0,
  aspect: { min: 1.25, max: 1.6 },
  themes: FRAMES_DATA.tablet.themes,
};

export const LAPTOP: LaptopSpec = {
  kind: "laptop",
  id: "laptop",
  label: "Laptop",
  bezelSide: FRAMES_DATA.laptop.bezelSide,
  bezelTop: FRAMES_DATA.laptop.bezelTop,
  bezelBottom: FRAMES_DATA.laptop.bezelBottom,
  rim: FRAMES_DATA.laptop.rim,
  lidRadiusTop: FRAMES_DATA.laptop.lidRadiusTop,
  lidRadiusBottom: FRAMES_DATA.laptop.lidRadiusBottom,
  screenRadiusTop: FRAMES_DATA.laptop.screenRadiusTop,
  camera: FRAMES_DATA.laptop.camera,
  hinge: FRAMES_DATA.laptop.hinge,
  deck: FRAMES_DATA.laptop.deck,
  aspect: { min: 1.45, max: 1.78 },
  themes: FRAMES_DATA.laptop.themes,
};

export const CANVAS_FRAME: CanvasFrameSpec = {
  kind: "canvas",
  id: "canvas",
  label: "Design canvas",
  labelSize: FRAMES_DATA.canvas.labelSize,
  labelGap: FRAMES_DATA.canvas.labelGap,
  stroke: FRAMES_DATA.canvas.stroke,
  handle: FRAMES_DATA.canvas.handle,
  handleStroke: FRAMES_DATA.canvas.handleStroke,
  tag: FRAMES_DATA.canvas.tag,
  themes: FRAMES_DATA.canvas.themes,
};

export const BUILTIN_FRAMES: readonly FrameSpec[] = [
  MACOS_WINDOW,
  BROWSER_WINDOW,
  PHONE,
  TABLET,
  LAPTOP,
  CANVAS_FRAME,
];
