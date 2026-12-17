/**
 * @module schema/project
 *
 * Unified Zod v4 project document schema for DistriDash Screen Studio.
 * Combines non-destructive contiguous ClipRegions, clip-anchored or timed modifier tracks
 * (zooms, privacy masks, audio/voiceover, captions), timestamped Markdown notes, cursor
 * telemetry, and canvas/export configuration.
 */
import { z } from "zod";
import { closeClipGaps, sortClipRegions } from "./spanMath";

export const STUDIO_PROJECT_VERSION = 1;

export const AspectRatioSchema = z.enum(["16:9", "9:16", "1:1", "4:5", "21:9"]);
/** Supported output stage aspect ratio presets. */
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const Point2DSchema = z.object({
  x: z.number().min(-0.5).max(1.5),
  y: z.number().min(-0.5).max(1.5),
});
/** Normalized 2D stage or source point `(x, y)` allowing slight off-canvas overshoot. */
export type Point2D = z.infer<typeof Point2DSchema>;

export const MediaStorageBackendSchema = z.enum([
  "opfs",
  "idb-spool",
  "external-file",
  "memory",
]);
/** Persistence backend holding raw bytes for a `StudioMediaAsset`. */
export type MediaStorageBackend = z.infer<typeof MediaStorageBackendSchema>;

export const StudioMediaAssetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["screen", "webcam", "audio", "mixed"]),
  mimeType: z.string().default("video/webm"),
  storageBackend: MediaStorageBackendSchema,
  storageKey: z.string().min(1),
  sizeBytes: z.number().nonnegative().default(0),
  durationMs: z.number().nonnegative().default(0),
  width: z.number().int().nonnegative().default(0),
  height: z.number().int().nonnegative().default(0),
  fps: z.number().nonnegative().default(30),
  createdAt: z.number().int().nonnegative(),
});
/** Recorded or imported media track reference tracked by a `StudioProject`. */
export type StudioMediaAsset = z.infer<typeof StudioMediaAssetSchema>;

export const ClipRegionSchema = z
  .object({
    id: z.string().min(1),
    assetId: z.string().min(1),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    sourceStartMs: z.number().nonnegative().optional(),
    sourceEndMs: z.number().nonnegative().optional(),
    sourceMinMs: z.number().nonnegative().optional(),
    sourceMaxMs: z.number().nonnegative().optional(),
    speed: z.number().min(0.25).max(4).default(1),
    muted: z.boolean().default(false),
    gain: z.number().min(0).max(2).default(1),
    showSourceAudio: z.boolean().default(true),
  })
  .refine((c) => c.endMs >= c.startMs, {
    message: "Clip endMs must be >= startMs",
    path: ["endMs"],
  });
/** Non-destructive contiguous timeline clip segment referencing a media asset. */
export type ClipRegion = z.infer<typeof ClipRegionSchema>;

export const ZoomRegionSchema = z
  .object({
    id: z.string().min(1),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    depth: z.number().min(1).max(6).default(1.8),
    focus: z.object({
      cx: z.number().min(0).max(1).default(0.5),
      cy: z.number().min(0).max(1).default(0.5),
    }),
    mode: z.enum(["auto", "manual"]).default("manual"),
    focusSpace: z.enum(["source", "viewport"]).default("source"),
  })
  .refine((zItem) => zItem.endMs >= zItem.startMs, {
    message: "Zoom endMs must be >= startMs",
    path: ["endMs"],
  });
/** Timed camera zoom block specifying magnification depth and normalized focus center. */
export type ZoomRegion = z.infer<typeof ZoomRegionSchema>;

export const MaskRegionSchema = z
  .object({
    id: z.string().min(1),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    mode: z.enum(["pixelate", "blur", "solid", "highlight"]).default("blur"),
    shape: z.enum(["rect", "rounded", "oval"]).default("rect"),
    intensity: z.number().min(0).max(1).default(0.7),
    color: z.string().default("#09090b"),
    /** Ordered TL, TR, BR, BL normalized coordinates supporting interactive 4-corner homography. */
    quad: z
      .tuple([Point2DSchema, Point2DSchema, Point2DSchema, Point2DSchema])
      .default([
        { x: 0.35, y: 0.35 },
        { x: 0.65, y: 0.35 },
        { x: 0.65, y: 0.65 },
        { x: 0.35, y: 0.65 },
      ]),
  })
  .refine((m) => m.endMs >= m.startMs, {
    message: "Mask endMs must be >= startMs",
    path: ["endMs"],
  });
