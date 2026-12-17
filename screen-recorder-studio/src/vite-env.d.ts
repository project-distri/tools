/**
 * @file Vite Client Type Augmentations & PWA Install Prompt Interfaces
 *
 * Exposes Chromium's `BeforeInstallPromptEvent` interface and iOS Safari's non-standard
 * `navigator.standalone` boolean for typed PWA installation detection across browsers.
 */
/// <reference types="vite/client" />

/** Chromium beforeinstallprompt event contract captured by `usePwaInstall`. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }

  interface Navigator {
    /** Non-standard standalone launch indicator provided by iOS/macOS Safari Home Screen apps. */
    readonly standalone?: boolean;
  }
}
