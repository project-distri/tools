/**
 * @module lib/embed
 *
 * Embed detection and parent theme synchronization utilities matching
 * `distridash-tools` shared iframe bridge conventions (`scripts/embed-bridge.js`).
 */

export type ThemeMode = "dark" | "light";

/** Returns true when hosted inside `?embed=1` or `?embed=true`. */
export function isEmbedMode(search: string = typeof window !== "undefined" ? window.location.search : ""): boolean {
  try {
    const params = new URLSearchParams(search);
    const val = params.get("embed");
    return val === "1" || val === "true";
  } catch {
    return false;
  }
}

/** Validates whether a parent frame `postMessage` origin is allowed to update embed theme state. */
export function isAllowedParentThemeOrigin(origin: string, currentOrigin: string): boolean {
  if (!origin || !currentOrigin) return false;
  if (origin === currentOrigin) return true;
  try {
    const parsed = new URL(origin);
    const current = new URL(currentOrigin);
    if (
      parsed.hostname === "distridash.com" ||
      parsed.hostname === "www.distridash.com" ||
      parsed.hostname === "tools.distridash.com"
    ) {
      return parsed.protocol === "https:";
    }
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return parsed.protocol === current.protocol;
    }
    return false;
  } catch {
    return false;
  }
}

/** Subscribes to origin- & source-verified `distridash:theme` postMessages from an embed parent frame. */
export function subscribeToParentTheme(onTheme: (theme: ThemeMode) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = (event: MessageEvent) => {
    const expectedSource = window.parent && window.parent !== window ? window.parent : window;
    if (event.source && event.source !== expectedSource) return;
    if (!isAllowedParentThemeOrigin(event.origin, window.location.origin)) return;

    const data = event.data as { type?: unknown; theme?: unknown } | null;
    if (
      data &&
      data.type === "distridash:theme" &&
      (data.theme === "dark" || data.theme === "light")
    ) {
      onTheme(data.theme);
    }
  };

  window.addEventListener("message", handler);
  return () => window.removeEventListener("message", handler);
}
