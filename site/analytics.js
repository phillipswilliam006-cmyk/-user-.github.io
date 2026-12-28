// Optional, free, privacy-friendly visitor stats via GoatCounter (no cookies, no personal data).
// Turn on by putting your GoatCounter code in config.js. With no code set, nothing loads.
(function () {
  var code = (window.RR_CONFIG || {}).goatcounter;
  window.rrTrack = function () {};
  if (!code) return;
  var s = document.createElement("script");
  s.async = true;
  s.src = "https://gc.zgo.at/count.js";
  s.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
  document.head.appendChild(s);
  window.rrTrack = function (name, title) {
    try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: title || name, event: true }); } catch (e) {}
  };
  // Clicks out to rink schedules are the best sign the site is useful.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-out],a[data-feed]");
    if (a) window.rrTrack((a.hasAttribute("data-feed") ? "feed/" : "out/") + a.hostname);
  });
})();
