/**
 * OffscreenCanvas Style Thumbnail Worker Protocol
 * Adapted from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { EnginePalette } from "../../engine/assets/types";
import type { Scene } from "../../engine/scene/types";

export type ThumbRequest =
  | { type: "init"; baseUrl: string }
  | {
      type: "asset";
      id: string;
      bitmap: ImageBitmap;
      width: number;
      height: number;
      palette?: EnginePalette;
    }
  | { type: "drop-asset"; id: string }
  | { type: "render"; job: number; scene: Scene; scale: number };

export type ThumbResponse =
  | { type: "ready"; offscreen: boolean }
  | { type: "done"; job: number; bitmap: ImageBitmap }
  | { type: "error"; job: number; message: string };