/** Timed privacy redaction or spotlight mask anchored to a 4-corner normalized quad. */
export type MaskRegion = z.infer<typeof MaskRegionSchema>;

export const AudioRegionSchema = z
  .object({
    id: z.string().min(1),
    assetId: z.string().min(1).optional(),
    label: z.string().default("Audio Track"),
    kind: z.enum(["mic", "system", "music", "pocket-tts", "sfx"]).default("music"),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    sourceStartMs: z.number().nonnegative().default(0),
    gain: z.number().min(0).max(2).default(1),
    fadeInMs: z.number().nonnegative().default(120),
    fadeOutMs: z.number().nonnegative().default(240),
    duckUnderSpeech: z.boolean().default(true),
  })
  .refine((a) => a.endMs >= a.startMs, {
    message: "Audio endMs must be >= startMs",
    path: ["endMs"],
  });
/** Auxiliary audio clip region (mic, system, music, voiceover, or SFX) with fades and ducking. */
export type AudioRegion = z.infer<typeof AudioRegionSchema>;

export const CaptionWordSchema = z.object({
  id: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  text: z.string(),
  originalText: z.string().optional(),
  source: z.enum(["asr", "user", "synth"]).default("asr"),
});
/** Single timestamped word token inside a `CaptionCue` supporting non-destructive word cuts. */
export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const CaptionCueSchema = z
  .object({
    id: z.string().min(1),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    text: z.string(),
    words: z.array(CaptionWordSchema).default([]),
    trackIndex: z.number().int().nonnegative().default(0),
  })
  .refine((c) => c.endMs >= c.startMs, {
    message: "Caption endMs must be >= startMs",
    path: ["endMs"],
  });
/** Synchronized caption phrase spanning `[startMs, endMs]` with optional word tokens. */
export type CaptionCue = z.infer<typeof CaptionCueSchema>;

