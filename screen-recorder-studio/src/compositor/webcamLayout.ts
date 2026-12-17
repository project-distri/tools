/**
 * @module compositor/webcamLayout
 *
 * Shared webcam tile geometry calculator used identically by the 2D overlay renderer,
 * stage drag-to-reposition overlay, and Inspector 3x3 anchor grid so live preview,
 * direct canvas dragging, and offline exports stay pixel-aligned.
 */
import type { CanvasAppearance } from "../schema/project";

/** Named corner/edge anchor preset mapped to normalized `[posX, posY]` coordinates. */
export interface WebcamAnchorPreset {
  id: string;
  label: string;
  x: number;
  y: number;
}

export const WEBCAM_ANCHOR_GRID: readonly WebcamAnchorPreset[] = [
  { id: "top-left", label: "Top left", x: 0, y: 0 },
  { id: "top-center", label: "Top center", x: 0.5, y: 0 },
  { id: "top-right", label: "Top right", x: 1, y: 0 },
  { id: "center-left", label: "Center left", x: 0, y: 0.5 },
  { id: "center", label: "Center", x: 0.5, y: 0.5 },
  { id: "center-right", label: "Center right", x: 1, y: 0.5 },
  { id: "bottom-left", label: "Bottom left", x: 0, y: 1 },
  { id: "bottom-center", label: "Bottom center", x: 0.5, y: 1 },
  { id: "bottom-right", label: "Bottom right", x: 1, y: 1 },
];

/** Resolved pixel placement, size, corner radius, and mirroring flag for the PiP webcam bubble. */
export interface WebcamTileRect {
  x: number;
  y: number;
  size: number;
  radius: number;
  mirrored: boolean;
}

/**
 * Computes pixel coordinates, optional zoom-responsive shrink, margin clamping, and
 * corner radius for the webcam picture-in-picture overlay on a `width x height` frame.
 */
export function computeWebcamTileRect(options: {
  width: number;
  height: number;
  appearance: CanvasAppearance;
  zoomActivity: number;
}): WebcamTileRect {
  const { width, height, appearance, zoomActivity } = options;
  const react = appearance.webcamReactToZoom ?? true;
  const shrinkFactor = react ? 1 - 0.32 * Math.max(0, Math.min(1, zoomActivity)) : 1;
  const size = Math.round(Math.min(width, height) * appearance.webcamSize * shrinkFactor);
  // Scale the configured baseline margin proportionally against 720p stage height.
  const margin = Math.round((appearance.webcamMarginPx ?? 24) * (height / 720));
  const availX = Math.max(0, width - size - margin * 2);
  const availY = Math.max(0, height - size - margin * 2);
  const posX = Math.max(0, Math.min(1, appearance.webcamPosX ?? 1));
  const posY = Math.max(0, Math.min(1, appearance.webcamPosY ?? 1));

  const x = margin + posX * availX;
  const y = margin + posY * availY;
  const roundness = Math.max(0, Math.min(1, appearance.webcamRoundness ?? 0.28));
  const radius =
    appearance.webcamShape === "circle"
      ? size * 0.5
      : appearance.webcamShape === "squircle"
        ? Math.round(size * Math.max(0.08, Math.min(0.42, roundness)))
        : Math.round(size * Math.min(0.24, roundness * 0.45));

  return {
    x,
    y,
    size,
    radius,
    mirrored: appearance.webcamMirror ?? true,
  };
}
