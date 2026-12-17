/**
 * @module export/stemsExporter
 *
 * Packages an uncomposited multi-track raw stems ZIP archive via `fflate` (`level: 0`
 * zero-compression store for binary video/audio assets so multi-hundred-MB recordings pack
 * fast without inflating JS RAM, paired with compressed project JSON, SRT/VTT subtitles,
 * and Markdown timestamp notes).
 */
import { strToU8, zipSync, type Zippable } from "fflate";
import { exportCaptionsToSrt, exportCaptionsToVtt } from "../ai/captionRenderer";
import type { StudioProject } from "../schema/project";
import { resolveProjectMediaBlob } from "../storage/projectPersistence";

export interface StemsExportResult {
  blob: Blob;
  bytes: Uint8Array;
  fileCount: number;
  includedFiles: string[];
}

function safeFilename(name: string, fallback: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

/**
 * Exports raw project JSON, formatted subtitle tracks (.srt / .vtt), timestamped
 * notes (.md), and uncomposited original media stems (`screen`, `webcam`, `audio`, `tts`)
 * into a single `.zip` Blob.
 */
export async function exportRawStemsZip(
  project: StudioProject,
  onProgress?: (fraction: number, status: string) => void
): Promise<StemsExportResult> {
  const entries: Zippable = {};
  const includedFiles: string[] = [];

  onProgress?.(0.1, "Serializing project timeline metadata...");
  const jsonName = "project.studio.json";
  entries[jsonName] = [strToU8(JSON.stringify(project, null, 2)), { level: 6 }];
  includedFiles.push(jsonName);

  if (project.timeline.captionCues.length > 0) {
    const srt = exportCaptionsToSrt(project.timeline.captionCues);
    const vtt = exportCaptionsToVtt(project.timeline.captionCues);
    entries["captions.srt"] = [strToU8(srt), { level: 6 }];
    entries["captions.vtt"] = [strToU8(vtt), { level: 6 }];
    includedFiles.push("captions.srt", "captions.vtt");
  }

  if (project.timeline.notes.length > 0) {
    const md = project.timeline.notes
      .slice()
      .sort((a, b) => a.timestampMs - b.timestampMs)
      .map((n) => `## @ ${(n.timestampMs / 1000).toFixed(2)}s\n\n${n.markdown.trim()}`)
      .join("\n\n---\n\n");
    entries["notes.md"] = [strToU8(md), { level: 6 }];
    includedFiles.push("notes.md");
  }

  const totalAssets = project.assets.length;
  for (let i = 0; i < totalAssets; i++) {
    const asset = project.assets[i]!;
    onProgress?.(
      0.2 + 0.65 * (i / Math.max(1, totalAssets)),
      `Bundling stem ${i + 1}/${totalAssets}: ${asset.name}...`
    );
    const blob = await resolveProjectMediaBlob(asset);
    if (!blob) continue;

    const ab = await blob.arrayBuffer();
    const stemPath = `stems/${asset.kind}-${safeFilename(asset.name, `${asset.id}.bin`)}`;
    // Level 0 avoids burning CPU compressing already compressed WebM/MP4/PNG payloads.
    entries[stemPath] = [new Uint8Array(ab), { level: 0 }];
    includedFiles.push(stemPath);
  }

  onProgress?.(0.9, "Writing ZIP central directory...");
  const zipped = zipSync(entries);
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);

  onProgress?.(1, `Raw stems bundle ready (${includedFiles.length} files)`);

  return {
    blob: new Blob([copy], { type: "application/zip" }),
    bytes: copy,
    fileCount: includedFiles.length,
    includedFiles,
  };
}
