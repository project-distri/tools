/**
 * @module ai/captionRenderer
 *
 * Shared caption serialization (SRT / WebVTT), non-destructive word-cut timeline
 * rippling, synthetic voiceover insertion splicing, and crisp 2D canvas burned
 * caption overlay rendering shared between Stage preview and Step 9 export.
 */
import { packClipSequence, sortClipRegions } from "../schema/spanMath";
import {
  createProjectId,
  type AudioRegion,
  type CaptionCue,
  type CaptionWord,
  type ClipRegion,
  type TimelineEditableState,
} from "../schema/project";

/** Vertical placement anchor for burned-in subtitle cards on the composited stage. */
export type CaptionPosition = "bottom" | "center" | "top";

/**
 * Formats milliseconds into `HH:MM:SS,mmm` (SRT) or `HH:MM:SS.mmm` (WebVTT).
 */
export function formatSubtitleTimestamp(ms: number, decimalSeparator: "," | "."): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3600000);
  const minutes = Math.floor((safe % 3600000) / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")}${decimalSeparator}${String(millis).padStart(3, "0")}`;
}

/**
 * Serializes timeline CaptionCues to SubRip (`.srt`) format.
 */
export function exportCaptionsToSrt(cues: CaptionCue[]): string {
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endMs > c.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  return sorted
    .map((cue, idx) => {
      const start = formatSubtitleTimestamp(cue.startMs, ",");
      const end = formatSubtitleTimestamp(cue.endMs, ",");
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join("\n\n")
    .concat(sorted.length > 0 ? "\n" : "");
}

/**
 * Serializes timeline CaptionCues to WebVTT (`.vtt`) format.
 */
export function exportCaptionsToVtt(cues: CaptionCue[]): string {
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endMs > c.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const body = sorted
    .map((cue, idx) => {
      const start = formatSubtitleTimestamp(cue.startMs, ".");
      const end = formatSubtitleTimestamp(cue.endMs, ".");
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join("\n\n");

  return `WEBVTT\n\n${body}${body ? "\n" : ""}`;
}

/**
 * Resolves the active `CaptionCue` at `timeMs`, including active word index when
 * word-level timing exists.
 */
export function resolveActiveCaptionCue(
  cues: CaptionCue[],
  timeMs: number
): { cue: CaptionCue; activeWordId: string | null } | null {
  for (const cue of cues) {
    if (timeMs >= cue.startMs && timeMs <= cue.endMs) {
      let activeWordId: string | null = null;
      for (const word of cue.words) {
        if (timeMs >= word.startMs && timeMs <= word.endMs) {
          activeWordId = word.id;
          break;
        }
      }
      if (!activeWordId && cue.words.length > 0) {
        // Snap highlight to nearest word during inter-word micro-gaps inside the cue
        let bestWord: CaptionWord | null = null;
        let bestDist = Infinity;
        for (const word of cue.words) {
          const dist = Math.min(Math.abs(timeMs - word.startMs), Math.abs(timeMs - word.endMs));
          if (dist < bestDist) {
            bestDist = dist;
            bestWord = word;
          }
        }
        activeWordId = bestWord?.id ?? null;
      }
      return { cue, activeWordId };
    }
  }
  return null;
}

/** Excises `[cutStartMs, cutEndMs]` from timed regions and ripples downstream items leftward. */
function rippleExcisedCutRegions<T extends { startMs: number; endMs: number }>(
  regions: T[],
  cutStartMs: number,
  cutEndMs: number
): T[] {
  const cutDurMs = Math.max(0, cutEndMs - cutStartMs);
  if (cutDurMs <= 0) return regions;

  return regions.flatMap((region) => {
    if (region.endMs <= cutStartMs) return [region];
    if (region.startMs >= cutEndMs) {
      return [
        {
          ...region,
          startMs: Math.max(0, region.startMs - cutDurMs),
          endMs: Math.max(0, region.endMs - cutDurMs),
        },
      ];
    }
    if (region.startMs >= cutStartMs && region.endMs <= cutEndMs) {
      return [];
    }
    if (region.startMs < cutStartMs && region.endMs > cutEndMs) {
      return [{ ...region, endMs: Math.max(region.startMs, region.endMs - cutDurMs) }];
    }
    if (region.startMs < cutStartMs) {
      return [{ ...region, endMs: cutStartMs }];
    }
    return [
      {
        ...region,
        startMs: cutStartMs,
        endMs: Math.max(cutStartMs, region.endMs - cutDurMs),
      },
    ];
  });
}

/**
 * Excises `[cutStartMs, cutEndMs]` from speech/recorded `AudioRegion`s (`mic`, `system`,
 * `pocket-tts`) by splitting spanning regions and advancing `sourceStartMs` on downstream
 * fragments so dialogue stays sample-accurate with excised video clips and captions.
 * Background `music` / `sfx` beds contract smoothly in place when straddling the cut.
 */
function rippleExcisedAudioRegions(
  regions: AudioRegion[],
  cutStartMs: number,
  cutEndMs: number
): AudioRegion[] {
  const cutDurMs = Math.max(0, cutEndMs - cutStartMs);
  if (cutDurMs <= 0) return regions;

  return regions.flatMap((region) => {
    if (region.endMs <= cutStartMs) return [region];
    if (region.startMs >= cutEndMs) {
      return [
        {
          ...region,
          startMs: Math.max(0, region.startMs - cutDurMs),
          endMs: Math.max(0, region.endMs - cutDurMs),
        },
      ];
    }
    if (region.startMs >= cutStartMs && region.endMs <= cutEndMs) {
      return [];
    }

    const isSyncBound =
      region.kind === "mic" || region.kind === "system" || region.kind === "pocket-tts";
    const srcStart = Math.max(0, region.sourceStartMs ?? 0);

    if (region.startMs < cutStartMs && region.endMs > cutEndMs) {
      if (!isSyncBound) {
        return [{ ...region, endMs: Math.max(region.startMs, region.endMs - cutDurMs) }];
      }
      const left: AudioRegion = {
        ...region,
        endMs: cutStartMs,
        fadeOutMs: Math.min(region.fadeOutMs, 8),
      };
      const right: AudioRegion = {
        ...region,
        id: createProjectId("aud"),
        startMs: cutStartMs,
        endMs: Math.max(cutStartMs, region.endMs - cutDurMs),
        sourceStartMs: Math.round(srcStart + (cutEndMs - region.startMs)),
        fadeInMs: Math.min(region.fadeInMs, 8),
      };
      return right.endMs > right.startMs ? [left, right] : [left];
    }
    if (region.startMs < cutStartMs) {
      return [{ ...region, endMs: cutStartMs }];
    }
    const trimmedHeadMs = cutEndMs - region.startMs;
    return [
      {
        ...region,
        startMs: cutStartMs,
        endMs: Math.max(cutStartMs, region.endMs - cutDurMs),
        sourceStartMs: isSyncBound ? Math.round(srcStart + trimmedHeadMs) : srcStart,
      },
    ];
  });
}

/**
 * Excises `[cutStartMs, cutEndMs]` cleanly across clip boundaries (including head/tail words)
 * while updating `sourceStartMs` / `sourceEndMs` before packing the surviving clips contiguously.
 */
function exciseAndPackClipRegions(
  clips: ClipRegion[],
  cutStartMs: number,
  cutEndMs: number
): ClipRegion[] {
  if (clips.length === 0 || cutEndMs <= cutStartMs) return clips;

  const survivors: ClipRegion[] = [];
  for (const clip of sortClipRegions(clips)) {
    if (clip.endMs <= cutStartMs || clip.startMs >= cutEndMs) {
      survivors.push(clip);
      continue;
    }
    if (clip.startMs >= cutStartMs && clip.endMs <= cutEndMs) {
      continue;
    }
    const spd = Number.isFinite(clip.speed) && clip.speed > 0 ? clip.speed : 1;
    const srcStart = clip.sourceStartMs ?? clip.startMs;
    const srcEnd = clip.sourceEndMs ?? Math.round(srcStart + (clip.endMs - clip.startMs) * spd);

    if (clip.startMs < cutStartMs && clip.endMs > cutEndMs) {
      const leftDur = cutStartMs - clip.startMs;
      const rightDur = clip.endMs - cutEndMs;
      if (leftDur >= 1) {
        survivors.push({
          ...clip,
          endMs: cutStartMs,
          sourceStartMs: srcStart,
          sourceEndMs: Math.round(srcStart + leftDur * spd),
        });
      }
      if (rightDur >= 1) {
        survivors.push({
          ...clip,
          id: leftDur >= 1 ? createProjectId("clip") : clip.id,
          startMs: cutEndMs,
          endMs: clip.endMs,
          sourceStartMs: Math.round(srcStart + (cutEndMs - clip.startMs) * spd),
          sourceEndMs: srcEnd,
        });
      }
    } else if (clip.startMs < cutStartMs) {
      const leftDur = cutStartMs - clip.startMs;
      if (leftDur >= 1) {
        survivors.push({
          ...clip,
          endMs: cutStartMs,
          sourceStartMs: srcStart,
          sourceEndMs: Math.round(srcStart + leftDur * spd),
        });
      }
    } else {
      const rightDur = clip.endMs - cutEndMs;
      if (rightDur >= 1) {
        survivors.push({
          ...clip,
          startMs: cutEndMs,
          endMs: clip.endMs,
          sourceStartMs: Math.round(srcStart + (cutEndMs - clip.startMs) * spd),
          sourceEndMs: srcEnd,
        });
      }
    }
  }

  return packClipSequence(survivors);
}

/**
 * Removes a spoken word from `captionCues` and non-destructively cuts its underlying
 * time span (`word.startMs..word.endMs`) out of the timeline `clipRegions`, zooming,
 * masking, speech audio, notes, and subsequent captions so deleting filler words
 * ("uh", "um", pauses) edits video, dialogue audio, and captions in lockstep.
 */
export function deleteWordAndRippleTimeline(
  timeline: TimelineEditableState,
  wordId: string
): boolean {
  let targetWord: CaptionWord | null = null;
  let targetCueIndex = -1;

  for (let i = 0; i < timeline.captionCues.length; i++) {
    const cue = timeline.captionCues[i]!;
    const found = cue.words.find((w) => w.id === wordId);
    if (found) {
      targetWord = found;
      targetCueIndex = i;
      break;
    }
  }

  if (!targetWord || targetCueIndex < 0) return false;
  const cutStartMs = targetWord.startMs;
  const cutEndMs = targetWord.endMs;
  const cutDurMs = Math.max(0, cutEndMs - cutStartMs);

  // 1. Update cues: strip word & rebuild text; shift timestamps only when a non-zero span was excised
  const nextCues: CaptionCue[] = [];
  for (let i = 0; i < timeline.captionCues.length; i++) {
    const cue = timeline.captionCues[i]!;
    if (i === targetCueIndex) {
      const remainingWords = cue.words
        .filter((w) => w.id !== wordId)
        .map((w) =>
          cutDurMs > 0 && w.startMs >= cutEndMs
            ? {
                ...w,
                startMs: Math.max(0, w.startMs - cutDurMs),
                endMs: Math.max(0, w.endMs - cutDurMs),
              }
            : w
        );
      if (remainingWords.length === 0) continue;
      const rebuiltText = remainingWords.map((w) => w.text).join(" ");
      nextCues.push({
        ...cue,
        startMs: remainingWords[0]!.startMs,
        endMs: remainingWords[remainingWords.length - 1]!.endMs,
        text: rebuiltText,
        words: remainingWords,
      });
    } else if (cutDurMs <= 0 || cue.endMs <= cutStartMs) {
      nextCues.push(cue);
    } else {
      const shiftedWords = cue.words
        .filter((w) => !(w.startMs >= cutStartMs && w.endMs <= cutEndMs))
        .map((w) =>
          w.startMs >= cutEndMs
            ? {
                ...w,
                startMs: Math.max(0, w.startMs - cutDurMs),
                endMs: Math.max(0, w.endMs - cutDurMs),
              }
            : w
        );
      if (shiftedWords.length === 0 && cue.startMs >= cutStartMs && cue.endMs <= cutEndMs) {
        continue;
      }
      const nextStart =
        cue.startMs >= cutEndMs
          ? Math.max(0, cue.startMs - cutDurMs)
          : Math.min(cue.startMs, cutStartMs);
      const nextEnd = Math.max(nextStart, cue.endMs - cutDurMs);
      nextCues.push({
        ...cue,
        startMs: nextStart,
        endMs: nextEnd,
        words: shiftedWords,
        text: shiftedWords.length > 0 ? shiftedWords.map((w) => w.text).join(" ") : cue.text,
      });
    }
  }
  timeline.captionCues = nextCues;

  // 2. Non-destructively split & excise `[cutStartMs, cutEndMs]` across clips and dependent tracks
  if (cutDurMs > 0) {
    if (timeline.clipRegions.length > 0) {
      timeline.clipRegions = exciseAndPackClipRegions(timeline.clipRegions, cutStartMs, cutEndMs);
    }

    timeline.zoomRegions = rippleExcisedCutRegions(timeline.zoomRegions, cutStartMs, cutEndMs);
    timeline.maskRegions = rippleExcisedCutRegions(timeline.maskRegions, cutStartMs, cutEndMs);
    timeline.audioRegions = rippleExcisedAudioRegions(timeline.audioRegions, cutStartMs, cutEndMs);
    timeline.notes = timeline.notes.flatMap((n) => {
      if (n.timestampMs >= cutStartMs && n.timestampMs < cutEndMs) return [];
      if (n.timestampMs >= cutEndMs) {
        return [{ ...n, timestampMs: Math.max(0, n.timestampMs - cutDurMs) }];
      }
      return [n];
    });
  }

  return true;
}

/**
 * Draws active burned-in social captions onto a 2D canvas context with word-level
 * karaoke pill highlight, clean backdrop contrast box, and responsive scaling.
 */
export function renderBurnedCaptionOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cues: CaptionCue[],
  timeMs: number,
  position: CaptionPosition = "bottom"
): void {
  const resolved = resolveActiveCaptionCue(cues, timeMs);
  if (!resolved) return;

  const { cue, activeWordId } = resolved;
  const words =
    cue.words.length > 0
      ? cue.words
      : [
          {
            id: `${cue.id}_full`,
            startMs: cue.startMs,
            endMs: cue.endMs,
            text: cue.text,
            source: "asr" as const,
          },
        ];

  const fontSize = Math.max(15, Math.min(46, Math.round(height * 0.042)));
  const wordGap = Math.round(fontSize * 0.34);
  const padX = Math.round(fontSize * 0.68);
  const padY = Math.round(fontSize * 0.38);

  ctx.save();
  ctx.font = `700 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // Wrap words across up to 2 balanced lines fitting 84% of canvas width
  const maxLineW = width * 0.84;
  interface MeasuredWord {
    word: CaptionWord;
    w: number;
  }
  const lines: MeasuredWord[][] = [[]];
  let currentLineW = 0;

  for (const wItem of words) {
    const label = wItem.text.trim();
    if (!label) continue;
    const mW = ctx.measureText(label).width;
    const currentLine = lines[lines.length - 1]!;
    if (currentLine.length > 0 && currentLineW + wordGap + mW > maxLineW) {
      lines.push([{ word: wItem, w: mW }]);
      currentLineW = mW;
    } else {
      currentLine.push({ word: wItem, w: mW });
      currentLineW += (currentLine.length > 1 ? wordGap : 0) + mW;
    }
  }

  const nonEmptyLines = lines.filter((l) => l.length > 0);
  if (nonEmptyLines.length === 0) {
    ctx.restore();
    return;
  }

  const lineHeights = fontSize * 1.28;
  const totalBlockH = nonEmptyLines.length * lineHeights + padY * 2;
  const lineWidths = nonEmptyLines.map(
    (l) => l.reduce((acc, item) => acc + item.w, 0) + Math.max(0, l.length - 1) * wordGap
  );
  const maxMeasuredW = Math.max(...lineWidths);
  const boxW = maxMeasuredW + padX * 2;
  const boxX = (width - boxW) * 0.5;

  const anchorY =
    position === "top"
      ? Math.max(height * 0.09, 28)
      : position === "center"
        ? (height - totalBlockH) * 0.5
        : height - totalBlockH - Math.max(height * 0.065, 24);

  // Dark frosted pill backdrop for broadcast readability on light/dark footage
  const radius = Math.min(18, Math.round(fontSize * 0.45));
  ctx.fillStyle = "rgba(9, 10, 15, 0.78)";
  ctx.beginPath();
  ctx.roundRect(boxX, anchorY, boxW, totalBlockH, radius);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = Math.max(1, fontSize * 0.04);
  ctx.stroke();

  nonEmptyLines.forEach((line, lineIdx) => {
    const lineW = lineWidths[lineIdx] ?? 0;
    let cursorX = (width - lineW) * 0.5;
    const centerY = anchorY + padY + lineIdx * lineHeights + lineHeights * 0.5;

    for (const item of line) {
      const isHighlighted = item.word.id === activeWordId;
      if (isHighlighted) {
        ctx.fillStyle = "rgba(99, 102, 241, 0.92)";
        ctx.beginPath();
        ctx.roundRect(
          cursorX - wordGap * 0.3,
          centerY - fontSize * 0.62,
          item.w + wordGap * 0.6,
          fontSize * 1.24,
          Math.max(5, radius * 0.45)
        );
        ctx.fill();
        ctx.fillStyle = "#ffffff";
      } else {
        ctx.fillStyle = "#e4e4e7";
      }
      ctx.fillText(item.word.text.trim(), cursorX, centerY);
      cursorX += item.w + wordGap;
    }
  });

  ctx.restore();
}