export const CursorSampleSchema = z.object({
  tMs: z.number().nonnegative(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  type: z.enum(["move", "down", "up", "scroll"]).default("move"),
  button: z.enum(["left", "right", "middle"]).optional(),
  shape: z.enum(["default", "pointer", "text", "grab", "crosshair"]).default("default"),
});
/** Recorded pointer sample (position, event kind, mouse button, and cursor shape). */
export type CursorSample = z.infer<typeof CursorSampleSchema>;

export const StudioNoteSchema = z.object({
  id: z.string().min(1),
  timestampMs: z.number().nonnegative(),
  markdown: z.string(),
  updatedAt: z.number().int().nonnegative(),
});
/** Timestamped Markdown annotation anchored to a timeline position. */
export type StudioNote = z.infer<typeof StudioNoteSchema>;

export const CanvasAppearanceSchema = z.object({
  aspectRatio: AspectRatioSchema.default("16:9"),
  backgroundType: z.enum(["gradient", "solid", "image", "transparent"]).default("gradient"),
  backgroundValue: z
    .string()
    .default("linear-gradient(135deg, #312e81 0%, #4f46e5 48%, #7c3aed 100%)"),
  backgroundBlur: z.number().min(0).max(1).default(0),
  padding: z.number().min(0).max(0.25).default(0.08),
  cropRect: z
    .object({
      x: z.number().min(0).max(0.92).default(0),
      y: z.number().min(0).max(0.92).default(0),
      w: z.number().min(0.08).max(1).default(1),
      h: z.number().min(0.08).max(1).default(1),
    })
    .default({ x: 0, y: 0, w: 1, h: 1 }),
  cornerRadius: z.number().min(0).max(48).default(18),
  squirclePower: z.number().min(2).max(6).default(4),
  shadowIntensity: z.number().min(0).max(1).default(0.65),
  motionBlurAmount: z.number().min(0).max(1).default(0.45),
  liquidGlassRim: z.boolean().default(false),
  tilt3dDeg: z
    .object({
      x: z.number().min(-25).max(25).default(0),
      y: z.number().min(-25).max(25).default(0),
    })
    .default({ x: 0, y: 0 }),
  deviceFrame: z.enum(["none", "macos", "browser"]).default("none"),
  zoomSpringPreset: z.enum(["mellow", "smooth", "balanced", "snappy", "instant"]).default("smooth"),
  cursorMode: z.enum(["on-pointer", "trailing", "hidden"]).default("on-pointer"),
  cursorScale: z.number().min(0.5).max(2.5).default(1),
  cursorClickEffect: z.enum(["ring", "pulse", "none"]).default("ring"),
  cursorClickColor: z.string().default("#6366f1"),
  cursorSoundPack: z.enum(["off", "mechanical", "laptop", "soft-pop", "mouse-click"]).default("off"),
  webcamShape: z.enum(["circle", "squircle", "rect"]).default("squircle"),
  webcamSize: z.number().min(0.1).max(0.45).default(0.22),
  webcamPosX: z.number().min(0).max(1).default(1),
  webcamPosY: z.number().min(0).max(1).default(1),
  webcamMarginPx: z.number().min(0).max(80).default(24),
  webcamMirror: z.boolean().default(true),
  webcamReactToZoom: z.boolean().default(true),
  webcamRoundness: z.number().min(0).max(1).default(0.28),
  webcamCutoutMode: z.enum(["off", "bokeh", "cutout", "backdrop"]).default("off"),
  webcamBokehStrength: z.number().min(0.1).max(1).default(0.65),
  webcamEdgeSoftness: z.number().min(0).max(1).default(0.45),
  webcamBackdropColor: z.string().default("linear-gradient(135deg, #312e81 0%, #0f172a 100%)"),
  burnCaptions: z.boolean().default(true),
  captionPosition: z.enum(["bottom", "center", "top"]).default("bottom"),
  audioNormalizeLufs: z.boolean().default(true),
  audioDenoiseEnabled: z.boolean().default(false),
  audioDeclickStrength: z.enum(["off", "light", "strong"]).default("light"),
  audioEqPreset: z.enum(["flat", "studio-clarity", "broadcast-warmth", "de-boom"]).default("studio-clarity"),
  audioDuckMusic: z.boolean().default(true),
});
/** Complete stage backdrop, bezel, cursor, webcam, caption, and audio mastering settings. */
export type CanvasAppearance = z.infer<typeof CanvasAppearanceSchema>;

export const TimelineEditableStateSchema = z.object({
  clipRegions: z.array(ClipRegionSchema).default([]),
  zoomRegions: z.array(ZoomRegionSchema).default([]),
  maskRegions: z.array(MaskRegionSchema).default([]),
  audioRegions: z.array(AudioRegionSchema).default([]),
  captionCues: z.array(CaptionCueSchema).default([]),
  notes: z.array(StudioNoteSchema).default([]),
  appearance: CanvasAppearanceSchema.default(() => CanvasAppearanceSchema.parse({})),
});
/** Snapshot of all undoable timeline tracks and stage appearance settings. */
export type TimelineEditableState = z.infer<typeof TimelineEditableStateSchema>;

export const StudioProjectSchema = z.object({
  version: z.number().int().positive().default(STUDIO_PROJECT_VERSION),
  id: z.string().min(1),
  title: z.string().min(1).default("Untitled Screen Recording"),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  assets: z.array(StudioMediaAssetSchema).default([]),
  cursorSamples: z.array(CursorSampleSchema).default([]),
  timeline: TimelineEditableStateSchema,
});
/** Root serializable DistriDash Screen Studio project document. */
export type StudioProject = z.infer<typeof StudioProjectSchema>;

/** Generates a prefixed unique identifier using `crypto.randomUUID` when available. */
export function createProjectId(prefix = "proj"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/** Creates a validated empty `StudioProject` initialized with canonical appearance defaults. */
export function createEmptyProject(title = "Product Launch Demo", id = createProjectId()): StudioProject {
  const now = Date.now();
  return StudioProjectSchema.parse({
    version: STUDIO_PROJECT_VERSION,
    id,
    title,
    createdAt: now,
    updatedAt: now,
    assets: [],
    cursorSamples: [],
    timeline: {
      clipRegions: [],
      zoomRegions: [],
      maskRegions: [],
      audioRegions: [],
      captionCues: [],
      notes: [],
      appearance: {},
    },
  });
}

/**
 * Validates and migrates a persisted JSON payload, packing any clip sequence gaps
 * canonically so timeline playback and undo history always operate on valid spans.
 */
export function parseAndNormalizeProject(input: unknown): StudioProject {
  const parsed = StudioProjectSchema.parse(input);
  const packedClips = closeClipGaps(sortClipRegions(parsed.timeline.clipRegions));
  return {
    ...parsed,
    version: STUDIO_PROJECT_VERSION,
    timeline: {
      ...parsed.timeline,
      clipRegions: packedClips,
    },
  };
}
