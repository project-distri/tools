/**
 * @module capture/useRecorderController
 *
 * Unified browser capture session controller orchestrating:
 * - Pre-flight microphone / webcam device enumeration, live webcam preview, and RMS mic meter
 * - 3-tier constraint ladder screen/window/tab capture & still PNG capture
 * - Bluetooth-safe `sinkId: "none"` audio mixer + `DynamicsCompressorNode` soft clipping
 * - Studio Multi-Track mode (separate screen + webcam disk sinks -> StudioProject editor)
 * - Instant Composite mode (`InstantCompositor` live framing -> instant WebM/MP4 download + edit)
 * - Optional direct-to-SSD `showSaveFilePicker()` destination mirroring
 * - Countdown cancellation guard (`140 ms` unmount lead), Pause/Resume stopwatch, & Document PiP HUD
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createProjectId, type StudioMediaAsset } from "../schema/project";
import { useShellStore } from "../state/useShellStore";
import { releaseOpfsSource } from "../storage/opfsSourceCache";
import {
  probeVideoFileMetadata,
  registerMemoryMediaBlob,
  saveProjectToStorage,
} from "../storage/projectPersistence";
import { useProjectStore } from "../store/useProjectStore";
import { createStudioAudioMixer, type StudioAudioMixer } from "./audioMixer";
import {
  attachRecorderChunkPipeline,
  createTrackChunkSink,
  pickDirectSaveWritable,
  type AttachedRecorderPipeline,
  type DirectSaveWritable,
  type TrackChunkSink,
} from "./chunkSink";
import {
  acquireCameraStream,
  acquireDisplayStream,
  acquireMicrophoneStream,
  enumerateCaptureDevices,
  getCaptureErrorMessage,
  getMediaRecorderOptions,
  selectRecordingPipeline,
  type EnumeratedDeviceOption,
} from "./displayCapture";
import { openDocumentPipWindow, supportsDocumentPip } from "./documentPip";
import {
  createInstantCompositor,
  type InstantCompositorHandle,
} from "./instantCompositor";
import {
  captureStillPngFromStream,
  copyPngBlobToClipboard,
  resolveScreenshotBeautifierUrl,
  triggerBlobDownload,
  type StillGrabResult,
} from "./stillCapture";
import { computeCountdownSchedule } from "../components/CountdownOverlay";

/** Finite-state capture session phase driving UI buttons, overlays, and re-entrancy guards. */
export type RecorderPhase =
  | "idle"
  | "acquiring"
  | "countdown"
  | "recording"
  | "paused"
  | "finalizing";

/** Completed Instant Composite recording exposed to the quick download / "Edit in Studio" card. */
export interface InstantFinishedClip {
  blob: Blob;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  projectId: string;
}

/** Captured still PNG screenshot modal state with object URL preview and clipboard status. */
export interface StillCapturedModalState extends StillGrabResult {
  previewUrl: string;
  clipboardCopied: boolean;
}

/** Mutable runtime handles for an active recording take stored inside `sessionRef`. */
interface ActiveSession {
  topology: "studio" | "instant";
  displayStream: MediaStream;
  micStream: MediaStream | null;
  cameraStream: MediaStream | null;
  mixer: StudioAudioMixer | null;
  compositor: InstantCompositorHandle | null;
  primarySink: TrackChunkSink;
  cameraSink: TrackChunkSink | null;
  primaryRecorder: MediaRecorder;
  cameraRecorder: MediaRecorder | null;
  primaryPipeline: AttachedRecorderPipeline;
  cameraPipeline: AttachedRecorderPipeline | null;
  primaryExt: "webm" | "mp4";
  primaryMimeType: string;
  cameraMimeType: string | null;
  screenFps: number;
  camFps: number;
  /** Active elapsed duration accumulated across completed pause segments (ms). */
  accumulatedActiveMs: number;
  /** Wall-clock timestamp (`Date.now()`) when the current active segment started or resumed (`null` while paused). */
  lastResumedAt: number | null;
  paused: boolean;
  /** Re-entrancy lock preventing concurrent Stop clicks, track `ended`, and error callbacks from double-finalizing. */
  finalizing: boolean;
}

/** Stops every live track in `stream` safely, ignoring tracks that have already ended. */
function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already ended track
    }
  }
}

