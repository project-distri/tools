/**
 * @module pwa/pwaUtils
 *
 * Pure PWA environment detection, browser API capability inspection,
 * storage persistence helpers, and Service Worker cache utilities.
 *
 * Design Rule: Installing the PWA never gates features—every capability
 * works in a normal browser tab. PWA enhances windowing focus (reduces
 * background-tab throttling), offline shell persistence, and storage durability.
 */

export interface BrowserCapabilities {
  displayMedia: boolean;
  webCodecs: boolean;
  webGpu: boolean;
  opfs: boolean;
  documentPip: boolean;
  fileSystemSavePicker: boolean;
  mediaStreamProcessor: boolean;
  serviceWorker: boolean;
}

/** Origin storage quota estimate returned by `getStorageStatus()`. */
export interface StorageEstimateInfo {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}

/** Active Service Worker shell & model weight cache counts reported by `GET_CACHE_STATS`. */
export interface SwCacheStats {
  shellEntries: number;
  modelEntries: number;
  modelBytes: number;
}

/** Platform-specific install prompt or manual guidance state for PWA onboarding. */
export type InstallPlatformHint =
  | "standalone"
  | "chromium-prompt-ready"
  | "chromium-manual"
  | "safari-mac"
  | "safari-ios"
  | "firefox"
  | "other";

const MODEL_ASSET_RE = /\.(wasm|onnx|bin|safetensors|tflite|gguf)(\?.*)?$/i;
const DEV_BYPASS_RE = /(\/@vite\/|\/@react-refresh|\/src\/|\/node_modules\/)/;

/** Mirror of `public/sw.js` classification logic for deterministic unit testing. */
export function classifyCacheAsset(
  urlInput: string,
  appOrigin: string,
  navigation = false
): "bypass" | "model-cache-first" | "shell-navigate" | "shell-swr" | "external-passthrough" {
  let url: URL;
  try {
    url = new URL(urlInput, appOrigin);
  } catch {
    return "bypass";
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return "bypass";
  if (DEV_BYPASS_RE.test(url.pathname)) return "bypass";

  if (
    MODEL_ASSET_RE.test(url.pathname) ||
    url.pathname.includes("/models/") ||
    url.hostname === "huggingface.co" ||
    url.hostname.endsWith(".huggingface.co")
  ) {
    return "model-cache-first";
  }

  if (url.origin !== appOrigin) return "external-passthrough";
  if (navigation) return "shell-navigate";
  return "shell-swr";
}

/** Detects if currently launched as an installed standalone/WCO PWA window. */
export function isStandalonePwa(win: Window | undefined = typeof window !== "undefined" ? window : undefined): boolean {
  if (!win) return false;
  try {
    const standaloneQuery =
      typeof win.matchMedia === "function" &&
      (win.matchMedia("(display-mode: standalone)").matches ||
        win.matchMedia("(display-mode: window-controls-overlay)").matches);
    const iosStandalone = Boolean(win.navigator?.standalone);
    return Boolean(standaloneQuery || iosStandalone);
  } catch {
    return false;
  }
}

/** Inspects live browser media, WebGPU, OPFS, PiP, and WebCodecs support cleanly. */
export function getBrowserCapabilities(): BrowserCapabilities {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      displayMedia: false,
      webCodecs: false,
      webGpu: false,
      opfs: false,
      documentPip: false,
      fileSystemSavePicker: false,
      mediaStreamProcessor: false,
      serviceWorker: false,
    };
  }

  const g = globalThis as Record<string, unknown>;
  const nav = navigator as unknown as Record<string, unknown>;
  const mediaDevices = navigator.mediaDevices as unknown as Record<string, unknown> | undefined;
  const storage = navigator.storage as unknown as Record<string, unknown> | undefined;

  return {
    displayMedia: typeof mediaDevices?.getDisplayMedia === "function",
    webCodecs: typeof g.VideoEncoder === "function" && typeof g.VideoDecoder === "function",
    webGpu: typeof nav.gpu === "object" && nav.gpu !== null,
    opfs: typeof storage?.getDirectory === "function",
    documentPip: typeof g.documentPictureInPicture === "object" && g.documentPictureInPicture !== null,
    fileSystemSavePicker: typeof g.showSaveFilePicker === "function",
    mediaStreamProcessor: typeof g.MediaStreamTrackProcessor === "function",
    serviceWorker: "serviceWorker" in navigator,
  };
}

