/**
 * @module capture/extensionBridge
 *
 * Optional integration bridge receiving origin-validated `postMessage` / `BroadcastChannel`
 * telemetry bundles from `companion-extension/`. Zero external dependency: Screen Studio
 * works completely on its own when the extension is absent.
 */
import { z } from "zod";
import {
  createProjectId,
  CursorSampleSchema,
  type CursorSample,
  type MaskRegion,
} from "../schema/project";

export const COMPANION_EXTENSION_CHANNEL = "distridash-companion-telemetry";
export const COMPANION_INSTALLED_ATTR = "data-distridash-extension-installed";
export const COMPANION_READY_EVENT = "distridash-extension-ready";

export const CompanionMaskRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.01).max(1),
  h: z.number().min(0.01).max(1),
});

export const CompanionTelemetryBundleSchema = z.object({
  source: z.literal("distridash-companion-extension"),
  version: z.literal(1),
  type: z.literal("telemetry-bundle"),
  payload: z.object({
    bundleId: z.string().min(1).optional(),
    cursorSamples: z.array(CursorSampleSchema).max(100_000).default([]),
    maskRects: z.array(CompanionMaskRectSchema).max(200).default([]),
    sentAt: z.number().int().nonnegative(),
  }),
});

/** Normalized blurred DOM element bounding rectangle emitted by the companion extension. */
export type CompanionMaskRect = z.infer<typeof CompanionMaskRectSchema>;
/** Validated telemetry packet envelope streamed from the MV3 Chrome companion extension. */
export type CompanionTelemetryBundle = z.infer<typeof CompanionTelemetryBundleSchema>;

/** Returns true when the optional MV3 Companion extension bootstrap marked the document as ready. */
export function isCompanionExtensionInstalled(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute(COMPANION_INSTALLED_ATTR) === "true";
}

/** Fails closed unless the sender origin matches the current Studio origin or a trusted DistriDash/local host. */
export function isAllowedCompanionOrigin(origin: string, currentOrigin: string): boolean {
  if (!origin || !currentOrigin) return false;
  if (origin === currentOrigin) return true;
  try {
    const parsed = new URL(origin);
    const current = new URL(currentOrigin);
    if (
      parsed.hostname === "distridash.com" ||
      parsed.hostname === "www.distridash.com" ||
      parsed.hostname === "tools.distridash.com"
    ) {
      return parsed.protocol === "https:" && current.protocol === "https:";
    }
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return (
        (current.hostname === "localhost" || current.hostname === "127.0.0.1") &&
        parsed.protocol === current.protocol
      );
    }
    return false;
  } catch {
    return false;
  }
}

/** Validates sender origin/schema on incoming companion extension telemetry messages. */
export function parseCompanionTelemetryMessage(
  rawData: unknown,
  origin?: string,
  expectedOrigin?: string
): CompanionTelemetryBundle | null {
  if (expectedOrigin !== undefined && !isAllowedCompanionOrigin(origin ?? "", expectedOrigin)) {
    return null;
  }
  const parsed = CompanionTelemetryBundleSchema.safeParse(rawData);
  return parsed.success ? parsed.data : null;
}

/**
 * Converts normalized blurred DOM rectangles `[x, y, w, h]` captured by the Chrome extension
 * into editable 4-corner `MaskRegion[]` covering the clip duration.
 */
export function convertExtensionMasksToMaskRegions(
  rects: CompanionMaskRect[],
  durationMs: number
): MaskRegion[] {
  const safeEnd =
    Number.isFinite(durationMs) && durationMs > 0
      ? Math.max(1000, Math.round(durationMs))
      : 1000;
  return rects.map((r) => ({
    id: createProjectId("mask"),
    startMs: 0,
    endMs: safeEnd,
    mode: "blur",
    shape: "rect",
    intensity: 0.78,
    color: "#09090b",
    quad: [
      { x: r.x, y: r.y },
      { x: Math.min(1, r.x + r.w), y: r.y },
      { x: Math.min(1, r.x + r.w), y: Math.min(1, r.y + r.h) },
      { x: r.x, y: Math.min(1, r.y + r.h) },
    ],
  }));
}

/**
 * Subscribes to origin-verified telemetry packets streamed from the optional MV3 Companion
 * Chrome Extension over `window.postMessage` and `BroadcastChannel`.
 */
export function subscribeCompanionTelemetry(
  onBundle: (data: { cursorSamples: CursorSample[]; masks: MaskRegion[] }, durationMs: number) => void,
  getDurationMs: () => number
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const seenBundleKeys = new Set<string>();

  const handlePacket = (raw: unknown, origin?: string) => {
    const parsed = parseCompanionTelemetryMessage(raw, origin, window.location.origin);
    if (!parsed) return;
    const dedupeKey =
      parsed.payload.bundleId ??
      `${parsed.payload.sentAt}:${parsed.payload.cursorSamples.length}:${parsed.payload.maskRects.length}`;
    if (seenBundleKeys.has(dedupeKey)) return;
    seenBundleKeys.add(dedupeKey);
    if (seenBundleKeys.size > 100) {
      const oldest = seenBundleKeys.values().next().value;
      if (oldest) seenBundleKeys.delete(oldest);
    }
    const dur = getDurationMs();
    const masks = convertExtensionMasksToMaskRegions(parsed.payload.maskRects, dur);
    onBundle({ cursorSamples: parsed.payload.cursorSamples, masks }, dur);
  };

  const onMessage = (ev: MessageEvent) => handlePacket(ev.data, ev.origin);
  window.addEventListener("message", onMessage);

  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(COMPANION_EXTENSION_CHANNEL);
    bc.onmessage = (ev) => handlePacket(ev.data, window.location.origin);
  } catch {
    bc = null;
  }

  return () => {
    window.removeEventListener("message", onMessage);
    bc?.close();
  };
}
