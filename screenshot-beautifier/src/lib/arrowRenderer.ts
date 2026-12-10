import type { ArrowAnnotation, RenderLayoutMetrics } from '../types/studio';
import { imageNormalizedToCanvas } from './geometry';

export interface ArrowHeadGeometry {
  tipX: number;
  tipY: number;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  angleRad: number;
}

export function computeArrowHead(
  controlX: number,
  controlY: number,
  endX: number,
  endY: number,
  strokeWidth: number
): ArrowHeadGeometry {
  const angleRad = Math.atan2(endY - controlY, endX - controlX);
  const headLength = Math.max(12, strokeWidth * 3.1);
  const spread = Math.PI / 6.2;

  return {
    tipX: endX,
    tipY: endY,
    leftX: endX - headLength * Math.cos(angleRad - spread),
    leftY: endY - headLength * Math.sin(angleRad - spread),
    rightX: endX - headLength * Math.cos(angleRad + spread),
    rightY: endY - headLength * Math.sin(angleRad + spread),
    angleRad,
  };
}

export function getQuadraticBezierPoint(
  t: number,
  p0: number,
  p1: number,
  p2: number
): number {
  const mt = 1 - t;
  return mt * mt * p0 + 2 * mt * t * p1 + t * t * p2;
}

export function computeStraightMidpoint(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): { controlX: number; controlY: number } {
  return {
    controlX: (startX + endX) / 2,
    controlY: (startY + endY) / 2,
  };
}

export function computeDefaultCurvedControl(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): { controlX: number; controlY: number } {
  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2;
  const dx = endX - startX;
  const dy = endY - startY;
  return {
    controlX: midX - dy * 0.16,
    controlY: midY + dx * 0.16,
  };
}

export function snapEndpointAngle(
  anchorX: number,
  anchorY: number,
  targetX: number,
  targetY: number,
  stepDeg = 15
): { x: number; y: number } {
  const dx = targetX - anchorX;
  const dy = targetY - anchorY;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: targetX, y: targetY };
  const angle = Math.atan2(dy, dx);
  const stepRad = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(angle / stepRad) * stepRad;
  return {
    x: anchorX + Math.cos(snapped) * dist,
    y: anchorY + Math.sin(snapped) * dist,
  };
}

export function drawArrowAnnotations(
  ctx: CanvasRenderingContext2D,
  layout: RenderLayoutMetrics,
  arrows: ArrowAnnotation[]
): void {
  if (arrows.length === 0) return;

  const scaleFactor = Math.max(0.7, Math.min(2.4, layout.imageWidth / 900));

  for (const arrow of arrows) {
    const start = imageNormalizedToCanvas(arrow.startX, arrow.startY, layout);
    const ctrl = imageNormalizedToCanvas(arrow.controlX, arrow.controlY, layout);
    const end = imageNormalizedToCanvas(arrow.endX, arrow.endY, layout);
    const width = Math.max(2, arrow.strokeWidth * scaleFactor);
    const head = computeArrowHead(ctrl.x, ctrl.y, end.x, end.y, width);

    ctx.save();
    ctx.strokeStyle = arrow.color;
    ctx.fillStyle = arrow.color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = width * 1.5;
    ctx.shadowOffsetY = 2;

    if (arrow.dashed) {
      ctx.setLineDash([width * 2.4, width * 1.8]);
    }

    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(head.tipX, head.tipY);
    ctx.lineTo(head.leftX, head.leftY);
    ctx.lineTo(head.rightX, head.rightY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
