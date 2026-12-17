/**
 * @module companion-extension/service-worker
 *
 * MV3 Background Service Worker for DistriDash Studio Companion.
 * Stays idle unless toggled via popup or Studio page signal, then injects the
 * Shadow DOM companion overlay and relays click/mask telemetry between tabs.
 */
const STUDIO_TAB_PATTERNS = [
  "https://distridash.com/*",
  "https://*.distridash.com/*",
  "http://localhost/*",
  "http://127.0.0.1/*",
];

const COMPANION_STATE_KEY = "distridash_companion_state_v1";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.session?.setAccessLevel?.({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }).catch(() => undefined);
});

async function ensureBootstrapInjected(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/bootstrap.js"],
    });
  } catch {
    // Restricted pages (chrome://, Chrome Web Store) cannot be scripted cleanly.
  }
}

async function sendTabCommand(tabId, message) {
  try {
    const resp = await chrome.tabs.sendMessage(tabId, message);
    if (resp && resp.ok) return resp;
  } catch {
    await ensureBootstrapInjected(tabId);
    try {
      const retryResp = await chrome.tabs.sendMessage(tabId, message);
      if (retryResp && retryResp.ok) return retryResp;
    } catch {
      return { ok: false, error: "Page blocks content script injection." };
    }
  }
  return { ok: false, error: "Content script did not acknowledge command." };
}

const ALLOWED_OVERLAY_COMMANDS = new Set(["toggle-blur", "toggle-draw", "show-toolbar"]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target !== "companion-sw") return false;

  if (message.type === "companion-command") {
    // Reject commands sent from arbitrary web content scripts; only trusted extension pages/popup may trigger overlays.
    if (sender?.tab || !ALLOWED_OVERLAY_COMMANDS.has(message.command)) {
      sendResponse({ ok: false, error: "Unauthorized companion command source." });
      return false;
    }
    const tabId = message.tabId;
    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "Missing target tab id." });
      return false;
    }
    void (async () => {
      try {
        await chrome.storage.session?.set?.({
          [COMPANION_STATE_KEY]: { active: true, mode: message.mode ?? "toolbar" },
        });
      } catch {
        // Non-fatal in private windows or restricted storage contexts
      }
      const res = await sendTabCommand(tabId, {
        target: "companion-overlay",
        type: message.command,
        payload: message.payload,
      });
      sendResponse(res);
    })();
    return true;
  }

  if (message.type === "relay-telemetry-to-studio") {
    void (async () => {
      const studioTabs = await chrome.tabs.query({ url: STUDIO_TAB_PATTERNS });
      let delivered = 0;
      await Promise.all(
        studioTabs.map(async (tab) => {
          if (typeof tab.id !== "number") return;
          try {
            const resp = await chrome.tabs.sendMessage(tab.id, {
              target: "companion-studio-tab",
              type: "telemetry-bundle",
              payload: message.payload,
            });
            if (resp && resp.ok) delivered += 1;
          } catch {
            // Tab lacks active content listener
          }
        })
      );
      sendResponse({ ok: true, delivered });
    })();
    return true;
  }

  return false;
});