/** Identifies the best platform-appropriate install guidance when prompt isn't fired yet. */
export function detectInstallHint(hasDeferredPrompt: boolean, standalone: boolean): InstallPlatformHint {
  if (standalone) return "standalone";
  if (hasDeferredPrompt) return "chromium-prompt-ready";

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIOS = /iPad|iPhone|iPod/i.test(ua);
  const isFirefox = /Firefox\//i.test(ua);
  const isSafari = /Safari\//i.test(ua) && !/Chrome\/|Chromium\/|Edg\//i.test(ua);
  const isChromium = /Chrome\/|Chromium\/|Edg\//i.test(ua);

  if (isIOS && isSafari) return "safari-ios";
  if (isSafari) return "safari-mac";
  if (isFirefox) return "firefox";
  if (isChromium) return "chromium-manual";
  return "other";
}

/** Reads current storage quota + persisted status safely. */
export async function getStorageStatus(): Promise<StorageEstimateInfo> {
  if (typeof navigator === "undefined" || !navigator.storage) {
    return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
  }

  try {
    const [persisted, estimate] = await Promise.all([
      typeof navigator.storage.persisted === "function"
        ? navigator.storage.persisted()
        : Promise.resolve(false),
      typeof navigator.storage.estimate === "function"
        ? navigator.storage.estimate()
        : Promise.resolve({ usage: 0, quota: 0 }),
    ]);

    return {
      supported: true,
      persisted: Boolean(persisted),
      usageBytes: Number(estimate.usage ?? 0),
      quotaBytes: Number(estimate.quota ?? 0),
    };
  } catch {
    return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
  }
}

/** Requests durable storage protection (`navigator.storage.persist()`) so long recordings resist eviction. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Resolves the PWA Service Worker URL & scope accurately even when loaded without a trailing slash. */
export function resolveStudioSwScriptAndScope(
  baseHref: string = typeof document !== "undefined" ? document.baseURI : typeof window !== "undefined" ? window.location.href : "https://distridash.com/tools/screen-recorder-studio/"
): { scriptUrl: string; scopeUrl: string } {
  try {
    const parsed = new URL(baseHref);
    if (!parsed.pathname.endsWith("/") && !/\.[a-z0-9]+$/i.test(parsed.pathname)) {
      parsed.pathname = `${parsed.pathname}/`;
    }
    const baseDir = new URL("./", parsed);
    return {
      scriptUrl: new URL("sw.js", baseDir).toString(),
      scopeUrl: baseDir.toString(),
    };
  } catch {
    return { scriptUrl: "./sw.js", scopeUrl: "./" };
  }
}

/** Registers `./sw.js` in production builds and cleans only this tool's scope in dev mode. */
export async function registerStudioServiceWorker(isDev: boolean): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const { scriptUrl, scopeUrl } = resolveStudioSwScriptAndScope();
    if (isDev) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs
          .filter((r) => r.scope === scopeUrl || r.scope.startsWith(scopeUrl))
          .map((r) => r.unregister())
      );
      return null;
    }
    return await navigator.serviceWorker.register(scriptUrl, { scope: scopeUrl });
  } catch {
    return null;
  }
}

/** Sends a typed message to the active Service Worker with timeout safety and port cleanup. */
async function sendSwRpc<T>(payload: { type: string }, timeoutMs = 1500): Promise<T | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const controller = navigator.serviceWorker.controller;
  if (!controller || typeof MessageChannel === "undefined") return null;

  return new Promise<T | null>((resolve) => {
    const channel = new MessageChannel();
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      channel.port1.onmessage = null;
      try {
        channel.port1.close();
      } catch {
        // Ignore already closed port
      }
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      finish((event.data as T) ?? null);
    };
    controller.postMessage(payload, [channel.port2]);
  });
}

/** Queries shell entry counts & cached AI weight byte size from the active Service Worker. */
export function getSwCacheStats(): Promise<SwCacheStats | null> {
  return sendSwRpc<SwCacheStats>({ type: "GET_CACHE_STATS" });
}

/** Evicts lazy-cached `.onnx`/`.wasm` AI model weights from `MODEL_CACHE` via Service Worker RPC. */
export function clearSwModelCache(): Promise<{ cleared: boolean } | null> {
  return sendSwRpc<{ cleared: boolean }>({ type: "CLEAR_MODEL_CACHE" });
}

/** Formats raw byte sizes into compact human-readable strings (`B`, `KB`, `MB`, `GB`, `TB`). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 || idx < 2 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
