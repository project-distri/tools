/**
 * @module video.worker
 * Deterministic Offline Motion Animator & MP4 / WebM / GIF Exporter.
 *
 * Architectural Role:
 * - Powers both real-time motion keyframe evaluation (`computeMotionFrameTransform`) used by
 *   `MotionTimeline.tsx` AND offline frame-by-frame video/GIF rendering (`exportMotionVideoOrGif`).
 * - Stepping offline frame timestamps (`timestamp = i * frameDurationUs`) completely avoids
 *   dropped frames or variable timing jitter inherent to `canvas.captureStream() + MediaRecorder`.
 * - MP4 / WebM use browser WebCodecs (`VideoEncoder` + `VideoFrame`) muxed cleanly in-memory
 *   via `mediabunny`; GIF uses quantized `rgb565` palettes via `gifenc`.
 */
import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from 'mediabunny';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import type {
  MotionEasingId,
  MotionLoopMode,
  MotionPresetId,
  StudioDocumentState,
  VideoMotionState,
} from '../types/studio';
import { renderScene, type LoadedAssetEntry } from '../engine/renderer2d';
import { renderWebglTiltedQuad } from '../engine/webglTilt';

/** Evaluates normalized easing profile `t -> u` matching ShotCandy smooth/snappy/gentle/bounce feels. */
export function applyMotionEasing(t: number, easing: MotionEasingId = 'smooth'): number {
  const x = Math.max(0, Math.min(1, t));
  if (easing === 'snappy') return 1 - Math.pow(1 - x, 3);
  if (easing === 'gentle') return -(Math.cos(Math.PI * x) - 1) / 2;
  if (easing === 'bounce') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  return x * x * (3 - 2 * x);
}

/** Converts linear loop progress `[0, 1]` via loop mode (`loop`, `boomerang`, `once`). */
export function applyMotionLoopPhase(progress: number, loopMode: MotionLoopMode = 'loop'): number {
  const p = Math.max(0, Math.min(1, progress));
  if (loopMode === 'boomerang') {
    return p <= 0.5 ? p * 2 : (1 - p) * 2;
  }
  return p;
}

/**
 * Evaluates normalized animation progress (`0..1`) + keyframe zoom pulses into per-frame
 * subject offsets, scale multipliers, and perspective 3D tilt deltas consumed by `renderer2d`.
 */
export function computeMotionFrameTransform(
  preset: MotionPresetId,
  progress: number,
  durationSec = 4,
  zoomEvents: VideoMotionState['zoomEvents'] = [],
  opts: {
    loopMode?: MotionLoopMode;
    easing?: MotionEasingId;
    revealAnnotations?: boolean;
  } = {}
): {
  dx?: number;
  dy?: number;
  scaleMult?: number;
  tiltXDelta?: number;
  tiltYDelta?: number;
  annotationProgress?: number;
} {
  const loopMode = opts.loopMode ?? 'loop';
  const easing = opts.easing ?? 'smooth';
  const phased = applyMotionLoopPhase(progress, loopMode);
  const u = applyMotionEasing(phased, easing);
  const easeOnce = applyMotionEasing(Math.min(1, progress * 1.35), easing === 'smooth' ? 'snappy' : easing);
  const timeSec = progress * durationSec;

  // Evaluate active ScreenStudio-style zoom keyframes; envelope peaks smoothly mid-event via sin(pi*t)
  let zoomScale = 1;
  let panDx = 0;
  let panDy = 0;
  for (const ev of zoomEvents) {
    if (timeSec >= ev.timeSec && timeSec <= ev.timeSec + ev.durationSec) {
      const local = (timeSec - ev.timeSec) / Math.max(0.1, ev.durationSec);
      const env = Math.sin(local * Math.PI);
      zoomScale = Math.max(zoomScale, 1 + (ev.scale - 1) * env);
      // Pan toward zoomed target point `(ev.x, ev.y)` relative to center `(0.5, 0.5)`
      panDx = -(ev.x - 0.5) * 0.28 * env;
      panDy = -(ev.y - 0.5) * 0.28 * env;
    }
  }

  const annotationProgress = opts.revealAnnotations
    ? Math.max(0, Math.min(1, (progress - 0.15) / 0.65))
    : undefined;

  switch (preset) {
    case 'float':
      // Smooth seamless vertical bobbing + subtle yaw oscillation over full 2π cycle
      return {
        dx: panDx,
        dy: Math.sin(progress * Math.PI * 2) * 0.045 + panDy,
        scaleMult: zoomScale,
        tiltYDelta: Math.sin(progress * Math.PI * 2) * 3,
        annotationProgress,
      };
    case 'tilt-reveal':
      // Enters slightly zoomed out & angled, rotating smoothly into resting orientation
      return {
        dx: panDx,
        dy: panDy,
        scaleMult: (0.9 + 0.1 * easeOnce) * zoomScale,
        tiltXDelta: (1 - easeOnce) * 14,
        tiltYDelta: (1 - easeOnce) * -16,
        annotationProgress,
      };
    case 'punch-zoom': {
      // Swells cleanly mid-clip then settles back
      const ease = applyMotionLoopPhase(progress, 'boomerang');
      return {
        dx: panDx,
        dy: panDy,
        scaleMult: (0.94 + 0.12 * applyMotionEasing(ease, easing)) * zoomScale,
        annotationProgress,
      };
    }
    case 'focus': {
      // ShotCandy Focus: pushes smoothly toward focal point (`zoomEvents[0]` or upper-center hero)
      const fx = zoomEvents[0]?.x ?? 0.5;
      const fy = zoomEvents[0]?.y ?? 0.42;
      const pushU = loopMode === 'loop' ? applyMotionEasing(applyMotionLoopPhase(progress, 'boomerang'), easing) : u;
      return {
        dx: -(fx - 0.5) * 0.32 * pushU + panDx,
        dy: -(fy - 0.5) * 0.32 * pushU + panDy,
        scaleMult: (1 + 0.38 * pushU) * zoomScale,
        annotationProgress,
      };
    }
    case 'hero-orbit':
      // Cinematic figure-8 perspective orbit showcase
      return {
        dx: Math.sin(progress * Math.PI * 2) * 0.03 + panDx,
        dy: Math.cos(progress * Math.PI * 2) * 0.02 + panDy,
        scaleMult: zoomScale,
        tiltXDelta: Math.cos(progress * Math.PI * 2) * 5,
        tiltYDelta: Math.sin(progress * Math.PI * 2) * 11,
        annotationProgress,
      };
    case 'scroll-pan':
      // Gentle horizontal dolly sweep while oversized (`1.08x`) to keep edges framed
      return {
        dx: (0.5 - phased) * 0.16 + panDx,
        dy: panDy,
        scaleMult: 1.08 * zoomScale,
        annotationProgress,
      };
    case 'soft-reveal': {
      // Rises upward gently into final vertical lock
      const riseU = loopMode === 'boomerang' ? u : easeOnce;
      return {
        dx: panDx,
        dy: (1 - riseU) * 0.1 + panDy,
        scaleMult: (0.96 + 0.04 * riseU) * zoomScale,
        annotationProgress,
      };
    }
    default:
      return { dx: panDx, dy: panDy, scaleMult: zoomScale, annotationProgress };
  }
}

