/* Lane office add-on for T3 Code.
   T3 Code's own screen is untouched. This adds one small icon next to the
   icons at the top right; one click opens the office full screen.
   Ctrl+Shift+O does the same, Esc leaves. If the top bar cannot be found,
   a small "Office" tab on the right edge is shown instead.
   The office itself is served by the local lane-office feed. */
(() => {
  "use strict";
  if (window.__laneOffice) return;
  window.__laneOffice = true;
  const OFFICE = "http://127.0.0.1:4517";
  let frame = null, open = false, need = 0, working = 0, down = false, where = "starting";

  const style = document.createElement("style");
  style.textContent = `
    #lane-office-icon { position: fixed; z-index: 2147483000; display: none; align-items: center; justify-content: center;
      border: 0; border-radius: 7px; background: transparent; color: inherit; cursor: pointer; padding: 0;
      -webkit-app-region: no-drag; app-region: no-drag; opacity: .78; }
    #lane-office-icon:hover { background: rgba(128,128,128,.2); opacity: 1; }
    #lane-office-icon[data-down="1"] { opacity: .35; }
    #lane-office-icon .lane-office-dot { position: absolute; top: 2px; right: 2px; width: 8px; height: 8px; border-radius: 50%;
      background: #e08a00; box-shadow: 0 0 0 2px rgba(224,138,0,.3); display: none; }
    #lane-office-icon[data-alert="1"] .lane-office-dot { display: block; }
    #lane-office-icon[data-busy="1"]:not([data-alert="1"]) .lane-office-dot { display: block; background: #2f7fd6; box-shadow: none; width: 6px; height: 6px; }
    #lane-office-tab { position: fixed; right: 0; top: 46%; z-index: 2147483000; writing-mode: vertical-rl; display: none;
      padding: 12px 6px; border-radius: 10px 0 0 10px; border: 1px solid rgba(128,128,128,.35); border-right: 0;
      background: #fffaf1; color: #2a2622; font: 600 12px ui-sans-serif, system-ui, sans-serif; cursor: pointer;
      box-shadow: -2px 2px 10px rgba(0,0,0,.18); user-select: none; opacity: .82; }
    #lane-office-tab:hover { opacity: 1; }
    #lane-office-tab[data-alert="1"] { background: #e08a00; color: #fff; opacity: 1; }
    #lane-office-layer { position: fixed; inset: 0; z-index: 2147483001; background: #f3f4f6; display: none; }
    #lane-office-layer iframe { width: 100%; height: 100%; border: 0; display: block; }
  `;
  const icon = document.createElement("button");
  icon.id = "lane-office-icon"; icon.type = "button"; icon.setAttribute("aria-label", "Open the lane office full screen");
  icon.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="11" height="8" rx="1.5"/><path d="M13.5 11v3"/><path d="M3 14h18"/><path d="M5 14v7"/><path d="M19 14v7"/><circle cx="4.5" cy="6.5" r="2"/><path d="M4.5 8.5V11"/></svg><span class="lane-office-dot"></span>';
  const tab = document.createElement("button");
  tab.id = "lane-office-tab"; tab.type = "button"; tab.textContent = "Office";
  const layer = document.createElement("div");
  layer.id = "lane-office-layer";

  function show(next, fullScreen) {
    open = next;
    if (open && !frame) {
      const look = hostLook();                                    // the office follows T3 Code's light or dark look
      layer.style.background = look === "dark" ? "#0e1014" : "#f3f4f6";
      frame = document.createElement("iframe"); frame.src = OFFICE + "/" + (look ? "?t3=" + look : ""); frame.title = "Lane office"; frame.allow = "fullscreen"; layer.append(frame);
    }
    if (!open && frame) { frame.remove(); frame = null; }          // nothing keeps drawing while it is closed
    layer.style.display = open ? "block" : "none";
    if (open && fullScreen && layer.requestFullscreen) layer.requestFullscreen().catch(() => {});   // if refused it still fills the window
    if (!open && document.fullscreenElement === layer) document.exitFullscreen().catch(() => {});
    if (open && frame) frame.focus();
    place();
  }
  function hostLook() {
    for (const node of [document.body, document.documentElement]) {
      const m = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
      if (m && m.length >= 3 && (m.length < 4 || Number(m[3]) > 0.5)) return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 < 0.5 ? "dark" : "light";
    }
    return "";
  }
  function toggleFullScreen() {
    if (document.fullscreenElement === layer) document.exitFullscreen().catch(() => {});
    else if (layer.requestFullscreen) layer.requestFullscreen().catch(() => {});
  }
  icon.addEventListener("click", () => show(true, true));
  tab.addEventListener("click", () => show(true, true));
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") { e.preventDefault(); show(!open, true); }
    else if (open && e.key === "Escape") show(false);
  }, true);
  window.addEventListener("message", (e) => {
    if (e.origin !== OFFICE || !e.data || e.data.source !== "lane-office") return;
    if (e.data.type === "close") show(false);
    if (e.data.type === "fullscreen") toggleFullScreen();
    if (e.data.type === "open-thread" && typeof e.data.threadId === "string" && typeof e.data.environmentId === "string") {
      show(false);
      location.hash = "#/" + encodeURIComponent(e.data.environmentId) + "/" + encodeURIComponent(e.data.threadId);
    }
  });

  // Sit just left of the group of small icons at the top right, without touching T3 Code's own elements.
  function place() {
    const label = need ? need + (need === 1 ? " lane needs you" : " lanes need you") : working ? working + " working" : "nobody working";
    icon.title = "Office, full screen (Ctrl+Shift+O) · " + (down ? "feed not answering" : label);
    icon.dataset.alert = need ? "1" : "0"; icon.dataset.busy = working ? "1" : "0"; icon.dataset.down = down ? "1" : "0";
    tab.dataset.alert = need ? "1" : "0"; tab.textContent = need ? "Office · " + need + " need you" : "Office";
    if (open) { icon.style.display = "none"; tab.style.display = "none"; where = "office open"; return; }
    const buttons = [...document.querySelectorAll("button, [role=button]")].filter((b) => b !== icon && b !== tab).map((b) => b.getBoundingClientRect())
      .filter((r) => r.width >= 16 && r.width <= 44 && r.height >= 16 && r.height <= 44 && r.top >= 0 && r.bottom <= 64 && r.left > innerWidth * 0.5)
      .sort((a, b) => b.right - a.right);
    if (!buttons.length) { icon.style.display = "none"; tab.style.display = "block"; where = "edge tab, window " + innerWidth + "x" + innerHeight; return; }
    let group = [buttons[0]];
    for (const r of buttons.slice(1)) {
      const lastOne = group[group.length - 1];
      if (lastOne.left - r.right <= 20 && Math.abs((r.top + r.bottom) - (lastOne.top + lastOne.bottom)) < 16) group.push(r); else break;
    }
    const left = Math.min(...group.map((r) => r.left)), ref = group[0];
    const size = Math.round(Math.max(24, Math.min(32, ref.height)));
    icon.style.width = icon.style.height = size + "px";
    icon.style.left = Math.round(left - size - 6) + "px";
    icon.style.top = Math.round((ref.top + ref.bottom) / 2 - size / 2) + "px";
    icon.style.display = "flex"; tab.style.display = "none";
    where = "icon at " + icon.style.left + "," + icon.style.top + " beside " + group.length + " buttons, window " + innerWidth + "x" + innerHeight;
  }

  async function badge() {
    try {
      const state = await (await fetch(OFFICE + "/state.json?where=" + encodeURIComponent(where), { cache: "no-store" })).json();   // "where" lets the feed confirm the icon is showing
      need = state.people.filter((p) => p.state === "needs_you").length;
      working = state.people.filter((p) => p.state === "working" && !p.manager).length;
      down = false;
    } catch { down = true; }
    place();
  }
  function mount() {
    document.head.append(style); document.body.append(icon, tab, layer);
    badge(); setInterval(badge, 5000); setInterval(place, 700);
    window.addEventListener("resize", place);
    if (new URLSearchParams(location.search).get("lane-office") === "open") show(true, false);
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
