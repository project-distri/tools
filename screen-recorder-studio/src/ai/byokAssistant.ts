/**
 * @module ai/byokAssistant
 *
 * Optional Bring-Your-Own-Key (BYOK) AI Timeline Copilot + zero-key deterministic local
 * NLP command parser.
 *
 * Privacy guarantee:
 * - Zero DistriDash backend proxy or telemetry. User-supplied API keys stay strictly in
 *   runtime memory unless explicitly persisted by the user in sessionStorage, and requests
 *   go directly from the user's browser to their selected provider endpoint.
 * - All edits are validated through strict Zod discriminated-union schemas before
 *   mutating `TimelineEditableState` inside Undo/Redo transactions (`Ctrl/Cmd+Z` safe).
 */
import { z } from "zod";
import { deleteWordAndRippleTimeline } from "./captionRenderer";
import {
  AspectRatioSchema,
  createProjectId,
  type StudioProject,
  type TimelineEditableState,
} from "../schema/project";
import {
  packClipSequence,
  rippleCaptionCues,
  rippleRegionAnchors,
  rippleRegions,
  setClipSpeedAndPack,
  splitClipAtTime,
} from "../schema/spanMath";

/** Supported local or user-supplied BYOK LLM providers for timeline copilot edits. */
export type ByokProvider = "local" | "openai" | "anthropic" | "gemini";

export const ByokZoomOpSchema = z.object({
  type: z.literal("add_zoom"),
  startMs: z.number().nonnegative(),
  endMs: z.number().positive(),
  depth: z.number().min(1.1).max(6).default(2.0),
  cx: z.number().min(0).max(1).default(0.5),
  cy: z.number().min(0).max(1).default(0.5),
  reason: z.string().default(""),
});

export const ByokDeleteZoomOpSchema = z.object({
  type: z.literal("delete_zoom"),
  zoomId: z.string().min(1),
  reason: z.string().default(""),
});

export const ByokSetClipSpeedOpSchema = z.object({
  type: z.literal("set_clip_speed"),
  clipId: z.string().min(1).optional(),
  speed: z.number().min(0.25).max(4),
  reason: z.string().default(""),
});

export const ByokSplitClipOpSchema = z.object({
  type: z.literal("split_clip"),
  timeMs: z.number().nonnegative(),
  reason: z.string().default(""),
});

export const ByokDropRangeOpSchema = z.object({
  type: z.literal("drop_range"),
  startMs: z.number().nonnegative(),
  endMs: z.number().positive(),
  reason: z.string().default(""),
});

export const ByokRemoveFillerWordsOpSchema = z.object({
  type: z.literal("remove_filler_words"),
  fillerWords: z.array(z.string().min(1)).default(["uh", "um", "er", "like"]),
  reason: z.string().default(""),
});

export const ByokAddMaskOpSchema = z.object({
  type: z.literal("add_mask"),
  startMs: z.number().nonnegative(),
  endMs: z.number().positive(),
  mode: z.enum(["blur", "pixelate", "solid", "highlight"]).default("blur"),
  cx: z.number().min(0.1).max(0.9).default(0.5),
  cy: z.number().min(0.1).max(0.9).default(0.5),
  reason: z.string().default(""),
});

export const ByokUpdateAppearanceOpSchema = z.object({
  type: z.literal("update_appearance"),
  aspectRatio: AspectRatioSchema.optional(),
  burnCaptions: z.boolean().optional(),
  captionPosition: z.enum(["top", "center", "bottom"]).optional(),
  audioNormalizeLufs: z.boolean().optional(),
  audioDenoiseEnabled: z.boolean().optional(),
  audioDuckMusic: z.boolean().optional(),
  reason: z.string().default(""),
});

export const ByokDeleteCaptionWordOpSchema = z.object({
  type: z.literal("delete_caption_word"),
  wordId: z.string().min(1),
  reason: z.string().default(""),
});

export const ByokAddNoteOpSchema = z.object({
  type: z.literal("add_note"),
  timestampMs: z.number().nonnegative(),
  markdown: z.string().min(1).max(500),
  reason: z.string().default(""),
});