/** Runtime feature detection for hardware/software WebCodecs video encoding APIs. */
export function isWebCodecsVideoSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

/**
 * Probes supported H.264 (`.mp4`) or VP9/VP8 (`.webm`) encoder configurations in descending
 * capability order, forcing even pixel dimensions required by YUV 4:2:0 chroma subsampling.
 */
async function resolveSupportedVideoConfig(
  format: 'mp4' | 'webm',
  width: number,
  height: number,
  fps: number
): Promise<VideoEncoderConfig | null> {
  if (!isWebCodecsVideoSupported()) return null;

  // Enforce even dimensions required by H.264/VP9 4:2:0 macroblock alignment
  const evenW = width % 2 === 0 ? width : width - 1;
  const evenH = height % 2 === 0 ? height : height - 1;
  // Target crisp bitrate (~0.09 bpp*frame) appropriate for sharp UI text & vector edges
  const bitrate = Math.round(evenW * evenH * fps * 0.09);

  const candidates =
    format === 'mp4'
      ? ['avc1.4d0034', 'avc1.42003e', 'avc1.42E01F']
      : ['vp09.00.40.08', 'vp8'];

  for (const codec of candidates) {
    const config: VideoEncoderConfig = {
      codec,
      width: evenW,
      height: evenH,
      bitrate,
      framerate: fps,
      latencyMode: 'quality',
    };
    try {
      const check = await VideoEncoder.isConfigSupported(config);
      if (check.supported) {
        return check.config ?? config;
      }
    } catch {
      // Unsupported codec string on this host OS/GPU; try next fallback
    }
  }
  return null;
}

/**
 * Renders and muxes every motion animation frame offline into an MP4, WebM, or animated GIF Blob.
 *
 * GIF Exports:
 * - Capped at `800px` wide and `<= 20 fps` (`delay >= 50ms`) with 256-color `rgb565` per-frame
 *   quantization so loops stay under Product Hunt / X file size limits (~3 MB).
 * - Uses `fastMode: true` during preview/GIF encoding and yields every 4 frames so UI stays alive.
 *
 * MP4 / WebM Exports:
 * - Steps deterministic microsecond timestamps through `VideoEncoder` -> `mediabunny` PacketSource,
 *   applying backpressure when `encodeQueueSize >= 8` to keep GPU/memory pressure bounded.
 */
