/**
 * @module companion-extension/popup
 *
 * MV3 browser-action popup controller for the DistriDash Studio Companion extension.
 * Dispatches lightweight tab commands (`toggle-blur`, `toggle-draw`) through the background
 * service worker (`target: "companion-sw"`) so overlay scripts are injected on demand only
 * into the active tab without persistent background overhead.
 */

/**
 * Queries the currently active tab in the focused browser window and asks the MV3 service
 * worker to inject/toggle the requested companion overlay tool on that tab.
 *
 * @param {string} command - Overlay command forwarded to `service-worker.js` (`"toggle-blur"` | `"toggle-draw"`).
 * @returns {Promise<void>}
 */
async function sendToActiveTab(command) {
  const statusEl = document.getElementById("status");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    if (statusEl) statusEl.textContent = "No active browser tab found.";
    return;
  }
  chrome.runtime.sendMessage(
    {
      target: "companion-sw",
      type: "companion-command",
      tabId: tab.id,
      command,
    },
    (resp) => {
      const runtimeErr = chrome.runtime.lastError;
      if (statusEl) {
        // Restricted URLs (e.g. chrome:// or extension stores) reject content script injection.
        statusEl.textContent =
          !runtimeErr && resp?.ok === true
            ? "Overlay active on tab — click Send to Studio when done."
            : runtimeErr?.message || resp?.error || "Cannot inject on browser internal pages.";
      }
    }
  );
}

// Toggle DOM element click-to-blur privacy mode on the active page.
document.getElementById("btn-blur")?.addEventListener("click", () => {
  void sendToActiveTab("toggle-blur");
});

// Toggle freehand screen annotation ink overlay on the active page.
document.getElementById("btn-draw")?.addEventListener("click", () => {
  void sendToActiveTab("toggle-draw");
});

// Launch the main Screen Studio web application in a new browser tab.
document.getElementById("btn-open")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://distridash.com/tools/screen-recorder-studio/" });
});
