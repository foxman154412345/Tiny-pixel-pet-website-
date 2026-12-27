/* Tiny Pixel Pet — relays toolbar icon clicks to the active tab so it can toggle the settings card. */
chrome.action.onClicked.addListener((tab) => {
  if (!tab || typeof tab.id !== "number") return;
  try {
    chrome.tabs.sendMessage(tab.id, { type: "TINY_PET_TOGGLE_PANEL" }, () => {
      // Pages like chrome:// or the Web Store have no content script; ignore that quietly.
      void chrome.runtime.lastError;
    });
  } catch (e) { /* ignore */ }
});
