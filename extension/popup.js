chrome.storage.local.get(["movingon_last_batch_count"], (data) => {
  const el = document.getElementById("status");
  if (el && data.movingon_last_batch_count) {
    el.textContent = `Ready · Last auto-post batch: ${data.movingon_last_batch_count} listings`;
  }
});

document.getElementById("openApp")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://movingon-nine.vercel.app/portal" });
});
