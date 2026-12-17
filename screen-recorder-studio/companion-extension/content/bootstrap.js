/**
 * Lightweight MV3 Content Bootstrap (< 3 KB) injected idempotently.
 * - Advertises `data-distridash-extension-installed="true"` on DistriDash origins.
 * - Dynamically imports `content/overlay.js` ONLY when activated so normal pages incur
 *   zero React/Canvas overhead.
 * - Validates and relays origin-safe `window.postMessage` / Studio telemetry packets.
 */
(() => {
  const BOOTSTRAP_FLAG = "__distriDashExtensionBootstrap";
  if (globalThis[BOOTSTRAP_FLAG] === true) return;
  globalThis[BOOTSTRAP_FLAG] = true;

  const INSTALLED_ATTR = "data-distridash-extension-installed";
  const READY_EVENT = "distridash-extension-ready";
  const COMPANION_CHANNEL = "distridash-companion-telemetry";

  const isTrustedStudioOrigin = () => {
    const { hostname, protocol } = window.location;
    if (protocol !== "http:" && protocol !== "https:") return false;
    return (
      hostname === "distridash.com" ||
      hostname.endsWith(".distridash.com") ||
      hostname === "localhost" ||
      hostname === "127.0.0.1"
    );
  };

  let overlayModulePromise = null;
  const pendingMessages = [];

  const ensureOverlayLoaded = () => {
    if (!overlayModulePromise) {
      const overlayUrl = chrome.runtime.getURL("content/overlay.js");
      overlayModulePromise = import(overlayUrl).then(async (mod) => {
        await mod.initCompanionOverlay(pendingMessages);
        pendingMessages.length = 0;
        return mod;
      });
    }
    return overlayModulePromise;
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) return false;

    if (message.target === "companion-overlay") {
      sendResponse({ ok: true });
      pendingMessages.push(message);
      void ensureOverlayLoaded().then((mod) => mod.handleOverlayMessage?.(message));
      return false;
    }

    if (message.target === "companion-studio-tab" && message.type === "telemetry-bundle") {
      sendResponse({ ok: true });
      if (isTrustedStudioOrigin()) {
        window.postMessage(
          {
            source: "distridash-companion-extension",
            version: 1,
            type: "telemetry-bundle",
            payload: message.payload,
          },
          window.location.origin
        );
      }
      return false;
    }

    return false;
  });

  if (isTrustedStudioOrigin()) {
    document.documentElement.setAttribute(INSTALLED_ATTR, "true");
    window.dispatchEvent(new CustomEvent(READY_EVENT, { detail: { version: "1.0.0" } }));

    // Also bridge BroadcastChannel telemetry across same-origin tabs smoothly
    try {
      const bc = new BroadcastChannel(COMPANION_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev.data && ev.data.source === "distridash-companion-extension") {
          window.postMessage(ev.data, window.location.origin);
        }
      };
    } catch {
      // Ignore if BroadcastChannel unavailable
    }
  }
})();
