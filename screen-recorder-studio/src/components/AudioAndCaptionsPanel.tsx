/**
 * @module components/AudioAndCaptionsPanel
 *
 * Right-inspector panels for Audio Mastering (`RNNoise`, `-16 LUFS`, `-2 dBTP`, 5-band
 * Voice EQ, Music Bed import + `-10 dB` Speech Ducking, Kyutai Pocket TTS No-Mic Voiceover)
 * and Auto-Captions (`Moonshine / Whisper Tiny` lazy ASR, clickable/deletable word-cut
 * ripple editor, burned stage caption positioning, and `.SRT` / `.VTT` download).
 */
import {
  Captions,
  Download,
  Mic,
  Music,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  deleteWordAndRippleTimeline,
  exportCaptionsToSrt,
  exportCaptionsToVtt,
} from "../ai/captionRenderer";
import {
  extractMono16kAudioFromBlob,
  transcribeAudioToCaptions,
  type AsrEngineId,
} from "../ai/captionWorker";
import {
  POCKET_VOICE_PRESETS,
  synthesizePocketTtsVoiceover,
  type PocketVoicePreset,
} from "../ai/pocketTtsWorker";
import {
  computeNormalizationGainDb,
  measureIntegratedLufs,
} from "../audio/dsp/loudness";
import type { DeclickStrength, VoiceEqPreset } from "../audio/dsp/voiceEnhance";
import {
  createProjectId,
  type AudioRegion,
  type CanvasAppearance,
  type StudioMediaAsset,
  type StudioProject,
} from "../schema/project";
import { resolveProjectMediaBlob, storeAuxiliaryMediaBlob } from "../storage/projectPersistence";

interface AudioAndCaptionsPanelProps {
  mode: "audio" | "captions";
  project: StudioProject;
  playheadMs: number;
  totalDurationMs: number;
  primaryAsset: StudioMediaAsset | null;
  masterVolume: number;
  muted: boolean;
  onChangeMasterVolume: (vol: number) => void;
  onToggleMuted: () => void;
  onSeekPlayhead: (ms: number) => void;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, coalesce?: boolean) => void;
  onAddAudioAssetAndRegion: (asset: StudioMediaAsset, region: AudioRegion, extraCues?: StudioProject["timeline"]["captionCues"]) => void;
  onUpdateAudioRegion: (id: string, patch: Partial<AudioRegion>, coalesce?: boolean) => void;
  onDeleteAudioRegion: (id: string) => void;
  onCommitTimelineEdit: (
    mutator: (draft: StudioProject["timeline"]) => void,
    options?: { coalesce?: boolean }
  ) => void;
  onNotify: (message: string, tone?: "info" | "success" | "warning") => void;
}

