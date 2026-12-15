/**
 * @file Left-Rail Keyframe Motion & Video Trim Inspector (`MotionInspector.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Hosts the Motion Studio controls inside `LeftRailContent` whenever `mode === "motion"`:
 *   screen-recording import/trim/audio controls, preset entrance/loop animations,
 *   duration/intensity/focus/easing/loop configuration, Draw-On annotation reveal toggle,
 *   and client-side GIF89a / WebCodecs MP4 / WebM video exporter.
 *
 * Architectural Pipeline Position:
 *   Reads preset definitions (`listMotionPresets`, `createAnimation`), timeline estimates
 *   (`planAnimation`, `estimateAnimationBytes`), and WebCodecs capability detection
 *   (`supportsVideoEncoding`) from `engine/animation/*`, plus video trim math from
 *   `engine/video/clip`. Dispatches animation/clip edits to `useStudioStore`.
 *
 * Invariants & Browser Compatibility:
 *   - Periodic presets (`periodic: true`, e.g., orbit/float/sweep) lock easing and
 *     loop style because they cycle analytically across `[0..duration)`.
 *   - `still` preset hides animation timing controls and binds duration to the trimmed clip.
 *   - `mp4` and `webm` export buttons disable cleanly when WebCodecs (`VideoEncoder`)
 *     is unavailable, while client-side `gif` encoding remains universally enabled.
 *   - `handleExport` pauses Stage RAF playback (`setMotionPlaying(false)`) prior to
 *     frame-by-frame offscreen encoding to avoid contention.
 *
 * Primary Exports:
 *   - `MotionInspector`: Motion & video export inspector panel.
 */
