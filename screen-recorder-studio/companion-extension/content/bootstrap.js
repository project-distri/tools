/**
 * @module companion-extension/content/bootstrap
 *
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

  const isTrustedStudioOrigin = () => {
    const { hostname, protocol } = window.location;
    if (protocol === "https:") {
      return (
        hostname === "distridash.com" ||
        hostname === "www.distridash.com" ||
        hostname === "tools.distridash.com"
      );
    }
    if (protocol === "http:") {
      return hostname === "localhost" || hostname === "127.0.0.1";
    }
    return false;
  };

  let overlayModule = null;
  let overlayModulePromise = null;
  const pendingMessages = [];
  const seenBundleIds = new Set();

  const ensureOverlayLoaded = () => {
    if (overlayModule) return Promise.resolve(overlayModule);
    if (!overlayModulePromise) {
      let overlayUrl;
      try {
        overlayUrl = chrome.runtime.getURL("content/overlay.js");
      } catch (err) {
        // Extension context invalidated after reload/update; reject cleanly without hanging.
        return Promise.reject(err);
      }
      overlayModulePromise = import(overlayUrl)
        .then(async (mod) => {
          overlayModule = mod;
          const queued = pendingMessages.splice(0, pendingMessages.length);
          await mod.initCompanionOverlay(queued);
          return mod;
        })
        .catch((err) => {
          // Clear rejected promise so future user clicks can retry loading cleanly.
          overlayModulePromise = null;
          throw err;
        });
    }
    return overlayModulePromise;
  };

  try {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || sender?.id !== chrome.runtime.id) return false;

    if (message.target === "companion-overlay") {
      sendResponse({ ok: true });
      if (overlayModule) {
        void overlayModule.initCompanionOverlay([message]);
      } else {
        pendingMessages.push(message);
        void ensureOverlayLoaded().catch(() => undefined);
      }
      return false;
    }

    if (message.target === "companion-studio-tab" && message.type === "telemetry-bundle") {
      sendResponse({ ok: true });
      const bundleId = message.payload?.bundleId;
      if (bundleId) {
        if (seenBundleIds.has(bundleId)) return false;
        seenBundleIds.add(bundleId);
        if (seenBundleIds.size > 100) {
          const oldest = seenBundleIds.values().next().value;
          if (oldest) seenBundleIds.delete(oldest);
        }
      }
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
  } catch {
    // Extension context invalidated after reload/update
  }

  if (isTrustedStudioOrigin()) {
    document.documentElement.setAttribute(INSTALLED_ATTR, "true");
    window.dispatchEvent(new CustomEvent(READY_EVENT, { detail: { version: "1.0.0" } }));
  }
})();
