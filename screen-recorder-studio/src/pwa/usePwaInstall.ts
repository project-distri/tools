/**
 * @module pwa/usePwaInstall
 *
 * React hook managing Progressive Web App (PWA) installation prompts, Service Worker
 * registration (`sw.js`), persistent storage eviction-protection upgrades, and offline
 * AI/WASM cache inspection. Every feature works equally in regular browser tabs or standalone
 * installed desktop mode.
 */
import { useCallback, useEffect, useState } from "react";
import type { BeforeInstallPromptEvent } from "../vite-env";
import {
  clearSwModelCache,
  detectInstallHint,
  getBrowserCapabilities,
  getStorageStatus,
  getSwCacheStats,
  isStandalonePwa,
  registerStudioServiceWorker,
  requestPersistentStorage,
  type BrowserCapabilities,
  type InstallPlatformHint,
  type StorageEstimateInfo,
  type SwCacheStats,
} from "./pwaUtils";

/** Snapshot and imperative helpers exposed by `usePwaInstall`. */
export interface PwaInstallState {
  isStandalone: boolean;
  canPromptInstall: boolean;
  installHint: InstallPlatformHint;
  installing: boolean;
  capabilities: BrowserCapabilities;
  storage: StorageEstimateInfo;
  cacheStats: SwCacheStats | null;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  enablePersistence: () => Promise<boolean>;
  refreshStats: () => Promise<void>;
  clearModelCache: () => Promise<boolean>;
}

/**
 * Manages optional PWA installation, Service Worker registration,
 * persistent storage requests, and live browser capability status.
 */
export function usePwaInstall(): PwaInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => isStandalonePwa());
  const [installing, setInstalling] = useState(false);
  const [capabilities, setCapabilities] = useState<BrowserCapabilities>(() =>
    getBrowserCapabilities()
  );
  const [storage, setStorage] = useState<StorageEstimateInfo>({
    supported: false,
    persisted: false,
    usageBytes: 0,
    quotaBytes: 0,
  });
  const [cacheStats, setCacheStats] = useState<SwCacheStats | null>(null);

  const refreshStats = useCallback(async () => {
    setCapabilities(getBrowserCapabilities());
    const [nextStorage, nextCache] = await Promise.all([
      getStorageStatus(),
      getSwCacheStats(),
    ]);
    setStorage(nextStorage);
    setCacheStats(nextCache);
  }, []);

  useEffect(() => {
    void registerStudioServiceWorker(import.meta.env.DEV).then(() => {
      void refreshStats();
    });
  }, [refreshStats]);

  useEffect(() => {
    const onBeforeInstall = (event: BeforeInstallPromptEvent) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      void refreshStats();
    };

    const onControllerChange = () => {
      void refreshStats();
    };

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    const onDisplayModeChange = () => setIsStandalone(isStandalonePwa());

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    navigator.serviceWorker?.addEventListener?.("controllerchange", onControllerChange);
    mq?.addEventListener?.("change", onDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      navigator.serviceWorker?.removeEventListener?.("controllerchange", onControllerChange);
      mq?.removeEventListener?.("change", onDisplayModeChange);
    };
  }, [refreshStats]);

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable";
    setInstalling(true);
    const activePrompt = deferredPrompt;
    // BeforeInstallPromptEvent is single-use: clear it even on dismissal so clicking twice never throws.
    setDeferredPrompt(null);
    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === "accepted") {
        setIsStandalone(true);
      }
      return outcome;
    } finally {
      setInstalling(false);
    }
  }, [deferredPrompt]);

  const enablePersistence = useCallback(async () => {
    const granted = await requestPersistentStorage();
    await refreshStats();
    return granted;
  }, [refreshStats]);

  const clearModelCache = useCallback(async () => {
    const res = await clearSwModelCache();
    await refreshStats();
    return Boolean(res?.cleared);
  }, [refreshStats]);

  return {
    isStandalone,
    canPromptInstall: deferredPrompt !== null,
    installHint: detectInstallHint(deferredPrompt !== null, isStandalone),
    installing,
    capabilities,
    storage,
    cacheStats,
    promptInstall,
    enablePersistence,
    refreshStats,
    clearModelCache,
  };
}
