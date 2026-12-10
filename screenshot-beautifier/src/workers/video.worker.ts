import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from 'mediabunny';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import type { MotionPresetId, StudioDocumentState, VideoMotionState } from '../types/studio';
import { renderScene, type LoadedAssetEntry } from '../engine/renderer2d';
import { renderWebglTiltedQuad } from '../engine/webglTilt';

export function computeMotionFrameTransform(
  preset: MotionPresetId,
  progress: number,
  durationSec = 4,
  zoomEvents: VideoMotionState['zoomEvents'] = []
): {
  dx?: number;
  dy?: number;
  scaleMult?: number;
  tiltXDelta?: number;
  tiltYDelta?: number;
} {
  const easeOnce = 1 - Math.pow(1 - Math.min(1, progress * 1.4), 3);
  const timeSec = progress * durationSec;

  let zoomScale = 1;
  let panDx = 0;
  let panDy = 0;
  for (const ev of zoomEvents) {
    if (timeSec >= ev.timeSec && timeSec <= ev.timeSec + ev.durationSec) {
      const local = (timeSec - ev.timeSec) / Math.max(0.1, ev.durationSec);
      const env = Math.sin(local * Math.PI);
      zoomScale = Math.max(zoomScale, 1 + (ev.scale - 1) * env);
      panDx = -(ev.x - 0.5) * 0.28 * env;
      panDy = -(ev.y - 0.5) * 0.28 * env;
    }
  }

  switch (preset) {
    case 'float':
      return {
        dx: panDx,
        dy: Math.sin(progress * Math.PI * 2) * 0.045 + panDy,
        scaleMult: zoomScale,
        tiltYDelta: Math.sin(progress * Math.PI * 2) * 3,
      };
    case 'tilt-reveal':
      return {
        dx: panDx,
        dy: panDy,
        scaleMult: (0.9 + 0.1 * easeOnce) * zoomScale,
        tiltXDelta: (1 - easeOnce) * 14,
        tiltYDelta: (1 - easeOnce) * -16,
      };
    case 'punch-zoom': {
      const ease = progress < 0.5 ? progress * 2 : 2 - progress * 2;
      return {
        dx: panDx,
        dy: panDy,
        scaleMult: (0.94 + 0.12 * ease) * zoomScale,
      };
    }
    case 'scroll-pan':
      return {
        dx: (0.5 - progress) * 0.16 + panDx,
        dy: panDy,
        scaleMult: 1.08 * zoomScale,
      };
    case 'soft-reveal': {
      const ease = Math.min(1, progress * 1.6);
      return {
        dx: panDx,
        dy: (1 - ease) * 0.1 + panDy,
        scaleMult: (0.96 + 0.04 * ease) * zoomScale,
      };
    }
    default:
      return { dx: panDx, dy: panDy, scaleMult: zoomScale };
  }
}

export function isWebCodecsVideoSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

async function resolveSupportedVideoConfig(
  format: 'mp4' | 'webm',
  width: number,
  height: number,
  fps: number
): Promise<VideoEncoderConfig | null> {
  if (!isWebCodecsVideoSupported()) return null;

  // Enforce even dimensions for H.264/VP9 chroma planes
  const evenW = width % 2 === 0 ? width : width - 1;
  const evenH = height % 2 === 0 ? height : height - 1;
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
      // Try next codec string
    }
  }
  return null;
}

/**
 * Offline frame-stepping WebCodecs + Mediabunny MP4/WebM exporter (Section 6.5).
 * Runs deterministically without realtime Wall-Clock captureStream jitter.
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
    const delayMs = Math.max(50, Math.round(1000 / fps / 10) * 10);

    for (let i = 0; i < totalFrames; i++) {
      const t = i / totalFrames;
      const tr = computeMotionFrameTransform(
        doc.motion.preset,
        t,
        duration,
        doc.motion.zoomEvents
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
        repeat: 0,
      });
      onProgress?.(Math.round(((i + 1) / totalFrames) * 100));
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
    while (encoder.encodeQueueSize >= 8) {
      await new Promise((r) => setTimeout(r, 8));
    }

    const t = i / totalFrames;
    const tr = computeMotionFrameTransform(doc.motion.preset, t);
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
