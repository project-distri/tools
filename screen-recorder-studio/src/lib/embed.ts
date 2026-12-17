/**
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

/** Subscribes to `distridash:theme` postMessages from an embed parent frame. */
export function subscribeToParentTheme(onTheme: (theme: ThemeMode) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = (event: MessageEvent) => {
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
