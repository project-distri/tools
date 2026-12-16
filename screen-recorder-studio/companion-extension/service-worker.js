/**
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
      return await chrome.tabs.sendMessage(tabId, message);
    } catch {
      return { ok: false, error: "Page blocks content script injection." };
    }
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "companion-sw") return false;

  if (message.type === "companion-command") {
    const tabId = message.tabId;
    if (typeof tabId !== "number") {
      sendResponse({ ok: false });
      return false;
    }
    void (async () => {
      await chrome.storage.session.set({
        [COMPANION_STATE_KEY]: { active: true, mode: message.mode ?? "toolbar" },
      });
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
      for (const tab of studioTabs) {
        if (typeof tab.id === "number") {
          chrome.tabs.sendMessage(tab.id, {
            target: "companion-studio-tab",
            type: "telemetry-bundle",
            payload: message.payload,
          }).catch(() => undefined);
        }
      }
      sendResponse({ ok: true, delivered: studioTabs.length });
    })();
    return true;
  }

  return false;
});