export const ByokTimelineOperationSchema = z.discriminatedUnion("type", [
  ByokZoomOpSchema,
  ByokDeleteZoomOpSchema,
  ByokSetClipSpeedOpSchema,
  ByokSplitClipOpSchema,
  ByokDropRangeOpSchema,
  ByokRemoveFillerWordsOpSchema,
  ByokAddMaskOpSchema,
  ByokUpdateAppearanceOpSchema,
  ByokDeleteCaptionWordOpSchema,
  ByokAddNoteOpSchema,
]);

/** Structured non-destructive timeline mutation proposed by the AI copilot before user review. */
export type ByokTimelineOperation = z.infer<typeof ByokTimelineOperationSchema>;

export const ByokResponseEnvelopeSchema = z.object({
  summary: z.string().default("Applied timeline edits"),
  operations: z.array(ByokTimelineOperationSchema).max(32),
});

/**
 * Applies validated `ByokTimelineOperation[]` mutating `timeline` deterministically inside
 * the project store's Undo/Redo transaction boundary.
 */
export function executeByokOperations(
  timeline: TimelineEditableState,
  operations: ByokTimelineOperation[],
  totalDurationMs: number
): string[] {
  const log: string[] = [];

  for (const op of operations) {
    switch (op.type) {
      case "add_zoom": {
        const startMs = Math.max(0, Math.min(totalDurationMs, Math.round(op.startMs)));
        const endMs = Math.max(startMs + 250, Math.round(op.endMs));
        timeline.zoomRegions.push({
          id: createProjectId("zoom"),
          startMs,
          endMs,
          depth: op.depth,
          focus: { cx: op.cx, cy: op.cy },
          mode: "manual",
          focusSpace: "source",
        });
        timeline.zoomRegions.sort((a, b) => a.startMs - b.startMs);
        log.push(`Added ${op.depth.toFixed(1)}x zoom (${(startMs / 1000).toFixed(1)}s–${(endMs / 1000).toFixed(1)}s)`);
        break;
      }

      case "delete_zoom": {
        const before = timeline.zoomRegions.length;
        timeline.zoomRegions = timeline.zoomRegions.filter((z) => z.id !== op.zoomId);
        if (timeline.zoomRegions.length < before) {
          log.push(`Deleted zoom ${op.zoomId}`);
        }
        break;
      }

      case "set_clip_speed": {
        const before = timeline.clipRegions;
        const targetId = op.clipId ?? before[0]?.id;
        if (!targetId) break;
        const next = setClipSpeedAndPack(before, targetId, op.speed);
        timeline.zoomRegions = rippleRegions(timeline.zoomRegions, before, next);
        timeline.maskRegions = rippleRegions(timeline.maskRegions, before, next);
        timeline.audioRegions = rippleRegionAnchors(timeline.audioRegions, before, next);
        timeline.captionCues = rippleCaptionCues(timeline.captionCues, before, next);
        timeline.clipRegions = next;
        log.push(`Set clip speed to ${op.speed.toFixed(2)}x`);
        break;
      }

      case "split_clip": {
        const splitMs = Math.round(op.timeMs);
        const before = timeline.clipRegions;
        const after = splitClipAtTime(before, splitMs, () => createProjectId("clip"));
        if (after.length > before.length) {
          timeline.clipRegions = after;
          timeline.zoomRegions = rippleRegions(timeline.zoomRegions, before, after);
          timeline.maskRegions = rippleRegions(timeline.maskRegions, before, after);
          timeline.audioRegions = rippleRegionAnchors(timeline.audioRegions, before, after);
          timeline.captionCues = rippleCaptionCues(timeline.captionCues, before, after);
          log.push(`Split clip at ${(splitMs / 1000).toFixed(2)}s`);
        }
        break;
      }

      case "drop_range": {
        const startMs = Math.max(0, Math.round(op.startMs));
        const endMs = Math.max(startMs + 50, Math.round(op.endMs));
        if (timeline.clipRegions.length === 0) break;
        const before = timeline.clipRegions;
        let working = splitClipAtTime(
          before,
          startMs,
          () => createProjectId("clip"),
          20
        );
        working = splitClipAtTime(working, endMs, () => createProjectId("clip"), 20);
        const after = packClipSequence(
          working.filter((c) => !(c.startMs >= startMs - 15 && c.endMs <= endMs + 15))
        );
        const cutDur = Math.max(0, endMs - startMs);
        timeline.clipRegions = after;
        timeline.zoomRegions = rippleRegions(timeline.zoomRegions, working, after);
        timeline.maskRegions = rippleRegions(timeline.maskRegions, working, after);
        timeline.audioRegions = rippleRegionAnchors(timeline.audioRegions, working, after);
        timeline.captionCues = rippleCaptionCues(timeline.captionCues, working, after);
        timeline.notes = timeline.notes.flatMap((n) => {
          if (n.timestampMs >= startMs && n.timestampMs < endMs) return [];
          if (n.timestampMs >= endMs) {
            return [{ ...n, timestampMs: Math.max(0, n.timestampMs - cutDur) }];
          }
          return [n];
        });
        log.push(`Removed segment ${(startMs / 1000).toFixed(1)}s–${(endMs / 1000).toFixed(1)}s`);
        break;
      }

      case "remove_filler_words": {
        const needles = new Set(op.fillerWords.map((w) => w.trim().toLowerCase()));
        const toDelete: string[] = [];
        for (const cue of timeline.captionCues) {
          for (const word of cue.words) {
            const norm = word.text.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (needles.has(norm)) toDelete.push(word.id);
          }
        }
        let count = 0;
        for (const wid of toDelete) {
          if (deleteWordAndRippleTimeline(timeline, wid)) count++;
        }
        log.push(`Removed ${count} filler word${count === 1 ? "" : "s"}`);
        break;
      }

      case "add_mask": {
        const startMs = Math.max(0, Math.round(op.startMs));
        const endMs = Math.max(startMs + 250, Math.round(op.endMs));
        const w = 0.28;
        const h = 0.18;
        timeline.maskRegions.push({
          id: createProjectId("mask"),
          startMs,
          endMs,
          mode: op.mode,
          shape: "rect",
          intensity: 0.75,
          color: "#09090b",
          quad: [
            { x: Math.max(0, op.cx - w / 2), y: Math.max(0, op.cy - h / 2) },
            { x: Math.min(1, op.cx + w / 2), y: Math.max(0, op.cy - h / 2) },
            { x: Math.min(1, op.cx + w / 2), y: Math.min(1, op.cy + h / 2) },
            { x: Math.max(0, op.cx - w / 2), y: Math.min(1, op.cy + h / 2) },
          ],
        });
        log.push(`Added ${op.mode} mask (${(startMs / 1000).toFixed(1)}s–${(endMs / 1000).toFixed(1)}s)`);
        break;
      }

      case "update_appearance": {
        if (op.aspectRatio) timeline.appearance.aspectRatio = op.aspectRatio;
        if (op.burnCaptions !== undefined) timeline.appearance.burnCaptions = op.burnCaptions;
        if (op.captionPosition) timeline.appearance.captionPosition = op.captionPosition;
        if (op.audioNormalizeLufs !== undefined) {
          timeline.appearance.audioNormalizeLufs = op.audioNormalizeLufs;
        }
        if (op.audioDenoiseEnabled !== undefined) {
          timeline.appearance.audioDenoiseEnabled = op.audioDenoiseEnabled;
        }
        if (op.audioDuckMusic !== undefined) timeline.appearance.audioDuckMusic = op.audioDuckMusic;
        log.push("Updated canvas/audio styling");
        break;
      }

      case "delete_caption_word": {
        if (deleteWordAndRippleTimeline(timeline, op.wordId)) {
          log.push(`Removed transcript word ${op.wordId}`);
        }
        break;
      }

      case "add_note": {
        timeline.notes.push({
          id: createProjectId("note"),
          timestampMs: Math.max(0, Math.round(op.timestampMs)),
          markdown: op.markdown,
          updatedAt: Date.now(),
        });
        log.push(`Added note @ ${(op.timestampMs / 1000).toFixed(1)}s`);
        break;
      }
    }
  }

  return log;
}