export async function exportMotionVideoOrGif(
  doc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>,
  targetFormat: 'mp4' | 'webm' | 'gif',
  onProgress?: (pct: number) => void,
  codeCanvas?: CanvasImageSource | null,
  customWallpaper?: CanvasImageSource | null
): Promise<Blob> {
  const duration = Math.max(1, Math.min(12, doc.motion.durationSec));
  const rawW = doc.canvas.width > 0 ? doc.canvas.width : 1280;
  const rawH = doc.canvas.height > 0 ? doc.canvas.height : 720;

  // Cap GIF width at 800px and floor frame delay at 50ms (20fps) to stay comfortably < 3MB Product Hunt cap
  const isGif = targetFormat === 'gif';
  const fps = isGif ? Math.min(20, doc.motion.fps) : doc.motion.fps;
  const targetW = isGif && rawW > 800 ? 800 : rawW;
  const targetH = Math.round((rawH * targetW) / rawW);
  const evenW = targetW % 2 === 0 ? targetW : targetW - 1;
  const evenH = targetH % 2 === 0 ? targetH : targetH - 1;
  const totalFrames = Math.max(12, Math.round(duration * fps));

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = evenW;
  frameCanvas.height = evenH;
  const fCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
  if (!fCtx) throw new Error('Could not create frame buffer canvas');

  const renderScale = evenW / Math.max(1, doc.canvas.width > 0 ? doc.canvas.width : evenW);

  if (isGif) {
    const encoder = GIFEncoder();
    // Round delay to 10ms centiseconds expected by GIF89a graphic control extension
    const delayMs = Math.max(50, Math.round(1000 / fps / 10) * 10);

    for (let i = 0; i < totalFrames; i++) {
      const t = i / totalFrames;
      const tr = computeMotionFrameTransform(
        doc.motion.preset,
        t,
        duration,
        doc.motion.zoomEvents,
        {
          loopMode: doc.motion.loopMode,
          easing: doc.motion.easing,
          revealAnnotations: doc.motion.revealAnnotations,
        }
      );
      fCtx.clearRect(0, 0, evenW, evenH);
      renderScene(fCtx, doc, assets, {
        scale: renderScale,
        fastMode: true,
        motionTransform: tr,
        codeCanvas,
        customWallpaper,
        webglTiltHook: renderWebglTiltedQuad,
      });

      const rgba = fCtx.getImageData(0, 0, evenW, evenH).data;
      const palette = quantize(rgba, 256, { format: 'rgb565' });
      const indexed = applyPalette(rgba, palette, 'rgb565');
      encoder.writeFrame(indexed, evenW, evenH, {
        palette,
        delay: delayMs,
        repeat: 0, // infinite loop
      });
      onProgress?.(Math.round(((i + 1) / totalFrames) * 100));
      // Yield periodically so progress UI repaints cleanly between CPU-heavy quantize frames
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    encoder.finish();
    const gifBytes = new Uint8Array(encoder.bytes());
    return new Blob([gifBytes], { type: 'image/gif' });
  }

  const encoderConfig = await resolveSupportedVideoConfig(targetFormat, evenW, evenH, fps);
  if (!encoderConfig) {
    throw new Error(
      `WebCodecs ${targetFormat.toUpperCase()} encoding is not supported in this browser; try GIF export.`
    );
  }

  const target = new BufferTarget();
  const format = targetFormat === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat();
  const output = new Output({ format, target });
  const trackSource = new EncodedVideoPacketSource(targetFormat === 'mp4' ? 'avc' : 'vp9');
  output.addVideoTrack(trackSource, { frameRate: fps });
  await output.start();

  const muxPromises: Promise<void>[] = [];
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const packet = EncodedPacket.fromEncodedChunk(chunk);
      muxPromises.push(trackSource.add(packet, meta));
    },
    error: (err) => {
      console.error('WebCodecs encoder error:', err);
    },
  });

  encoder.configure(encoderConfig);
  const frameDurationUs = Math.round(1_000_000 / fps);

  for (let i = 0; i < totalFrames; i++) {
    // Backpressure guard prevents OOM if encoder falls behind frame synthesis
    while (encoder.encodeQueueSize >= 8) {
      await new Promise((r) => setTimeout(r, 8));
    }

    const t = i / totalFrames;
    const tr = computeMotionFrameTransform(
      doc.motion.preset,
      t,
      duration,
      doc.motion.zoomEvents,
      {
        loopMode: doc.motion.loopMode,
        easing: doc.motion.easing,
        revealAnnotations: doc.motion.revealAnnotations,
      }
    );
    fCtx.clearRect(0, 0, evenW, evenH);
    renderScene(fCtx, doc, assets, {
      scale: renderScale,
      fastMode: false,
      motionTransform: tr,
      codeCanvas,
      customWallpaper,
      webglTiltHook: renderWebglTiltedQuad,
    });

    const frame = new VideoFrame(frameCanvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs,
    });
    // Force an IDR keyframe once per second so scrubbing & loop seeking stay snappy
    encoder.encode(frame, { keyFrame: i % fps === 0 });
    frame.close();
    onProgress?.(Math.round(((i + 1) / totalFrames) * 100));
  }

  await encoder.flush();
  encoder.close();
  await Promise.all(muxPromises);
  trackSource.close();
  await output.finalize();

  const outBuf = target.buffer;
  if (!outBuf) {
    throw new Error('Video muxing produced empty output buffer');
  }
  return new Blob([outBuf], {
    type: targetFormat === 'mp4' ? 'video/mp4' : 'video/webm',
  });
}
