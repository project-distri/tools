/**
 * @fileoverview OffscreenCanvas Style Thumbnail Worker Protocol
 *
 * Defines the typed `postMessage` request/response union shared between the
 * main-thread thumbnail scheduler (`src/lib/thumbs/service.ts`) and the dedicated
 * background worker (`src/lib/thumbs/thumbs.worker.ts`) in DistriDash Screenshot Beautifier.
 *
 * Data flow:
 * - Main -> Worker (`ThumbRequest`): `init` base URL -> `asset` (transfers downscaled `ImageBitmap`)
 *   -> `render` jobs -> optional `drop-asset` cleanup.
 * - Worker -> Main (`ThumbResponse`): `ready` capability probe -> `done` (transfers rendered
 *   `ImageBitmap`) or `error` fallback trigger.
 */
import type { EnginePalette } from "../../engine/assets/types";
import type { Scene } from "../../engine/scene/types";

/**
 * Messages sent from {@link ThumbService} on the main thread to `thumbs.worker.ts`.
 */
export type ThumbRequest =
  /** Initializes the worker's `baseUrl` so relative built-in, mesh, overlay, and hardware asset URLs resolve accurately. */
  | { type: "init"; baseUrl: string }
  /** Registers or replaces a user-provided image asset in the worker using a transferred `ImageBitmap`. */
  | {
      type: "asset";
      /** Logical asset ID referenced by `Scene.content.assetId` or ghost presets. */
      id: string;
      /** Pre-scaled bitmap transferred zero-copy to the worker; worker assumes ownership. */
      bitmap: ImageBitmap;
      /** Original logical asset width in pixels (preserved for aspect and layout scaling). */
      width: number;
      /** Original logical asset height in pixels (preserved for aspect and layout scaling). */
      height: number;
      /** Optional pre-extracted palette so `"auto"` backgrounds avoid re-sampling inside the worker. */
      palette?: EnginePalette;
    }
  /** Evicts and closes an asset bitmap held inside the worker to reclaim memory. */
  | { type: "drop-asset"; id: string }
  /** Requests deterministic offscreen rendering of a style preview thumbnail at the requested scale. */
  | {
      type: "render";
      /** Monotonic correlation ID matched against `ThumbResponse.job`. */
      job: number;
      /** Complete serializable scene snapshot to render. */
      scene: Scene;
      /** Uniform raster scale factor computed via `thumbScale`. */
      scale: number;
    };

/**
 * Messages posted back from `thumbs.worker.ts` to {@link ThumbService}.
 */
export type ThumbResponse =
  /** Emitted immediately upon worker startup to advertise `OffscreenCanvas` availability. */
  | { type: "ready"; offscreen: boolean }
  /** Successful render completion transferring ownership of the resulting `ImageBitmap` to the main thread. */
  | { type: "done"; job: number; bitmap: ImageBitmap }
  /** Failure report for `job`, causing `ThumbService` to fall back to idle main-thread rendering. */
  | { type: "error"; job: number; message: string };
