/**
 * Motion & Keyframe Animation Shared Types
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { AssetResolver, EnginePalette } from "../assets/types";
import type { AnimationSpec, MotionEasing, MotionLoop, Scene } from "../scene/types";

export interface MotionContext {
  assets: AssetResolver;
  palette?: EnginePalette | null;
}

export interface MotionFrame {
  t: number;
  phase: number;
  raw: number;
  u: number;
  intensity: number;
  spec: AnimationSpec;
}

export interface MotionPreset {
  id: string;
  label: string;
  description: string;
  periodic: boolean;
  onceWindow?: [number, number];
  annotationWindow: [number, number];
  drawsAnnotations: boolean;
  defaults: { duration: number; easing: MotionEasing; loop: MotionLoop };
  prepare?(scene: Scene, ctx: MotionContext): Scene;
  apply(scene: Scene, frame: MotionFrame, ctx: MotionContext, original: Scene): Scene;
}
