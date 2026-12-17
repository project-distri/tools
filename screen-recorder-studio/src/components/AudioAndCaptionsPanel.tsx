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
import {
  resolveProjectMediaBlob,
  storeAuxiliaryMediaBlob,
} from "../storage/projectPersistence";
import { useProjectStore } from "../store/useProjectStore";
import {
  InspectorCard,
  SegmentedPill,
  TactileSlider,
  TactileSwitch,
} from "./ui/StudioControls";

interface AudioAndCaptionsPanelProps {
  mode: "audio" | "captions";
  onChangeMode?: (subMode: "audio" | "captions") => void;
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

/** Right-rail studio panel for audio mastering, voice enhancement, Pocket TTS synthesis, and ASR captions. */
export function AudioAndCaptionsPanel({
  mode,
  onChangeMode,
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
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to meter audio loudness.", "warning");
    } finally {
      setAnalyzingLufs(false);
    }
  };

  const handleImportMusicFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const expectedProjectId = project.id;
    try {
      let durationMs = Math.max(4000, totalDurationMs);
      if (typeof AudioContext !== "undefined") {
        const ctx = new AudioContext();
        try {
          const buf = await file.arrayBuffer();
          const decoded = await ctx.decodeAudioData(buf);
          durationMs = Math.max(500, Math.round(decoded.duration * 1000));
        } finally {
          await ctx.close().catch(() => undefined);
        }
      }
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      const storageKey = createProjectId("audsrc");
      const storageBackend = await storeAuxiliaryMediaBlob(storageKey, file);
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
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
    const expectedProjectId = project.id;
    setGeneratingTts(true);
    try {
      const result = await synthesizePocketTtsVoiceover(ttsScript, {
        voice: ttsVoice,
        speed: ttsSpeed,
        startAtMs: Math.round(playheadMs),
      });
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      const storageKey = createProjectId("tts");
      const storageBackend = await storeAuxiliaryMediaBlob(storageKey, result.wavBlob);
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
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
    const expectedProjectId = project.id;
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
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      const res = await transcribeAudioToCaptions(pcm, totalDurationMs, {
        engine: asrEngine,
        sampleRate,
        transcriptHint,
        onProgress: (p) => setAsrStatus(p.message),
      });
      if (useProjectStore.getState().project.id !== expectedProjectId) return;
      onCommitTimelineEdit((draft) => {
        draft.captionCues = res.cues;
      });
      setAsrStatus(
        `${res.cues.length} cues ready (Local VAD Aligner${res.hasCachedWeights ? " · cached weights ready" : ""})`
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
      <div className="space-y-3">
        {onChangeMode && (
          <SegmentedPill<"audio" | "captions">
            ariaLabel="Audio or Captions workflow"
            value={mode}
            onChange={onChangeMode}
            options={[
              { id: "audio", label: "Audio & Voice" },
              { id: "captions", label: "Captions & Cuts" },
            ]}
          />
        )}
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
        <InspectorCard
          title="Monitor &amp; Mastering"
          action={
            <button
              type="button"
              onClick={onToggleMuted}
              className="rs-btn-ghost py-1 text-[10.5px]"
              title={muted ? "Unmute monitor" : "Mute monitor"}
            >
              {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{muted ? "Muted" : `${Math.round(masterVolume * 100)}%`}</span>
            </button>
          }
        >
          <TactileSlider
            label="Volume"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : masterVolume}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val) => onChangeMasterVolume(val)}
          />

          <div className="space-y-2 pt-1">
            <TactileSwitch
              label="-16 LUFS Loudness Match"
              checked={appearance.audioNormalizeLufs}
              onChange={(checked) => onPatchAppearance({ audioNormalizeLufs: checked })}
            />
            <TactileSwitch
              label="Auto-Duck Music Under Speech"
              checked={appearance.audioDuckMusic}
              onChange={(checked) => onPatchAppearance({ audioDuckMusic: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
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
              -2 dBTP
            </span>
          </div>
          {lufsReport && (
            <div
              className="rs-well rounded-lg px-2.5 py-1.5 text-[10.5px] tabular-nums"
              style={{ color: "var(--rs-ink-2)" }}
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
        </InspectorCard>

        {/* 2. RNNoise & 5-Band Voice EQ */}
        <InspectorCard
          title="Voice Cleanup &amp; EQ"
          action={
            <TactileSwitch
              label=""
              checked={appearance.audioDenoiseEnabled}
              onChange={(checked) => onPatchAppearance({ audioDenoiseEnabled: checked })}
            />
          }
        >
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ["studio-clarity", "Studio Clarity"],
                ["broadcast-warmth", "Warmth"],
                ["de-boom", "De-Boom"],
                ["flat", "Flat"],
              ] as readonly [VoiceEqPreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onPatchAppearance({ audioEqPreset: id })}
                className="rounded-xl py-1.5 text-[10.5px] font-semibold transition"
                style={{
                  background:
                    appearance.audioEqPreset === id ? "var(--rs-grad-candy)" : "var(--rs-well)",
                  color:
                    appearance.audioEqPreset === id ? "#ffffff" : "var(--rs-ink-2)",
                  boxShadow:
                    appearance.audioEqPreset === id
                      ? "var(--rs-shadow-candy)"
                      : "var(--rs-shadow-well)",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pt-1">
            <div className="mb-1 text-[10.5px] font-semibold" style={{ color: "var(--rs-ink-3)" }}>
              De-Clicker
            </div>
            <SegmentedPill<DeclickStrength>
              ariaLabel="Declicker strength"
              value={appearance.audioDeclickStrength}
              onChange={(audioDeclickStrength) => onPatchAppearance({ audioDeclickStrength })}
              options={[
                { id: "off", label: "Off" },
                { id: "light", label: "Light" },
                { id: "strong", label: "Strong" },
              ]}
            />
          </div>
        </InspectorCard>

        {/* 3. Music Bed & Imported Audio Regions */}
        <InspectorCard
          title="Audio &amp; Music Tracks"
          action={
            <button
              type="button"
              onClick={() => audioImportRef.current?.click()}
              className="rs-btn-ghost py-1 text-[10.5px]"
            >
              <Upload size={11.5} />
              <span>Add Music</span>
            </button>
          }
        >
          {audioRegions.length === 0 ? (
            <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
              Import music tracks or generate Pocket TTS narration below. Pitch is preserved
              across clip speeds (0.25x–4x).
            </p>
          ) : (
            <div className="space-y-2">
              {audioRegions.map((reg) => (
                <div
                  key={reg.id}
                  className="rs-well space-y-1 rounded-xl p-2 text-[10.5px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1 font-semibold truncate">
                      {reg.kind === "music" ? <Music size={11} /> : <Mic size={11} />}
                      <span className="truncate">{reg.label}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteAudioRegion(reg.id)}
                      style={{ color: "var(--rs-ink-3)" }}
                      className="hover:text-rose-400"
                      title="Delete audio region"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <TactileSlider
                    label="Level"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={reg.gain}
                    formatValue={(v) => `${Math.round(v * 100)}%`}
                    onChange={(val, dragging) =>
                      onUpdateAudioRegion(reg.id, { gain: val }, dragging)
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </InspectorCard>

        {/* 4. Kyutai Pocket TTS No-Mic Voiceover */}
        <InspectorCard
          title="No-Mic Mode (Pocket TTS)"
          action={
            <span
              className="rounded-md px-1.5 py-0.5 text-[9.5px] font-bold"
              style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
            >
              100M CPU
            </span>
          }
        >
          <textarea
            rows={2}
            value={ttsScript}
            onChange={(e) => setTtsScript(e.target.value)}
            placeholder="Type narration script..."
            className="rs-well w-full resize-none rounded-xl px-2.5 py-2 text-[11px] outline-none"
            style={{ color: "var(--rs-ink)" }}
          />
          <SegmentedPill<PocketVoicePreset>
            ariaLabel="Pocket TTS voice preset"
            value={ttsVoice}
            onChange={setTtsVoice}
            options={Object.values(POCKET_VOICE_PRESETS).map((preset) => ({
              id: preset.id,
              label: preset.label.split(" ").pop() ?? preset.label,
            }))}
          />
          <TactileSlider
            label="Pace"
            min={0.8}
            max={1.35}
            step={0.05}
            value={ttsSpeed}
            formatValue={(v) => `${v.toFixed(2)}x`}
            onChange={(val) => setTtsSpeed(val)}
          />
          <TactileSwitch
            label="Also sync word captions"
            checked={ttsSyncCaptions}
            onChange={setTtsSyncCaptions}
          />
          <button
            type="button"
            disabled={generatingTts}
            onClick={() => void handleGeneratePocketTts()}
            className="rs-btn-primary w-full justify-center py-2 text-[11px]"
          >
            <Wand2 size={12} />
            <span>{generatingTts ? "Synthesizing..." : "Insert AI Voiceover Track"}</span>
          </button>
        </InspectorCard>
      </div>
    );
  }

  // Captions Inspector Tab
  return (
    <div className="space-y-3">
      {onChangeMode && (
        <SegmentedPill<"audio" | "captions">
          ariaLabel="Audio or Captions workflow"
          value={mode}
          onChange={onChangeMode}
          options={[
            { id: "audio", label: "Audio & Voice" },
            { id: "captions", label: "Captions & Cuts" },
          ]}
        />
      )}
      <InspectorCard
        title="Auto-Captions (Local ASR)"
        action={<Captions size={13} style={{ color: "var(--rs-accent-text)" }} />}
      >
        <SegmentedPill<AsrEngineId>
          ariaLabel="Speech model engine"
          value={asrEngine}
          onChange={setAsrEngine}
          options={[
            { id: "moonshine-tiny", label: "Moonshine Tiny" },
            { id: "whisper-tiny", label: "Whisper Tiny" },
          ]}
        />

        <textarea
          rows={2}
          value={transcriptHint}
          onChange={(e) => setTranscriptHint(e.target.value)}
          placeholder="Optional script/notes to align with speech timing..."
          className="rs-well w-full resize-none rounded-xl px-2.5 py-2 text-[10.5px] outline-none"
          style={{ color: "var(--rs-ink)" }}
        />

        <button
          type="button"
          disabled={transcribing}
          onClick={() => void handleGenerateAutoCaptions()}
          className="rs-btn-primary w-full justify-center py-2 text-[11px]"
        >
          <Sparkles size={12} />
          <span>{transcribing ? "Transcribing..." : "Generate Auto-Captions"}</span>
        </button>

        {asrStatus && (
          <div className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
            {asrStatus}
          </div>
        )}
      </InspectorCard>

      <InspectorCard title="Stage &amp; Export Subtitles">
        <TactileSwitch
          label="Burn Captions on Canvas"
          checked={appearance.burnCaptions}
          onChange={(checked) => onPatchAppearance({ burnCaptions: checked })}
        />

        <SegmentedPill<"top" | "center" | "bottom">
          ariaLabel="Caption vertical placement"
          value={appearance.captionPosition}
          onChange={(captionPosition) => onPatchAppearance({ captionPosition })}
          options={[
            { id: "top", label: "Top" },
            { id: "center", label: "Center" },
            { id: "bottom", label: "Bottom" },
          ]}
        />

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
      </InspectorCard>

      <InspectorCard
        title="Word-Cut Transcript"
        action={
          <span className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
            Seek / × cuts video
          </span>
        }
      >
        {captionCues.length === 0 ? (
          <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
            Generate captions or insert a Pocket TTS voiceover to unlock interactive word-level
            ripple editing.
          </p>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {captionCues.map((cue) => (
              <div
                key={cue.id}
                className="rs-well space-y-1 rounded-xl p-2"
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
                        className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px]"
                        style={{
                          background: active ? "var(--rs-accent)" : "var(--rs-surface)",
                          color: active ? "#fff" : "var(--rs-ink)",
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
      </InspectorCard>
    </div>
  );
}