/**
 * Deterministic offline natural-language timeline command parser (zero API key needed).
 * Parses prompts like "zoom 2.2x at 3s", "set speed 1.5x", "aspect 9:16", "remove filler pauses".
 */
export function parseLocalByokCommand(
  prompt: string,
  playheadMs: number,
  totalDurationMs: number
): ByokTimelineOperation[] {
  const lower = prompt.trim().toLowerCase();
  const ops: ByokTimelineOperation[] = [];
  if (!lower) return ops;

  const safeDur = Math.max(500, Math.round(totalDurationMs));
  const zoomMatch = lower.match(/zoom(?:\s+in)?(?:\s+(\d+(?:\.\d+)?)x?)?(?:.*?(?:at|@)\s*(\d+(?:\.\d+)?)s?)?/);
  if (zoomMatch && lower.includes("zoom")) {
    const depth = zoomMatch[1] ? Math.max(1.2, Math.min(4.5, Number(zoomMatch[1]))) : 2.0;
    const atMs = zoomMatch[2] ? Math.round(Number(zoomMatch[2]) * 1000) : Math.round(playheadMs);
    const startMs = Math.max(0, Math.min(Math.max(0, safeDur - 300), atMs));
    ops.push({
      type: "add_zoom",
      startMs,
      endMs: Math.min(safeDur, startMs + 2400),
      depth,
      cx: 0.5,
      cy: 0.5,
      reason: "Local zoom command",
    });
  }

  const speedMatch = lower.match(/speed(?:\s+to)?\s+(\d+(?:\.\d+)?)x?/);
  if (speedMatch?.[1]) {
    ops.push({
      type: "set_clip_speed",
      speed: Math.max(0.25, Math.min(4, Number(speedMatch[1]))),
      reason: "Local speed adjustment",
    });
  }

  if (lower.includes("9:16") || lower.includes("vertical") || lower.includes("tiktok") || lower.includes("reels")) {
    ops.push({ type: "update_appearance", aspectRatio: "9:16", reason: "Vertical social ratio" });
  } else if (lower.includes("16:9") || lower.includes("landscape")) {
    ops.push({ type: "update_appearance", aspectRatio: "16:9", reason: "Landscape aspect ratio" });
  } else if (lower.includes("1:1") || lower.includes("square")) {
    ops.push({ type: "update_appearance", aspectRatio: "1:1", reason: "Square aspect ratio" });
  } else if (lower.includes("4:5")) {
    ops.push({ type: "update_appearance", aspectRatio: "4:5", reason: "Portrait 4:5 aspect ratio" });
  }

  if (lower.includes("remove") && (lower.includes("filler") || lower.includes("pause") || lower.includes("uh") || lower.includes("um"))) {
    ops.push({
      type: "remove_filler_words",
      fillerWords: ["uh", "um", "er", "ah", "like"],
      reason: "Trim filler words from transcript",
    });
  }

  if (lower.includes("split") && !lower.includes("remove")) {
    ops.push({ type: "split_clip", timeMs: Math.round(playheadMs), reason: "Split at playhead" });
  }

  if (lower.includes("blur") || lower.includes("hide") || lower.includes("mask")) {
    ops.push({
      type: "add_mask",
      startMs: Math.round(playheadMs),
      endMs: Math.round(playheadMs) + 3000,
      mode: lower.includes("pixel") ? "pixelate" : "blur",
      cx: 0.5,
      cy: 0.5,
      reason: "Add privacy mask",
    });
  }

  if (lower.includes("denoise") || lower.includes("clean audio") || lower.includes("normalize")) {
    ops.push({
      type: "update_appearance",
      audioNormalizeLufs: true,
      audioDenoiseEnabled: true,
      reason: "Enable voice denoising and -16 LUFS normalization",
    });
  }

  return ops;
}

