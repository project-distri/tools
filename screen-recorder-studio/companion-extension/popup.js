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
      if (statusEl) {
        statusEl.textContent = resp?.ok
          ? "Overlay active on tab — click Send to Studio when done."
          : resp?.error || "Cannot inject on browser internal pages.";
      }
    }
  );
}

document.getElementById("btn-blur")?.addEventListener("click", () => {
  void sendToActiveTab("toggle-blur");
});

document.getElementById("btn-draw")?.addEventListener("click", () => {
  void sendToActiveTab("toggle-draw");
});

document.getElementById("btn-open")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://distridash.com/tools/screen-recorder-studio/" });
});
