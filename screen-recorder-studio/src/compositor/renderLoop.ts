/**
 * @module compositor/renderLoop
 *
 * Idle-aware render loop orchestrating continuous playback ticks vs single-coalesced
 * `requestAnimationFrame` paints on paused edits, automatic suspension when the browser tab
 * is hidden, and `16 ms` (60 Hz) scrub throttling followed by a `150 ms` high-res (Lanczos-3 + RCAS)
 * settle render pass.
 */

export const SCRUB_THROTTLE_MS = 16;
export const HIGH_RES_SETTLE_DELAY_MS = 150;

/** Callbacks and optional clock/timer overrides passed to `createPreviewRenderLoop`. */
export interface PreviewRenderLoopOptions {
  ticker?: {
    readonly started: boolean;
    start(): void;
    stop(): void;
  };
  compose: () => void;
  render: (highResSettle: boolean) => void;
  requestFrame?: (cb: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  setTimeoutFn?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void;
  nowFn?: () => number;
}

/** Control interface exposed to `StageCompositorView` for invalidation, play/tab visibility, and teardown. */
export interface PreviewRenderLoopHandle {
  requestRender: (options?: { immediateScrub?: boolean }) => void;
  setState: (playing: boolean, suspendRendering: boolean) => void;
  dispose: () => void;
  readonly isContinuous: boolean;
  readonly isSuspended: boolean;
}

/** Creates an idle-aware GPU preview loop with zero redundant background wakeups. */
export function createPreviewRenderLoop(
  options: PreviewRenderLoopOptions
): PreviewRenderLoopHandle {
  const reqFrame =
    options.requestFrame ??
    ((cb: FrameRequestCallback) =>
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(cb)
        : (globalThis.setTimeout(() => cb(Date.now()), 16) as unknown as number));

  const cancelFrm =
    options.cancelFrame ??
    ((id: number) => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
      else globalThis.clearTimeout(id);
    });

  const setTmo = options.setTimeoutFn ?? ((cb, ms) => globalThis.setTimeout(cb, ms));
  const clrTmo = options.clearTimeoutFn ?? ((id) => globalThis.clearTimeout(id));
  const nowFn = options.nowFn ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));

  let pendingFrame: number | null = null;
  let scrubThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let continuous = false;
  let suspended = false;
  let disposed = false;
  let lastRenderAt = 0;

  const cancelPending = () => {
    if (pendingFrame !== null) {
      cancelFrm(pendingFrame);
      pendingFrame = null;
    }
    if (scrubThrottleTimer !== null) {
      clrTmo(scrubThrottleTimer);
      scrubThrottleTimer = null;
    }
    if (settleTimer !== null) {
      clrTmo(settleTimer);
      settleTimer = null;
    }
  };

  const scheduleSettle = () => {
    if (settleTimer !== null) clrTmo(settleTimer);
    settleTimer = setTmo(() => {
      settleTimer = null;
      if (disposed || suspended || continuous) return;
      options.compose();
      options.render(true);
    }, HIGH_RES_SETTLE_DELAY_MS);
  };

  const flushCoalescedFrame = (highResSettle: boolean) => {
    if (pendingFrame !== null) return;
    pendingFrame = reqFrame(() => {
      pendingFrame = null;
      if (disposed || suspended || continuous) return;
      lastRenderAt = nowFn();
      options.compose();
      options.render(highResSettle);
    });
  };

  const requestRender = (reqOpts?: { immediateScrub?: boolean }) => {
    if (disposed || suspended || continuous) return;

    if (reqOpts?.immediateScrub) {
      const elapsed = nowFn() - lastRenderAt;
      if (elapsed >= SCRUB_THROTTLE_MS) {
        flushCoalescedFrame(false);
      } else if (scrubThrottleTimer === null) {
        scrubThrottleTimer = setTmo(() => {
          scrubThrottleTimer = null;
          if (!disposed && !suspended && !continuous) {
            flushCoalescedFrame(false);
          }
        }, Math.max(1, SCRUB_THROTTLE_MS - elapsed));
      }
      scheduleSettle();
      return;
    }

    flushCoalescedFrame(true);
  };

  return {
    get isContinuous() {
      return continuous;
    },
    get isSuspended() {
      return suspended;
    },

    requestRender,

    setState(playing: boolean, suspendRendering: boolean) {
      if (disposed) return;
      const nextContinuous = playing && !suspendRendering;
      const changed = continuous !== nextContinuous || suspended !== suspendRendering;
      suspended = suspendRendering;
      continuous = nextContinuous;

      if (continuous) {
        cancelPending();
        if (options.ticker && !options.ticker.started) options.ticker.start();
      } else {
        if (options.ticker && options.ticker.started) options.ticker.stop();
        if (suspended) cancelPending();
        else if (changed) requestRender();
      }
    },

    dispose() {
      disposed = true;
      cancelPending();
      if (options.ticker && options.ticker.started) options.ticker.stop();
    },
  };
}