/** Execution options and timeline context supplied to `runByokTimelinePrompt`. */
export interface RunByokPromptOptions {
  provider: ByokProvider;
  apiKey?: string;
  model?: string;
  customEndpointUrl?: string;
  prompt: string;
  project: StudioProject;
  playheadMs: number;
  totalDurationMs: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

function buildSystemInstruction(project: StudioProject, totalDurationMs: number): string {
  const clipSummary = project.timeline.clipRegions.map((c) => ({
    id: c.id,
    startMs: c.startMs,
    endMs: c.endMs,
    speed: c.speed,
  }));
  const zoomSummary = project.timeline.zoomRegions.slice(0, 40).map((z) => ({
    id: z.id,
    startMs: z.startMs,
    endMs: z.endMs,
    depth: z.depth,
    mode: z.mode,
  }));
  const captionSummary = project.timeline.captionCues.slice(0, 40).map((c) => ({
    startMs: c.startMs,
    endMs: c.endMs,
    words: c.words.map((w) => ({ id: w.id, text: w.text, startMs: w.startMs, endMs: w.endMs })),
  }));
  return [
    "You are an expert non-destructive video editor assistant returning STRICT JSON matching:",
    `{"summary": string, "operations": ByokTimelineOperation[]}.`,
    `Available operation types: add_zoom, delete_zoom, set_clip_speed, split_clip, drop_range, remove_filler_words, add_mask, update_appearance, delete_caption_word, add_note.`,
    `Project durationMs=${totalDurationMs}, aspectRatio=${project.timeline.appearance.aspectRatio}.`,
    `Clips=${JSON.stringify(clipSummary)} Zooms=${JSON.stringify(zoomSummary)} Captions=${JSON.stringify(captionSummary)}.`,
    "Return ONLY valid JSON with no Markdown fences.",
  ].join("\n");
}

function parseJsonFromLlmText(rawText: string): z.infer<typeof ByokResponseEnvelopeSchema> {
  const stripped = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsedJson: unknown = JSON.parse(stripped);
  return ByokResponseEnvelopeSchema.parse(parsedJson);
}

/**
 * Resolves timeline operations either via the offline deterministic parser (`provider === "local"`)
 * or direct browser-to-LLM call using the user's own API key (OpenAI / Anthropic / Gemini).
 */
export async function runByokPrompt(
  options: RunByokPromptOptions
): Promise<{ summary: string; operations: ByokTimelineOperation[] }> {
  if (options.provider === "local") {
    const ops = parseLocalByokCommand(options.prompt, options.playheadMs, options.totalDurationMs);
    return {
      summary:
        ops.length > 0
          ? `Parsed ${ops.length} timeline action${ops.length === 1 ? "" : "s"} locally.`
          : 'No matching local command found — try "zoom 2x", "speed 1.5x", "aspect 9:16", or "remove filler words".',
      operations: ops,
    };
  }

  const key = options.apiKey?.trim() ?? "";
  if (!key && !options.customEndpointUrl?.trim()) {
    throw new Error(
      `API key is required for ${options.provider} provider (or switch to "Local (Free)" mode).`
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const sys = buildSystemInstruction(options.project, options.totalDurationMs);

  if (options.provider === "anthropic") {
    const endpoint = options.customEndpointUrl?.trim() || "https://api.anthropic.com/v1/messages";
    const resp = await fetchFn(endpoint, {
      method: "POST",
      signal: options.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: options.model?.trim() || "claude-3-5-haiku-latest",
        max_tokens: 1024,
        system: sys,
        messages: [{ role: "user", content: options.prompt }],
      }),
    });
    if (!resp.ok) throw new Error(`Anthropic API error (${resp.status})`);
    const data = (await resp.json()) as { content?: Array<{ text?: string }> };
    const text = data.content?.[0]?.text ?? "";
    return parseJsonFromLlmText(text);
  }

  if (options.provider === "gemini") {
    const model = options.model?.trim() || "gemini-2.5-flash";
    const endpoint =
      options.customEndpointUrl?.trim() ||
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const resp = await fetchFn(endpoint, {
      method: "POST",
      signal: options.signal,
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "x-goog-api-key": key } : {}),
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: "user", parts: [{ text: options.prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });
    if (!resp.ok) throw new Error(`Gemini API error (${resp.status})`);
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return parseJsonFromLlmText(text);
  }

  // OpenAI-compatible (OpenAI, OpenRouter, Ollama local HTTP endpoint, Groq, etc.)
  const endpoint =
    options.customEndpointUrl?.trim() || "https://api.openai.com/v1/chat/completions";
  const resp = await fetchFn(endpoint, {
    method: "POST",
    signal: options.signal,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({
      model: options.model?.trim() || "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: sys },
        { role: "user", content: options.prompt },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`OpenAI API error (${resp.status})`);
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  return parseJsonFromLlmText(text);
}