function downloadTextFile(filename: string, contents: string, mime = "text/plain;charset=utf-8"): void {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AudioAndCaptionsPanel({
  mode,
  project,
  playheadMs,
  totalDurationMs,
  primaryAsset,
  masterVolume,
  muted,
  onChangeMasterVolume,
  onToggleMuted,
  onSeekPlayhead,
  onPatchAppearance,
  onAddAudioAssetAndRegion,
  onUpdateAudioRegion,
  onDeleteAudioRegion,
  onCommitTimelineEdit,
  onNotify,
}: AudioAndCaptionsPanelProps) {
  const audioImportRef = useRef<HTMLInputElement>(null);

  // Audio DSP & Pocket TTS local panel state
  const [lufsReport, setLufsReport] = useState<{ inputLufs: number; makeupDb: number } | null>(null);
  const [analyzingLufs, setAnalyzingLufs] = useState(false);
  const [ttsScript, setTtsScript] = useState(
    "Here is how our app turns raw captures into studio demos completely offline in your browser."
  );
  const [ttsVoice, setTtsVoice] = useState<PocketVoicePreset>("founder-neutral");
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [ttsSyncCaptions, setTtsSyncCaptions] = useState(true);
  const [generatingTts, setGeneratingTts] = useState(false);

  // Captions ASR local panel state
  const [asrEngine, setAsrEngine] = useState<AsrEngineId>("moonshine-tiny");
  const [transcriptHint, setTranscriptHint] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [asrStatus, setAsrStatus] = useState<string | null>(null);

  const appearance = project.timeline.appearance;
  const audioRegions = project.timeline.audioRegions;
  const captionCues = project.timeline.captionCues;

  const handleAnalyzeLufs = async () => {
    if (!primaryAsset) {
      onNotify("Record or import a clip first to meter its integrated LUFS.", "warning");
      return;
    }
    setAnalyzingLufs(true);
    try {
      const blob = await resolveProjectMediaBlob(primaryAsset);
      if (!blob) {
        onNotify("Unable to access primary media blob.", "warning");
        return;
      }
      const decoded = await extractMono16kAudioFromBlob(blob);
      if (!decoded) {
        onNotify("No audio track found in the active clip.", "info");
        return;
      }
      const inputLufs = measureIntegratedLufs([decoded.samples], decoded.sampleRate);
      const makeupDb = computeNormalizationGainDb(inputLufs);
      setLufsReport({ inputLufs, makeupDb });
      onNotify(
        Number.isFinite(inputLufs)
          ? `Measured ${inputLufs.toFixed(1)} LUFS (${makeupDb >= 0 ? "+" : ""}${makeupDb.toFixed(1)} dB to -16 LUFS)`
          : "Track is mostly silent (< -70 LUFS).",
        "success"
      );
    } finally {
      setAnalyzingLufs(false);
    }
  };

  const handleImportMusicFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      let durationMs = Math.max(4000, totalDurationMs);
      if (typeof AudioContext !== "undefined") {
        try {
          const buf = await file.arrayBuffer();
          const ctx = new AudioContext();
          const decoded = await ctx.decodeAudioData(buf);
          durationMs = Math.max(500, Math.round(decoded.duration * 1000));
          await ctx.close().catch(() => undefined);
        } catch {
          // Fall back to default clip duration if metadata decode fails
        }
      }
      const storageKey = createProjectId("audsrc");
      const storageBackend = await storeAuxiliaryMediaBlob(storageKey, file);
      const assetId = createProjectId("asset");
      const asset: StudioMediaAsset = {
        id: assetId,
        name: file.name,
        kind: "audio",
        mimeType: file.type || "audio/mpeg",
        storageBackend,
        storageKey,
        sizeBytes: file.size,
        durationMs,
        width: 0,
        height: 0,
        fps: 0,
        createdAt: Date.now(),
      };
      const startMs = Math.max(0, Math.round(playheadMs));
      const region: AudioRegion = {
        id: createProjectId("aud"),
        assetId,
        label: file.name.replace(/\.[^.]+$/, ""),
        kind: "music",
        startMs,
        endMs: startMs + durationMs,
        sourceStartMs: 0,
        gain: 0.45,
        fadeInMs: 250,
        fadeOutMs: 600,
        duckUnderSpeech: true,
      };
      onAddAudioAssetAndRegion(asset, region);
      onNotify(`Added music bed "${region.label}" at ${(startMs / 1000).toFixed(1)}s`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Music import failed", "warning");
    }
  };

  const handleGeneratePocketTts = async () => {
    if (!ttsScript.trim()) {
      onNotify("Enter voiceover script text first.", "warning");
      return;
    }
    setGeneratingTts(true);
    try {
      const result = await synthesizePocketTtsVoiceover(ttsScript, {
        voice: ttsVoice,
        speed: ttsSpeed,
        startAtMs: Math.round(playheadMs),
      });
      const storageKey = createProjectId("tts");
      const storageBackend = await storeAuxiliaryMediaBlob(storageKey, result.wavBlob);
      const { asset, region } = result.buildRegionAndAsset(storageKey, storageBackend);
      onAddAudioAssetAndRegion(asset, region, ttsSyncCaptions ? result.wordCues : undefined);
      onNotify(
        `Inserted Pocket TTS voiceover (${(result.durationMs / 1000).toFixed(1)}s, ${result.modelSource})`,
        "success"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Pocket TTS failed", "warning");
    } finally {
      setGeneratingTts(false);
    }
  };

  const handleGenerateAutoCaptions = async () => {
    setTranscribing(true);
    try {
      let pcm = new Float32Array(0);
      let sampleRate = 16000;
      if (primaryAsset) {
        const blob = await resolveProjectMediaBlob(primaryAsset);
        if (blob) {
          const decoded = await extractMono16kAudioFromBlob(blob);
          if (decoded) {
            pcm = new Float32Array(decoded.samples);
            sampleRate = decoded.sampleRate;
          }
        }
      }
      const res = await transcribeAudioToCaptions(pcm, totalDurationMs, {
        engine: asrEngine,
        sampleRate,
        transcriptHint,
        onProgress: (p) => setAsrStatus(p.message),
      });
      onCommitTimelineEdit((draft) => {
        draft.captionCues = res.cues;
      });
      setAsrStatus(
        `${res.cues.length} cues ready (${res.modelSource === "cached-onnx" ? "Cached ONNX" : "Local VAD Aligner"})`
      );
      onNotify(`Generated ${res.cues.length} timed captions on timeline.`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Caption generation failed", "warning");
    } finally {
      setTranscribing(false);
    }
  };

  if (mode === "audio") {
    return (
      <div className="space-y-2.5">
        <input
          ref={audioImportRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            void handleImportMusicFile(e.target.files);
            e.target.value = "";
          }}
        />

        {/* 1. Master Preview Volume & Broadcast Loudness */}
        <div className="rs-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Monitor &amp; Broadcast Mastering</span>
            <button
              type="button"
              onClick={onToggleMuted}
              className="rs-btn-ghost py-1 text-[10.5px]"
              title={muted ? "Unmute monitor" : "Mute monitor"}
            >
              {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{muted ? "Muted" : `${Math.round(masterVolume * 100)}%`}</span>
            </button>
          </div>

          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : masterVolume}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            className="w-full accent-indigo-500"
          />

          <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-[11px]">
            <label
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5"
              style={{ background: "var(--rs-surface)", border: "1px solid var(--rs-border)" }}
            >
              <span>-16 LUFS</span>
              <input
                type="checkbox"
                checked={appearance.audioNormalizeLufs}
                onChange={(e) => onPatchAppearance({ audioNormalizeLufs: e.target.checked })}
                className="accent-indigo-500"
              />
            </label>
            <label
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5"
              style={{ background: "var(--rs-surface)", border: "1px solid var(--rs-border)" }}
            >
              <span>Duck Music</span>
              <input
                type="checkbox"
                checked={appearance.audioDuckMusic}
                onChange={(e) => onPatchAppearance({ audioDuckMusic: e.target.checked })}
                className="accent-indigo-500"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              disabled={analyzingLufs}
              onClick={() => void handleAnalyzeLufs()}
              className="rs-btn-ghost flex-1 justify-center py-1 text-[10.5px]"
            >
              <Sparkles size={12} />
              <span>{analyzingLufs ? "Metering..." : "Meter BS.1770 LUFS"}</span>
            </button>
            <span className="text-[10px] tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
              -2 dBTP • 240-samp joins
            </span>
          </div>
          {lufsReport && (
            <div
              className="rounded-lg px-2.5 py-1.5 text-[10.5px] tabular-nums"
              style={{ background: "var(--rs-surface)", color: "var(--rs-ink-2)" }}
            >
              Input:{" "}
              <strong>
                {Number.isFinite(lufsReport.inputLufs)
                  ? `${lufsReport.inputLufs.toFixed(1)} LUFS`
                  : "Silent"}
              </strong>{" "}
              • Makeup:{" "}
              <strong>
                {lufsReport.makeupDb >= 0 ? "+" : ""}
                {lufsReport.makeupDb.toFixed(1)} dB
              </strong>
            </div>
          )}
        </div>

        {/* 2. RNNoise & 5-Band Voice EQ */}
        <div className="rs-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Voice Cleanup &amp; Tone EQ</span>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={appearance.audioDenoiseEnabled}
                onChange={(e) => onPatchAppearance({ audioDenoiseEnabled: e.target.checked })}
                className="accent-indigo-500"
              />
              <span>RNNoise</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ["studio-clarity", "Studio Clarity"],
                ["broadcast-warmth", "Broadcast Warmth"],
                ["de-boom", "De-Boom"],
                ["flat", "Bypass EQ"],
              ] as readonly [VoiceEqPreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onPatchAppearance({ audioEqPreset: id })}
                className="rounded-lg py-1.5 text-[10.5px] font-medium"
                style={{
                  background:
                    appearance.audioEqPreset === id ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                  color:
                    appearance.audioEqPreset === id ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                  border: `1px solid ${
                    appearance.audioEqPreset === id ? "var(--rs-accent-border)" : "var(--rs-border)"
                  }`,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span style={{ color: "var(--rs-ink-3)" }}>De-clicker:</span>
            <div className="flex gap-1">
              {(["off", "light", "strong"] as DeclickStrength[]).map((strength) => (
                <button
                  key={strength}
                  type="button"
                  onClick={() => onPatchAppearance({ audioDeclickStrength: strength })}
                  className="rounded-md px-2 py-0.5 capitalize"
                  style={{
                    background:
                      appearance.audioDeclickStrength === strength
                        ? "var(--rs-accent)"
                        : "var(--rs-surface)",
                    color:
                      appearance.audioDeclickStrength === strength ? "#fff" : "var(--rs-ink-2)",
                    border: "1px solid var(--rs-border)",
                  }}
                >
                  {strength}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Music Bed & Imported Audio Regions */}
        <div className="rs-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Audio &amp; Music Tracks</span>
            <button
              type="button"
              onClick={() => audioImportRef.current?.click()}
              className="rs-btn-ghost py-1 text-[10.5px]"
            >
              <Upload size={11.5} />
              <span>Add Music</span>
            </button>
          </div>

          {audioRegions.length === 0 ? (
            <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
              Import background music or generate Pocket TTS narration below. Pitch is preserved
              on speed changes (0.25x–4x).
            </p>
          ) : (
            <div className="space-y-1.5">
              {audioRegions.map((reg) => (
                <div
                  key={reg.id}
                  className="space-y-1.5 rounded-lg p-2 text-[10.5px]"
                  style={{ background: "var(--rs-surface)", border: "1px solid var(--rs-border)" }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1 font-semibold truncate">
                      {reg.kind === "music" ? <Music size={11} /> : <Mic size={11} />}
                      <span className="truncate">{reg.label}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteAudioRegion(reg.id)}
                      className="text-zinc-400 hover:text-rose-400"
                      title="Delete audio region"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-8 tabular-nums">{Math.round(reg.gain * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={reg.gain}
                      onChange={(e) =>
                        onUpdateAudioRegion(reg.id, { gain: Number(e.target.value) }, true)
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. Kyutai Pocket TTS No-Mic Voiceover */}
        <div className="rs-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">No-Mic Mode (Pocket TTS)</span>
            <span
              className="rounded px-1.5 py-0.5 text-[9.5px] font-medium"
              style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
            >
              100M CPU
            </span>
          </div>
          <textarea
            rows={2}
            value={ttsScript}
            onChange={(e) => setTtsScript(e.target.value)}
            placeholder="Type narration script..."
            className="w-full resize-none rounded-lg px-2.5 py-1.5 text-[11px]"
            style={{
              background: "var(--rs-surface)",
              color: "var(--rs-ink-1)",
              border: "1px solid var(--rs-border)",
            }}
          />
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(POCKET_VOICE_PRESETS) as PocketVoicePreset[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTtsVoice(key)}
                className="rounded-lg py-1 text-[10px] font-medium"
                style={{
                  background: ttsVoice === key ? "var(--rs-accent)" : "var(--rs-surface)",
                  color: ttsVoice === key ? "#fff" : "var(--rs-ink-2)",
                  border: "1px solid var(--rs-border)",
                }}
              >
                {POCKET_VOICE_PRESETS[key].label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span>Speed: {ttsSpeed.toFixed(2)}x</span>
            <input
              type="range"
              min={0.8}
              max={1.35}
              step={0.05}
              value={ttsSpeed}
              onChange={(e) => setTtsSpeed(Number(e.target.value))}
              className="w-28 accent-indigo-500"
            />
          </div>
          <label className="flex cursor-pointer items-center justify-between text-[10.5px]">
            <span>Also sync word captions</span>
            <input
              type="checkbox"
              checked={ttsSyncCaptions}
              onChange={(e) => setTtsSyncCaptions(e.target.checked)}
              className="accent-indigo-500"
            />
          </label>
          <button
            type="button"
            disabled={generatingTts}
            onClick={() => void handleGeneratePocketTts()}
            className="rs-btn-primary w-full justify-center py-1.5 text-[11px]"
          >
            <Wand2 size={12} />
            <span>{generatingTts ? "Synthesizing..." : "Insert AI Voiceover Track"}</span>
          </button>
        </div>
      </div>
    );
  }

  // Captions Inspector Tab
  return (
    <div className="space-y-2.5">
      {/* 1. Auto-Captions Generator */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Auto-Captions (Local ASR)</span>
          <Captions size={13} style={{ color: "var(--rs-accent-text)" }} />
        </div>

        <div className="grid grid-cols-2 gap-1">
          {(
            [
              ["moonshine-tiny", "Moonshine Tiny"],
              ["whisper-tiny", "Whisper Tiny"],
            ] as readonly [AsrEngineId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAsrEngine(id)}
              className="rounded-lg py-1.5 text-[10.5px] font-medium"
              style={{
                background: asrEngine === id ? "var(--rs-accent-soft)" : "var(--rs-surface)",
                color: asrEngine === id ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                border: `1px solid ${
                  asrEngine === id ? "var(--rs-accent-border)" : "var(--rs-border)"
                }`,
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          value={transcriptHint}
          onChange={(e) => setTranscriptHint(e.target.value)}
          placeholder="Optional script/notes to force-align with speech timing..."
          className="w-full resize-none rounded-lg px-2.5 py-1.5 text-[10.5px]"
          style={{
            background: "var(--rs-surface)",
            color: "var(--rs-ink-1)",
            border: "1px solid var(--rs-border)",
          }}
        />

        <button
          type="button"
          disabled={transcribing}
          onClick={() => void handleGenerateAutoCaptions()}
          className="rs-btn-primary w-full justify-center py-1.5 text-[11px]"
        >
          <Sparkles size={12} />
          <span>{transcribing ? "Transcribing..." : "Generate Auto-Captions"}</span>
        </button>

        {asrStatus && (
          <div className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
            {asrStatus}
          </div>
        )}
      </div>

      {/* 2. Stage Caption Display & Subtitle Exports */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold">Stage &amp; Export Subtitles</span>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={appearance.burnCaptions}
              onChange={(e) => onPatchAppearance({ burnCaptions: e.target.checked })}
              className="accent-indigo-500"
            />
            <span>Burn On</span>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(["top", "center", "bottom"] as const).map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => onPatchAppearance({ captionPosition: pos })}
              className="rounded-lg py-1 text-[10.5px] font-medium capitalize"
              style={{
                background:
                  appearance.captionPosition === pos ? "var(--rs-accent)" : "var(--rs-surface)",
                color: appearance.captionPosition === pos ? "#fff" : "var(--rs-ink-2)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {pos}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            disabled={captionCues.length === 0}
            onClick={() => {
              downloadTextFile("captions.srt", exportCaptionsToSrt(captionCues));
              onNotify("Exported subtitles as captions.srt", "success");
            }}
            className="rs-btn-ghost justify-center py-1 text-[10.5px]"
          >
            <Download size={11.5} />
            <span>Download .SRT</span>
          </button>
          <button
            type="button"
            disabled={captionCues.length === 0}
            onClick={() => {
              downloadTextFile("captions.vtt", exportCaptionsToVtt(captionCues), "text/vtt;charset=utf-8");
              onNotify("Exported subtitles as captions.vtt", "success");
            }}
            className="rs-btn-ghost justify-center py-1 text-[10.5px]"
          >
            <Download size={11.5} />
            <span>Download .VTT</span>
          </button>
        </div>
      </div>

      {/* 3. Word-Cut Interactive Transcript */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Word-Cut Transcript</span>
          <span className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
            Click word to seek • × cuts clip
          </span>
        </div>

        {captionCues.length === 0 ? (
          <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
            Generate captions or add a Pocket TTS track to unlock interactive word-level ripple
            editing.
          </p>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {captionCues.map((cue) => (
              <div
                key={cue.id}
                className="rounded-lg p-2 space-y-1"
                style={{ background: "var(--rs-surface)", border: "1px solid var(--rs-border)" }}
              >
                <div className="flex items-center justify-between text-[9.5px] tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
                  <span>
                    {(cue.startMs / 1000).toFixed(2)}s – {(cue.endMs / 1000).toFixed(2)}s
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {cue.words.map((word) => {
                    const active = playheadMs >= word.startMs && playheadMs <= word.endMs;
                    return (
                      <span
                        key={word.id}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px]"
                        style={{
                          background: active ? "var(--rs-accent)" : "rgba(255,255,255,0.06)",
                          color: active ? "#fff" : "var(--rs-ink-1)",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onSeekPlayhead(word.startMs)}
                          className="cursor-pointer hover:underline"
                          title={`Jump to ${(word.startMs / 1000).toFixed(2)}s`}
                        >
                          {word.text}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            let removed = false;
                            onCommitTimelineEdit((draft) => {
                              removed = deleteWordAndRippleTimeline(draft, word.id);
                            });
                            if (removed) {
                              onNotify(`Cut "${word.text}" & rippled timeline (Ctrl+Z to undo)`, "info");
                            }
                          }}
                          title={`Cut word "${word.text}" from timeline`}
                          className="ml-0.5 opacity-60 hover:text-rose-300 hover:opacity-100"
                        >
                          <Scissors size={9} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
