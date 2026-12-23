// Only the production Visuals guide. No tab, text sample, artwork or playback data.
(() => {
  if (location.origin !== "https://dev.byebyebryan.com" ||
      !["/raster90/", "/raster90/index.html"].includes(location.pathname) ||
      window.top !== window || navigator.globalPrivacyControl ||
      navigator.doNotTrack === "1" || window.doNotTrack === "1") return;

  function count(code) {
    try {
      fetch("https://yupu-events.byebyebryan.com/api/event", {
        method: "POST", body: code, keepalive: true, credentials: "omit",
        referrerPolicy: "no-referrer", redirect: "error",
      }).catch(() => {});
    } catch { /* Keep the guide usable when counters are unavailable. */ }
  }

  function start() {
    count("raster");
    document.addEventListener("click", event => {
      if (!event.isTrusted || event.defaultPrevented || event.button !== 0) return;
      const code = event.target.closest("a[data-count]")?.dataset.count;
      if (code === "raster-github" || code === "raster-install") count(code);
    });
  }
  if (document.prerendering) document.addEventListener("prerenderingchange", start, { once: true });
  else start();
})();