/**
 * React controller hook managing the end-to-end screen/webcam/audio capture lifecycle:
 * - Idle device enumeration + hot-plug listeners (`devicechange`)
 * - Exclusive pre-flight webcam preview and `sinkId: "none"` mic VU meter polling (`65 ms`)
 * - Countdown cancellation guard (`140 ms` early unmount before frame 0)
 * - Dual-topology recording (`"studio"` multi-track vs `"instant"` composited live stream)
 * - Pause/Resume stopwatch tracking, Document Picture-in-Picture HUD, and SSD direct-save streaming
 */
export function useRecorderController() {
  const topology = useShellStore((s) => s.captureTopology);
  const sourceTarget = useShellStore((s) => s.captureSourceTarget);
  const micEnabled = useShellStore((s) => s.micEnabled);
  const systemAudioEnabled = useShellStore((s) => s.systemAudioEnabled);
  const cameraEnabled = useShellStore((s) => s.cameraEnabled);
  const cameraShape = useShellStore((s) => s.cameraShape);
  const countdownDelay = useShellStore((s) => s.countdownDelay);
  const toggleMic = useShellStore((s) => s.toggleMic);
  const setCameraShape = useShellStore((s) => s.setCameraShape);
  const setWorkspaceTab = useShellStore((s) => s.setWorkspaceTab);
  const pushToast = useShellStore((s) => s.pushToast);

  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  const [microphones, setMicrophones] = useState<EnumeratedDeviceOption[]>([]);
  const [cameras, setCameras] = useState<EnumeratedDeviceOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>("");
  const [selectedCameraId, setSelectedCameraId] = useState<string>("");

  const [previewCameraStream, setPreviewCameraStream] = useState<MediaStream | null>(null);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [directSaveName, setDirectSaveName] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [instantClip, setInstantClip] = useState<InstantFinishedClip | null>(null);
  const [capturedStill, setCapturedStill] = useState<StillCapturedModalState | null>(null);

  const directWritableRef = useRef<{ name: string; writable: DirectSaveWritable } | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);
  const previewMicStreamRef = useRef<MediaStream | null>(null);
  const previewCamStreamRef = useRef<MediaStream | null>(null);
  const previewMixerRef = useRef<StudioAudioMixer | null>(null);
  const countdownCancelRef = useRef<(() => void) | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const capturedStillUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const isStartingRef = useRef(false);

  const assignPipWindow = useCallback((win: Window | null) => {
    pipWindowRef.current = win;
    setPipWindow(win);
  }, []);

  const closePipWindow = useCallback(() => {
    const cur = pipWindowRef.current;
    if (cur && !cur.closed) {
      try {
        cur.close();
      } catch {
        // Ignore PiP close errors
      }
    }
    assignPipWindow(null);
  }, [assignPipWindow]);

  const refreshDevices = useCallback(async () => {
    const { microphones: mics, cameras: cams } = await enumerateCaptureDevices();
    setMicrophones(mics);
    setCameras(cams);
  }, []);

  useEffect(() => {
    void refreshDevices();
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) return undefined;
    const onChange = () => void refreshDevices();
    md.addEventListener("devicechange", onChange);
    return () => md.removeEventListener("devicechange", onChange);
  }, [refreshDevices]);

  // Pre-flight lightweight camera preview when toggled on while idle
  useEffect(() => {
    if (phase !== "idle") return undefined;
    let cancelled = false;

    if (!cameraEnabled) {
      setCameraError(null);
      stopMediaStreamTracks(previewCamStreamRef.current);
      previewCamStreamRef.current = null;
      setPreviewCameraStream(null);
      return undefined;
    }

    void acquireCameraStream(selectedCameraId || undefined)
      .then((stream) => {
        // Guard against slow getUserMedia resolves completing after unmount or after startCapture() started.
        if (cancelled || sessionRef.current) {
          stopMediaStreamTracks(stream);
          return;
        }
        setCameraError(null);
        stopMediaStreamTracks(previewCamStreamRef.current);
        previewCamStreamRef.current = stream;
        setPreviewCameraStream(stream);
        void refreshDevices();
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewCameraStream(null);
          setCameraError(getCaptureErrorMessage(err, "camera"));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cameraEnabled, selectedCameraId, phase, refreshDevices]);

  // Pre-flight mic VU meter + active recording mic meter polling
  useEffect(() => {
    let cancelled = false;
    if (!micEnabled) {
      setMicError(null);
      setMicLevel(0);
      if (previewMicStreamRef.current) {
        stopMediaStreamTracks(previewMicStreamRef.current);
        previewMicStreamRef.current = null;
      }
      if (previewMixerRef.current) {
        void previewMixerRef.current.dispose();
        previewMixerRef.current = null;
      }
      // Mute live mixer gain smoothly when toggling mic off mid-recording without tearing down tracks.
      sessionRef.current?.mixer?.setMicMuted(true);
      return undefined;
    }

    sessionRef.current?.mixer?.setMicMuted(false);

    if (phase === "idle" && typeof AudioContext !== "undefined") {
      void acquireMicrophoneStream(selectedMicId || undefined)
        .then(async (stream) => {
          if (cancelled || sessionRef.current || isStartingRef.current) {
            stopMediaStreamTracks(stream);
            return;
          }
          const mixer = previewMixerRef.current ?? createStudioAudioMixer();
          previewMixerRef.current = mixer;
          await mixer.resumeIfSuspended();
          if (cancelled || sessionRef.current || isStartingRef.current || previewMixerRef.current !== mixer) {
            stopMediaStreamTracks(stream);
            return;
          }
          stopMediaStreamTracks(previewMicStreamRef.current);
          previewMicStreamRef.current = stream;
          setMicError(null);
          mixer.setMicStream(stream);
          void refreshDevices();
        })
        .catch((err) => {
          setMicLevel(0);
          if (!cancelled) setMicError(getCaptureErrorMessage(err, "microphone"));
        });
    }

    // Poll active capture mixer when recording, or pre-flight preview mixer while idle (~15 Hz).
    const levelTimer = window.setInterval(() => {
      const mixer = sessionRef.current?.mixer ?? previewMixerRef.current;
      setMicLevel(mixer ? mixer.sampleMicLevel() : 0);
    }, 65);

    return () => {
      cancelled = true;
      window.clearInterval(levelTimer);
    };
  }, [micEnabled, selectedMicId, phase, refreshDevices]);

  // Keep Instant Compositor styling synced dynamically even mid-recording!
  useEffect(() => {
    sessionRef.current?.compositor?.updateConfig({ cameraShape });
  }, [cameraShape]);

  // Stopwatch ticker while recording
  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return undefined;
    const timer = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;
      const total =
        s.paused || s.lastResumedAt === null
          ? s.accumulatedActiveMs
          : s.accumulatedActiveMs + Math.max(0, Date.now() - s.lastResumedAt);
      setElapsedMs(total);
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Cleanup everything on unmount (active capture, sinks, countdown, PiP window, ObjectURLs)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      countdownCancelRef.current?.();
      const active = sessionRef.current;
      if (active && !active.finalizing) {
        active.finalizing = true;
        try {
          if (active.primaryRecorder.state !== "inactive") active.primaryRecorder.stop();
        } catch {
          // Ignore recorder teardown errors on unmount
        }
        try {
          if (active.cameraRecorder && active.cameraRecorder.state !== "inactive") {
            active.cameraRecorder.stop();
          }
        } catch {
          // Ignore camera recorder teardown errors on unmount
        }
        active.compositor?.dispose();
        void active.mixer?.dispose().catch(() => undefined);
        void active.primarySink.abortCleanup().catch(() => undefined);
        void active.cameraSink?.abortCleanup().catch(() => undefined);
        stopMediaStreamTracks(active.displayStream);
        stopMediaStreamTracks(active.micStream);
        stopMediaStreamTracks(active.cameraStream);
        sessionRef.current = null;
      }
      if (directWritableRef.current) {
        void directWritableRef.current.writable.abort?.().catch(() => undefined);
        directWritableRef.current = null;
      }
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        try {
          pipWindowRef.current.close();
        } catch {
          // Ignore close errors
        }
        pipWindowRef.current = null;
      }
      stopMediaStreamTracks(previewMicStreamRef.current);
      previewMicStreamRef.current = null;
      stopMediaStreamTracks(previewCamStreamRef.current);
      previewCamStreamRef.current = null;
      void previewMixerRef.current?.dispose();
      previewMixerRef.current = null;
      if (capturedStillUrlRef.current) {
        URL.revokeObjectURL(capturedStillUrlRef.current);
        capturedStillUrlRef.current = null;
      }
    };
  }, []);

  const chooseDirectSaveFile = useCallback(async () => {
    try {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:.]/g, "-");
      const picked = await pickDirectSaveWritable(`distridash-demo-${stamp}.webm`, "webm");
      if (!picked) {
        pushToast("Direct folder saving requires Chromium File System Access API.", "info");
        return;
      }
      if (directWritableRef.current) {
        void directWritableRef.current.writable.abort?.().catch(() => undefined);
      }
      directWritableRef.current = picked;
      setDirectSaveName(picked.name);
      pushToast(`Streaming primary capture directly to SSD file "${picked.name}".`, "success");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      pushToast("Could not select direct destination file.", "warning");
    }
  }, [pushToast]);

  const clearDirectSaveFile = useCallback(() => {
    if (directWritableRef.current) {
      void directWritableRef.current.writable.abort?.().catch(() => undefined);
      directWritableRef.current = null;
    }
    setDirectSaveName(null);
  }, []);

  const finalizeActiveSession = useCallback(async () => {
    const session = sessionRef.current;
    // Prevent duplicate finalization if browser "Stop sharing" and Stop button fire together.
    if (!session || session.finalizing) return;
    session.finalizing = true;
    setPhase("finalizing");

    const finalDurationMs =
      session.paused || session.lastResumedAt === null
        ? session.accumulatedActiveMs
        : session.accumulatedActiveMs + Math.max(0, Date.now() - session.lastResumedAt);

    try {
      // Drain MediaRecorder pipelines before closing chunk sinks so the final dataavailable
      // chunks and headers flush cleanly to OPFS / IndexedDB / direct-save writable.
      await Promise.all([
        session.primaryPipeline.stopAndDrain(),
        session.cameraPipeline?.stopAndDrain() ?? Promise.resolve(null),
      ]);

      const [primaryOut, cameraOut] = await Promise.all([
        session.primarySink.finalize(),
        session.cameraSink ? session.cameraSink.finalize() : Promise.resolve(null),
      ]);

      if (primaryOut.storageBackend === "memory") {
        registerMemoryMediaBlob(primaryOut.storageKey, primaryOut.blob);
      }
      if (cameraOut && cameraOut.storageBackend === "memory") {
        registerMemoryMediaBlob(cameraOut.storageKey, cameraOut.blob);
      }

      const meta = await probeVideoFileMetadata(primaryOut.blob, {
        fallbackDurationMs: Math.max(500, finalDurationMs),
      });
      const durationMs = Math.max(finalDurationMs > 0 ? finalDurationMs : 0, meta.durationMs, 500);

      const store = useProjectStore.getState();
      const shellTitle = useShellStore.getState().projectTitle || "Recorded Demo";
      const created = store.newEmptyProject(`${shellTitle}`);

      const screenAsset: StudioMediaAsset = {
        id: createProjectId("asset"),
        name: `screen-capture.${session.primaryExt}`,
        kind: session.topology === "instant" ? "mixed" : "screen",
        mimeType: session.primaryMimeType,
        storageBackend: primaryOut.storageBackend,
        storageKey: primaryOut.storageKey,
        sizeBytes: primaryOut.sizeBytes,
        durationMs,
        width: meta.width,
        height: meta.height,
        fps: session.screenFps,
        createdAt: Date.now(),
      };
      store.addMediaAsset(screenAsset, { appendClip: true });

      if (cameraOut) {
        const camMeta = await probeVideoFileMetadata(cameraOut.blob, {
          fallbackDurationMs: Math.max(500, finalDurationMs),
        });
        const camAsset: StudioMediaAsset = {
          id: createProjectId("asset"),
          name: `webcam-track.${session.primaryExt}`,
          kind: "webcam",
          mimeType: session.cameraMimeType || session.primaryMimeType,
          storageBackend: cameraOut.storageBackend,
          storageKey: cameraOut.storageKey,
          sizeBytes: cameraOut.sizeBytes,
          durationMs: Math.max(durationMs, camMeta.durationMs),
          width: camMeta.width,
          height: camMeta.height,
          fps: session.camFps,
          createdAt: Date.now(),
        };
        store.addMediaAsset(camAsset, { appendClip: false });
      }

      const saved = await saveProjectToStorage(useProjectStore.getState().project);
      store.markSaved(saved.updatedAt);

      setElapsedMs(0);
      setRecordedBytes(0);

      if (session.topology === "instant") {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:.]/g, "-");
        setInstantClip({
          blob: primaryOut.blob,
          filename: `distridash-instant-${stamp}.${session.primaryExt}`,
          mimeType: session.primaryMimeType,
          sizeBytes: primaryOut.sizeBytes,
          durationMs,
          projectId: created.id,
        });
        pushToast("Instant composite ready to download or polish in Studio!", "success");
      } else {
        setWorkspaceTab("studio");
        pushToast(
          `Saved multi-track recording (${Math.round(durationMs / 1000)}s) directly to Studio Editor.`,
          "success"
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getCaptureErrorMessage(err, "finalizing recording"), "warning");
      }
    } finally {
      session.compositor?.dispose();
      await session.mixer?.dispose().catch(() => undefined);
      stopMediaStreamTracks(session.displayStream);
      stopMediaStreamTracks(session.micStream);
      stopMediaStreamTracks(session.cameraStream);
      directWritableRef.current = null;
      setDirectSaveName(null);
      closePipWindow();
      releaseOpfsSource(session.primarySink.entryKey);
      if (session.cameraSink) releaseOpfsSource(session.cameraSink.entryKey);
      sessionRef.current = null;
      if (mountedRef.current) setPhase("idle");
    }
  }, [closePipWindow, pushToast, setWorkspaceTab]);

  const stopRecording = useCallback(() => {
    void finalizeActiveSession();
  }, [finalizeActiveSession]);

  const discardRecording = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || session.finalizing) return;
    session.finalizing = true;
    try {
      await Promise.allSettled([
        session.primaryPipeline.stopAndDrain(),
        session.cameraPipeline?.stopAndDrain() ?? Promise.resolve(null),
      ]);
    } catch {
      // Ignore partial drain failures while discarding
    }
    await session.primarySink.abortCleanup().catch(() => undefined);
    await session.cameraSink?.abortCleanup().catch(() => undefined);
    session.compositor?.dispose();
    await session.mixer?.dispose().catch(() => undefined);
    stopMediaStreamTracks(session.displayStream);
    stopMediaStreamTracks(session.micStream);
    stopMediaStreamTracks(session.cameraStream);
    directWritableRef.current = null;
    setDirectSaveName(null);
    const currentPip = pipWindowRef.current ?? pipWindow;
    if (currentPip && !currentPip.closed) {
      try {
        currentPip.close();
      } catch {
        // Ignore PiP close errors
      }
    }
    assignPipWindow(null);
    sessionRef.current = null;
    setElapsedMs(0);
    setRecordedBytes(0);
    setPhase("idle");
    pushToast("Take discarded — ready to record again.", "info");
  }, [pipWindow, pushToast]);

  const togglePause = useCallback(() => {
    const s = sessionRef.current;
    if (!s || s.finalizing) return;
    if (s.paused) {
      try {
        if (s.primaryRecorder.state === "paused") s.primaryRecorder.resume();
        if (s.cameraRecorder?.state === "paused") s.cameraRecorder.resume();
      } catch {
        // Ignore resume errors on ended tracks
      }
      s.lastResumedAt = Date.now();
      s.paused = false;
      setPhase("recording");
    } else {
      try {
        if (s.primaryRecorder.state === "recording") s.primaryRecorder.pause();
        if (s.cameraRecorder?.state === "recording") s.cameraRecorder.pause();
      } catch {
        // Ignore pause errors
      }
      if (s.lastResumedAt !== null) {
        s.accumulatedActiveMs += Math.max(0, Date.now() - s.lastResumedAt);
        s.lastResumedAt = null;
      }
      s.paused = true;
      setPhase("paused");
    }
  }, []);

  const launchFloatingPip = useCallback(async () => {
    if (!supportsDocumentPip()) {
      pushToast("Floating Document Picture-in-Picture HUD is supported in Chromium browsers.", "info");
      return;
    }
    if (pipWindow && !pipWindow.closed) {
      pipWindow.focus();
      return;
    }
    try {
      const win = await openDocumentPipWindow({
        onClose: () => assignPipWindow(null),
      });
      assignPipWindow(win);
    } catch {
      pushToast("Could not open floating PiP window (blocked by popup policy).", "warning");
    }
  }, [assignPipWindow, pipWindow, pushToast]);

  const dismissCapturedStill = useCallback(() => {
    setCapturedStill((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      capturedStillUrlRef.current = null;
      return null;
    });
  }, []);

  const cancelCountdown = useCallback(() => {
    countdownCancelRef.current?.();
  }, []);

  const startCapture = useCallback(async () => {
    if (phase !== "idle" || isStartingRef.current) return;
    isStartingRef.current = true;
    setInstantClip(null);
    setPhase("acquiring");

    // Release exclusive pre-flight mic/webcam hardware handles before live capture requests
    // streams so single-consumer camera/audio drivers never conflict.
    if (previewMixerRef.current) {
      await previewMixerRef.current.dispose();
      previewMixerRef.current = null;
    }
    stopMediaStreamTracks(previewMicStreamRef.current);
    previewMicStreamRef.current = null;
    stopMediaStreamTracks(previewCamStreamRef.current);
    previewCamStreamRef.current = null;
    setPreviewCameraStream(null);

    let displayStream: MediaStream | null = null;
    let micStream: MediaStream | null = null;
    let camStream: MediaStream | null = null;
    let mixer: StudioAudioMixer | null = null;
    let compositor: InstantCompositorHandle | null = null;
    let primarySink: TrackChunkSink | null = null;
    let cameraSink: TrackChunkSink | null = null;

    try {
      // 1. Handle Still Screenshot Grab mode cleanly
      if (sourceTarget === "still") {
        displayStream = await acquireDisplayStream({
          target: "screen",
          includeSystemAudio: false,
        });
        const still = await captureStillPngFromStream(displayStream);
        stopMediaStreamTracks(displayStream);
        const copied = await copyPngBlobToClipboard(still.blob);
        const previewUrl = URL.createObjectURL(still.blob);
        if (capturedStillUrlRef.current) URL.revokeObjectURL(capturedStillUrlRef.current);
        capturedStillUrlRef.current = previewUrl;
        setCapturedStill({
          ...still,
          previewUrl,
          clipboardCopied: copied,
        });
        setPhase("idle");
        pushToast(
          copied
            ? "Crisp PNG grabbed & copied to clipboard — download or paste into Screenshot Beautifier!"
            : "Crisp PNG grabbed — ready to download!",
          "success"
        );
        return;
      }

      // 2. Acquire Display Stream via 3-tier ladder + macrotask cancel guard
      displayStream = await acquireDisplayStream({
        target: sourceTarget,
        includeSystemAudio: systemAudioEnabled,
        onSystemAudioFallback: () => {
          pushToast(
            "System audio wasn't granted on this surface; continuing cleanly with video + mic.",
            "info"
          );
        },
      });

      // 3. Open PiP window while user activation token is still warm if recording & supported
      if (supportsDocumentPip() && !(pipWindowRef.current ?? pipWindow)) {
        const win = await openDocumentPipWindow({
          onClose: () => assignPipWindow(null),
        }).catch(() => null);
        if (win) {
          if (!mountedRef.current) {
            try {
              win.close();
            } catch {
              // Ignore
            }
          } else {
            assignPipWindow(win);
          }
        }
      }

      // 4. Optional Microphone + Camera acquisition in parallel
      const [acquiredMic, acquiredCam] = await Promise.all([
        micEnabled
          ? acquireMicrophoneStream(selectedMicId || undefined).catch(() => {
              pushToast("Microphone permission unavailable — continuing without mic.", "warning");
              return null;
            })
          : Promise.resolve(null),
        cameraEnabled
          ? acquireCameraStream(selectedCameraId || undefined).catch(() => {
              pushToast("Webcam unavailable — continuing without camera overlay.", "warning");
              return null;
            })
          : Promise.resolve(null),
      ]);
      micStream = acquiredMic;
      camStream = acquiredCam;

      // 5. Build AudioContext({ sinkId: "none" }) mixer whenever mic or system audio is present
      const hasAnyAudio =
        (displayStream.getAudioTracks().length ?? 0) > 0 || (micStream?.getAudioTracks().length ?? 0) > 0;
      if (hasAnyAudio && typeof AudioContext !== "undefined") {
        mixer = createStudioAudioMixer();
        await mixer.resumeIfSuspended();
        mixer.setSystemStream(displayStream);
        mixer.setMicStream(micStream);
        mixer.setMicMuted(!micEnabled);
        mixer.setSystemMuted(!systemAudioEnabled);
      }

      // 6. Optional Pre-Roll Countdown (unmounts 140ms early via schedule.unmountMs so frame 0 never captures overlay)
      if (countdownDelay > 0) {
        setPhase("countdown");
        const schedule = computeCountdownSchedule(countdownDelay);
        const aborted = await new Promise<boolean>((resolve) => {
          let finished = false;
          const timer = window.setTimeout(() => {
            if (finished) return;
            finished = true;
            countdownCancelRef.current = null;
            resolve(false);
          }, schedule.unmountMs);
          // Expose cancellation hook for Esc / "Cancel Take" button during countdown wait.
          countdownCancelRef.current = () => {
            if (finished) return;
            finished = true;
            window.clearTimeout(timer);
            countdownCancelRef.current = null;
            resolve(true);
          };
        });
        if (aborted) {
          // Release already-granted streams, mixer, writable & PiP cleanly if user cancels pre-roll.
          await mixer?.dispose().catch(() => undefined);
          stopMediaStreamTracks(displayStream);
          stopMediaStreamTracks(micStream);
          stopMediaStreamTracks(camStream);
          if (directWritableRef.current) {
            void directWritableRef.current.writable.abort?.().catch(() => undefined);
            directWritableRef.current = null;
            setDirectSaveName(null);
          }
          closePipWindow();
          if (mountedRef.current) {
            setPhase("idle");
            pushToast("Countdown cancelled before recording started.", "info");
          }
          return;
        }
      }

      if (!mountedRef.current) {
        throw new Error("Capture aborted because component unmounted.");
      }

      // 7. Build Primary Stream (Studio Multi-Track raw screen+audio OR Instant Compositor stream)
      const dispSettings = displayStream.getVideoTracks()[0]?.getSettings?.();
      const captureFps =
        dispSettings?.frameRate && dispSettings.frameRate > 0
          ? Math.min(60, Math.round(dispSettings.frameRate))
          : 60;
      const camTrackSettings = camStream?.getVideoTracks()[0]?.getSettings?.();
      const camCaptureFps =
        camTrackSettings?.frameRate && camTrackSettings.frameRate > 0
          ? Math.min(60, Math.round(camTrackSettings.frameRate))
          : 30;

      let primaryStream: MediaStream;
      if (topology === "instant") {
        compositor = createInstantCompositor({
          screenStream: displayStream,
          cameraStream: camStream,
          audioStream: mixer?.mixedStream ?? null,
          fps: captureFps,
          initialConfig: { cameraShape },
        });
        primaryStream = compositor.outputStream;
      } else {
        const tracks: MediaStreamTrack[] = [...displayStream.getVideoTracks()];
        if (mixer) {
          tracks.push(...mixer.mixedStream.getAudioTracks());
        } else {
          for (const a of displayStream.getAudioTracks()) tracks.push(a);
          if (micStream) for (const a of micStream.getAudioTracks()) tracks.push(a);
        }
        primaryStream = new MediaStream(tracks);
      }

      const hasAudio = primaryStream.getAudioTracks().length > 0;
      const pipelineChoice = selectRecordingPipeline(hasAudio, "webm");
      if (!pipelineChoice) {
        throw new Error("No supported MediaRecorder video codec is available in this browser.");
      }

      const directWritable = directWritableRef.current?.writable ?? null;
      primarySink = await createTrackChunkSink({
        entryKey: `${createProjectId("screen")}.${pipelineChoice.fileExtension}`,
        mimeType: pipelineChoice.mimeType,
        directWritable,
      });

      const primaryRecorder = new MediaRecorder(
        primaryStream,
        getMediaRecorderOptions(pipelineChoice.mimeType, primaryStream)
      );

      const primaryPipeline = attachRecorderChunkPipeline({
        recorder: primaryRecorder,
        sink: primarySink,
        onBytesWritten: (bytes) => setRecordedBytes(bytes),
        onUnexpectedError: () => void finalizeActiveSession(),
      });

      // Studio Mode secondary camera stream (independent lossless/native cam track for resizing/cutout)
      let cameraRecorder: MediaRecorder | null = null;
      let cameraPipeline: AttachedRecorderPipeline | null = null;
      let cameraMimeType: string | null = null;
      if (topology === "studio" && camStream && camStream.getVideoTracks().length > 0) {
        const camChoice = selectRecordingPipeline(false, "webm");
        if (camChoice) {
          cameraMimeType = camChoice.mimeType;
          cameraSink = await createTrackChunkSink({
            entryKey: `${createProjectId("cam")}.${camChoice.fileExtension}`,
            mimeType: camChoice.mimeType,
          });
          cameraRecorder = new MediaRecorder(
            camStream,
            getMediaRecorderOptions(camChoice.mimeType, camStream)
          );
          cameraPipeline = attachRecorderChunkPipeline({
            recorder: cameraRecorder,
            sink: cameraSink,
          });
        }
      }

      const activeSession: ActiveSession = {
        topology,
        displayStream,
        micStream,
        cameraStream: camStream,
        mixer,
        compositor,
        primarySink,
        cameraSink,
        primaryRecorder,
        cameraRecorder,
        primaryPipeline,
        cameraPipeline,
        primaryExt: pipelineChoice.fileExtension,
        primaryMimeType: pipelineChoice.mimeType,
        cameraMimeType,
        screenFps: captureFps,
        camFps: camCaptureFps,
        accumulatedActiveMs: 0,
        lastResumedAt: Date.now(),
        paused: false,
        finalizing: false,
      };
      sessionRef.current = activeSession;

      // Stop gracefully if user clicks browser's native "Stop sharing" banner
      const screenVideoTrack = displayStream.getVideoTracks()[0];
      if (screenVideoTrack) {
        screenVideoTrack.onended = () => {
          void finalizeActiveSession();
        };
      }

      primaryPipeline.start();
      cameraPipeline?.start();
      setElapsedMs(0);
      setRecordedBytes(0);
      setPhase("recording");
    } catch (err) {
      // Roll back every partially-initialized sink, mixer, compositor, PiP, writable, and stream on error/cancel.
      compositor?.dispose();
      await mixer?.dispose().catch(() => undefined);
      await primarySink?.abortCleanup().catch(() => undefined);
      await cameraSink?.abortCleanup().catch(() => undefined);
      stopMediaStreamTracks(displayStream);
      stopMediaStreamTracks(micStream);
      stopMediaStreamTracks(camStream);
      if (directWritableRef.current) {
        void directWritableRef.current.writable.abort?.().catch(() => undefined);
        directWritableRef.current = null;
        if (mountedRef.current) setDirectSaveName(null);
      }
      closePipWindow();
      if (mountedRef.current) {
        setPhase("idle");
        pushToast(getCaptureErrorMessage(err, sourceTarget), "warning");
      }
    } finally {
      isStartingRef.current = false;
    }
  }, [
    phase,
    sourceTarget,
    systemAudioEnabled,
    micEnabled,
    cameraEnabled,
    selectedMicId,
    selectedCameraId,
    countdownDelay,
    topology,
    cameraShape,
    pipWindow,
    pushToast,
    finalizeActiveSession,
  ]);

  const sendStillToBeautifier = useCallback(async () => {
    if (!capturedStill) return;
    const copied = await copyPngBlobToClipboard(capturedStill.blob);
    const url = resolveScreenshotBeautifierUrl();
    window.open(url, "_blank", "noopener,noreferrer");
    pushToast(
      copied
        ? "Screenshot copied! Press Ctrl+V (Cmd+V) inside Screenshot Beautifier."
        : "Opened Screenshot Beautifier — drop or upload the downloaded PNG.",
      "info"
    );
  }, [capturedStill, pushToast]);

  return {
    phase,
    elapsedMs,
    recordedBytes,
    micLevel,
    microphones,
    cameras,
    selectedMicId,
    setSelectedMicId,
    selectedCameraId,
    setSelectedCameraId,
    previewCameraStream,
    pipWindow,
    directSaveName,
    cameraError,
    micError,
    instantClip,
    capturedStill,
    supportsPip: supportsDocumentPip(),
    startCapture,
    stopRecording,
    discardRecording,
    togglePause,
    cancelCountdown,
    launchFloatingPip,
    chooseDirectSaveFile,
    clearDirectSaveFile,
    dismissInstantClip: () => setInstantClip(null),
    downloadInstantClip: () => {
      if (instantClip) triggerBlobDownload(instantClip.blob, instantClip.filename);
    },
    editInstantClipInStudio: () => {
      setInstantClip(null);
      setWorkspaceTab("studio");
    },
    dismissCapturedStill,
    downloadCapturedStill: () => {
      if (capturedStill) triggerBlobDownload(capturedStill.blob, capturedStill.filename);
    },
    sendStillToBeautifier,
    toggleMic,
    cycleCameraShape: () =>
      setCameraShape(
        cameraShape === "circle" ? "squircle" : cameraShape === "squircle" ? "rect" : "circle"
      ),
  };
}