import { Download, Film, Pause, Play, Scissors, Sparkles, Upload, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";
import {
  type AnimationFormat,
  type AnimationQuality,
  estimateAnimationBytes,
  exportAnimation,
  planAnimation,
} from "../../engine/animation/export";
import { listMotionPresets } from "../../engine/animation/presets";
import { createAnimation } from "../../engine/animation/timeline";
import { supportsVideoEncoding } from "../../engine/animation/video";
import { triggerBlobDownload } from "../../engine/export/export";
import { ACCEPTED_VIDEO_MIME } from "../../engine/input/input";
import {
  clipLength,
  formatClipTime,
  sceneClip,
  trimClip,
} from "../../engine/video/clip";
import type { MotionEasing, MotionLoop } from "../../engine/scene/types";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { openFilesPicker } from "./EmptyState";
import { CandySlider } from "../ui/Controls";

/** Formats an estimated byte count into a compact human-readable `~KB` or `~MB` badge. */
function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `~${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `~${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Left-rail inspector for configuring motion presets, screen-recording trims,
 * and exporting animated GIF, MP4, or WebM assets.
 */
export function MotionInspector() {
  const scene = useStudioStore((s) => s.scene);
  const motionPlaying = useStudioStore((s) => s.motionPlaying);
  const setMotionPlaying = useStudioStore((s) => s.setMotionPlaying);
  const updateAnimation = useStudioStore((s) => s.updateAnimation);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const importFiles = useStudioStore((s) => s.importFiles);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [format, setFormat] = useState<AnimationFormat>("gif");
  const [quality, setQuality] = useState<AnimationQuality>("balanced");
  const [exportScale, setExportScale] = useState<1 | 2>(1);
  const [progress, setProgress] = useState<string | null>(null);

  const presets = listMotionPresets();
  const anim = scene.animation ?? createAnimation("reveal");
  const activePreset = presets.find((p) => p.id === anim.preset) ?? presets[0]!;
  const clip = sceneClip(scene);
  const videoAccept = [...ACCEPTED_VIDEO_MIME, ".mov", ".mp4", ".webm"].join(",");
  const assets = getEngineAssetResolver();
  const plan = planAnimation(
    { ...scene, animation: anim },
    assets,
    { format, scale: exportScale },
  );
  const estBytes = estimateAnimationBytes(plan, format, quality);
  const canVideo = supportsVideoEncoding();

  /**
   * Pauses live Stage preview, renders every planned animation frame through `exportAnimation`,
   * and triggers a browser file download on completion.
   */
  const handleExport = async () => {
    if (progress) return;
    setMotionPlaying(false);
    setProgress("Preparing timeline…");
    try {
      const res = await exportAnimation({ ...scene, animation: anim }, assets, {
        format,
        scale: exportScale,
        quality,
        onProgress: (stage, d, total) => {
          const verb =
            stage === "palette"
              ? "Palette"
              : stage === "finishing"
                ? "Encoding"
                : "Rendering";
          setProgress(`${verb} ${Math.min(total, d)}/${total}`);
        },
      });
      const safeName = (scene.meta.name || "motion").replace(/[^a-z0-9-_]+/gi, "-");
      triggerBlobDownload(res.blob, `${safeName}-${anim.preset}.${format}`);
      pushToast(`Exported ${res.width}×${res.height} ${res.codec}`, "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Motion export failed.", "danger");
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <Film className="h-3.5 w-3.5 text-indigo-500" />
          Motion Timeline
        </div>

        <button
          type="button"
          onClick={() => setMotionPlaying(!motionPlaying)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            motionPlaying
              ? "bg-indigo-600 text-white shadow-sm"
              : "border border-zinc-200 bg-white text-zinc-800 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          }`}
        >
          {motionPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          {motionPlaying ? "Pause Preview" : "Preview Loop"}
        </button>
      </div>

      {/* Screen Recording Upload & Non-Destructive Trim */}
      {clip ? (
        <div
          className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50"
          data-testid="video-trim-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
              <Scissors className="h-3.5 w-3.5 text-indigo-500" />
              Video Trim · {formatClipTime(clipLength(clip))}
            </span>
            <button
              type="button"
              onClick={() => openFilesPicker((files) => void importFiles(files), videoAccept)}
              className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Replace Video
            </button>
          </div>
          <CandySlider
            label="Trim In"
            value={Math.round(clip.start * 10) / 10}
            min={0}
            max={Math.max(0.1, Math.round((clip.end - 0.2) * 10) / 10)}
            step={0.1}
            unit="s"
            onChange={(v) =>
              setSceneField(["content", "clip"], trimClip(clip, { start: v }), {
                coalesce: "video:trim",
              })
            }
          />
          <CandySlider
            label="Trim Out"
            value={Math.round(clip.end * 10) / 10}
            min={Math.min(clip.duration, Math.round((clip.start + 0.2) * 10) / 10)}
            max={Math.max(0.2, Math.round(clip.duration * 10) / 10)}
            step={0.1}
            unit="s"
            onChange={(v) =>
              setSceneField(["content", "clip"], trimClip(clip, { end: v }), {
                coalesce: "video:trim",
              })
            }
          />
          {clip.audio && (
            <button
              type="button"
              onClick={() => setSceneField(["content", "clip", "muted"], !clip.muted)}
              className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              <span className="inline-flex items-center gap-1.5">
                {clip.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {clip.muted ? "Audio Muted" : "Include Audio in MP4/WebM"}
              </span>
              <span>{clip.muted ? "Muted" : "On"}</span>
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => openFilesPicker((files) => void importFiles(files), videoAccept)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-300 bg-white/70 px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-200"
        >
          <Upload className="h-3.5 w-3.5" />
          Import Screen Recording (.mp4 / .mov / .webm)
        </button>
      )}

      {/* Motion Preset Grid */}
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map((p) => {
          const on = anim.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                updateAnimation(createAnimation(p.id, { fps: anim.fps, intensity: anim.intensity }));
                if (!motionPlaying) setMotionPlaying(true);
              }}
              title={p.description}
              className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition ${
                on
                  ? "border-indigo-500 bg-indigo-50/60 text-indigo-900 ring-1 ring-indigo-500/25 dark:border-indigo-600 dark:bg-indigo-950/35 dark:text-indigo-200"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <span className="text-xs font-semibold">{p.label}</span>
              <span className="line-clamp-1 text-[10px] opacity-75">{p.description}</span>
            </button>
          );
        })}
      </div>

      {/* Timing & Easing Controls */}
      {anim.preset === "still" ? (
        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
          Timeline locked to trimmed recording length. Pick another motion preset to animate the card entrance.
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          <CandySlider
            label={clip ? "Intro Motion Duration" : "Duration"}
            value={anim.duration}
            min={1}
            max={10}
            step={0.5}
            unit="s"
            onChange={(v) => updateAnimation({ ...anim, duration: v }, "motion:dur")}
          />
          <CandySlider
            label="Intensity"
            value={anim.intensity}
            min={0.3}
            max={1.6}
            step={0.1}
            unit="×"
            onChange={(v) => updateAnimation({ ...anim, intensity: v }, "motion:int")}
          />

          {anim.preset === "focus" && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <CandySlider
                label="Focus X"
                value={Math.round(anim.focusX * 100)}
                min={10}
                max={90}
                step={2}
                unit="%"
                onChange={(v) => updateAnimation({ ...anim, focusX: v / 100 }, "motion:fx")}
              />
              <CandySlider
                label="Focus Y"
                value={Math.round(anim.focusY * 100)}
                min={10}
                max={90}
                step={2}
                unit="%"
                onChange={(v) => updateAnimation({ ...anim, focusY: v / 100 }, "motion:fy")}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-zinc-500">Easing</span>
              <select
                value={anim.easing}
                disabled={activePreset.periodic}
                onChange={(e) =>
                  updateAnimation({ ...anim, easing: e.target.value as MotionEasing })
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900 disabled:opacity-50"
              >
                {(["smooth", "snappy", "gentle", "bounce", "linear"] as const).map((ez) => (
                  <option key={ez} value={ez}>
                    {ez[0]!.toUpperCase() + ez.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <span className="text-[10px] font-medium text-zinc-500">Loop Style</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
                {(["once", "boomerang"] as const).map((lp: MotionLoop) => (
                  <button
                    key={lp}
                    type="button"
                    disabled={activePreset.periodic}
                    onClick={() => updateAnimation({ ...anim, loop: lp })}
                    className={`rounded-md py-1 text-[10px] font-semibold capitalize disabled:opacity-50 ${
                      anim.loop === lp
                        ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                        : "text-zinc-500"
                    }`}
                  >
                    {lp === "once" ? "Once" : "Boomerang"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => updateAnimation({ ...anim, annotations: !anim.annotations })}
            className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
              anim.annotations
                ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Draw-On Annotation Reveal
            </span>
            <span>{anim.annotations ? "On" : "Off"}</span>
          </button>
        </div>
      )}

      {/* Video / GIF Export Builder */}
      <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between gap-2">
          <div className="grid flex-1 grid-cols-3 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
            {(["gif", "mp4", "webm"] as const).map((fmt) => {
              const disabled = fmt !== "gif" && !canVideo;
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={disabled}
                  title={disabled ? "Requires WebCodecs-capable browser" : fmt.toUpperCase()}
                  onClick={() => setFormat(fmt)}
                  className={`rounded-md py-1 text-[10px] font-semibold uppercase disabled:opacity-40 ${
                    format === fmt
                      ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                      : "text-zinc-500"
                  }`}
                >
                  {fmt}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
            {([1, 2] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setExportScale(sc)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold ${
                  exportScale === sc
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                    : "text-zinc-500"
                }`}
              >
                {sc}×
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
          {(["small", "balanced", "best"] as const).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setQuality(q)}
              className={`rounded-md py-1 text-[10px] font-semibold capitalize ${
                quality === q
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                  : "text-zinc-500"
              }`}
            >
              {q}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
          <span>
            {plan.width}×{plan.height} · {plan.fps} fps · {plan.frames} frames
          </span>
          <span className="font-mono font-semibold">{formatBytes(estBytes)}</span>
        </div>

        <button
          type="button"
          disabled={Boolean(progress)}
          onClick={() => void handleExport()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" />
          {progress ?? `Export ${format.toUpperCase()}`}
        </button>
      </div>
    </div>
  );
}
