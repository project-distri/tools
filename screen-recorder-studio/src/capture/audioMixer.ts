/**
 * @module capture/audioMixer
 *
 * Bluetooth-safe (`AudioContext({ sinkId: { type: "none" } })`) multi-source Web Audio mixer
 * with soft-clipping `DynamicsCompressorNode` (`-3 dB / 20:1 / 2 ms attack / 50 ms release`),
 * hot-swappable microphone & system-audio routing, and RMS level telemetry for the Capture
 * stage VU meter.
 */

export const AUDIO_COMPRESSOR_CONFIG = {
  threshold: -3,
  knee: 2,
  ratio: 20,
  attack: 0.002,
  release: 0.05,
} as const;

/** Normalized `AudioContext` constructor signature supporting Chromium's `sinkId` option. */
export interface AudioContextConstructorLike {
  new (options?: Record<string, unknown>): AudioContext;
}

/**
 * Instantiates a headless `AudioContext` detached from speaker hardware (`sinkId: { type: "none" }`)
 * so mid-recording Bluetooth profile switches (e.g. AirPods SCO/HFP transitions) never freeze
 * audio capture, and mixed output cannot feed back into speakers.
 * Falls back transparently on engines that do not support the `sinkId` option object.
 */
export function createNoSinkAudioContext(
  Ctor: AudioContextConstructorLike | undefined = typeof AudioContext !== "undefined"
    ? (AudioContext as unknown as AudioContextConstructorLike)
    : undefined
): { context: AudioContext; sinkNoneSupported: boolean } {
  if (!Ctor) {
    throw new Error("Web Audio API (AudioContext) is unavailable in this environment.");
  }

  try {
    const context = new Ctor({ sinkId: { type: "none" } });
    return { context, sinkNoneSupported: true };
  } catch {
    const context = new Ctor();
    return { context, sinkNoneSupported: false };
  }
}

/** Live multi-source Web Audio mixer handle combining system/tab audio and microphone input. */
export interface StudioAudioMixer {
  readonly context: AudioContext;
  readonly sinkNoneSupported: boolean;
  readonly mixedStream: MediaStream;
  setSystemStream: (stream: MediaStream | null) => void;
  setMicStream: (stream: MediaStream | null) => void;
  setMicMuted: (muted: boolean) => void;
  setSystemMuted: (muted: boolean) => void;
  sampleMicLevel: () => number;
  resumeIfSuspended: () => Promise<void>;
  dispose: () => Promise<void>;
}

/**
 * Builds a dynamic audio mixing graph combining system/tab audio and microphone input
 * through independent gain nodes into a soft-limiting compressor and `MediaStreamDestination`.
 */
export function createStudioAudioMixer(): StudioAudioMixer {
  const { context, sinkNoneSupported } = createNoSinkAudioContext();

  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = AUDIO_COMPRESSOR_CONFIG.threshold;
  compressor.knee.value = AUDIO_COMPRESSOR_CONFIG.knee;
  compressor.ratio.value = AUDIO_COMPRESSOR_CONFIG.ratio;
  compressor.attack.value = AUDIO_COMPRESSOR_CONFIG.attack;
  compressor.release.value = AUDIO_COMPRESSOR_CONFIG.release;

  const destination = context.createMediaStreamDestination();
  compressor.connect(destination);

  const micGain = context.createGain();
  micGain.gain.value = 1;
  micGain.connect(compressor);

  const systemGain = context.createGain();
  systemGain.gain.value = 1;
  systemGain.connect(compressor);

  const micAnalyser = context.createAnalyser();
  micAnalyser.fftSize = 256;
  micAnalyser.smoothingTimeConstant = 0.65;
  const analyserSamples = new Uint8Array(micAnalyser.frequencyBinCount);

  let micSource: MediaStreamAudioSourceNode | null = null;
  let systemSource: MediaStreamAudioSourceNode | null = null;
  let hasMic = false;

  const disconnectNode = (node: AudioNode | null) => {
    if (!node) return;
    try {
      node.disconnect();
    } catch {
      // Node may already be disconnected
    }
  };

  return {
    context,
    sinkNoneSupported,
    mixedStream: destination.stream,

    setSystemStream(stream: MediaStream | null) {
      disconnectNode(systemSource);
      systemSource = null;
      if (!stream || stream.getAudioTracks().length === 0) return;
      systemSource = context.createMediaStreamSource(stream);
      systemSource.connect(systemGain);
    },

    setMicStream(stream: MediaStream | null) {
      disconnectNode(micSource);
      micSource = null;
      hasMic = Boolean(stream && stream.getAudioTracks().length > 0);
      if (!stream || !hasMic) return;
      micSource = context.createMediaStreamSource(stream);
      micSource.connect(micGain);
      micSource.connect(micAnalyser);
    },

    setMicMuted(muted: boolean) {
      micGain.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.015);
    },

    setSystemMuted(muted: boolean) {
      systemGain.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.015);
    },

    sampleMicLevel(): number {
      if (!hasMic) return 0;
      micAnalyser.getByteTimeDomainData(analyserSamples);
      let sumSquares = 0;
      for (let i = 0; i < analyserSamples.length; i++) {
        const centered = (analyserSamples[i]! - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / analyserSamples.length);
      return Math.min(1, rms * 3.2);
    },

    async resumeIfSuspended() {
      if (context.state === "suspended") {
        await context.resume().catch(() => undefined);
      }
    },

    async dispose() {
      disconnectNode(micSource);
      disconnectNode(systemSource);
      disconnectNode(micGain);
      disconnectNode(systemGain);
      disconnectNode(compressor);
      micSource = null;
      systemSource = null;
      await context.close().catch(() => undefined);
    },
  };
}
