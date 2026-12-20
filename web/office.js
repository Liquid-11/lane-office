/* Lane office. Shows the T3 Code threads as a live office floor: who is working,
   who is waiting for you, who was cut off and whose work is in.
   Plain 2D canvas only (no 3D graphics), so it works with graphics
   acceleration switched off. Reads /state.json from the local feed.

   Showing threads as an office (a glass room for the control thread, waiting
   at its door, a details sheet) follows the idea of T3 Office by Felix
   Gollnhuber (MIT licence, github.com/felixgollnhuber/t3-office).
   The design and the code here are our own. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("scene"), ctx = canvas.getContext("2d");
  const TW = 64, TH = 32, ZS = 30;          // tile width, tile height, pixels per unit of height
  const SANS = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const view = { s: 1, ox: 0, oy: 0, auto: true };
  const embedded = window.parent !== window;
  const params = new URLSearchParams(location.search);
  const store = {
    get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
  };
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  let W = 0, H = 0, dpr = 1, dark = false, lightsOut = false;
  let themeMode = params.get("theme") || store.get("lane-office-theme", "auto");
  let boardsOpen = params.has("boards") ? params.get("boards") !== "0" : store.get("lane-office-boards", window.innerWidth >= 1280 ? "1" : "0") === "1";
  let rosterOpen = params.has("list") ? params.get("list") !== "0" : store.get("lane-office-list", window.innerWidth >= 1760 ? "1" : "0") === "1";

  const STATE = { working: "#3b82f6", needs_you: "#f59e0b", cut_off: "#ef4444", done: "#22c55e", waiting: "#14b8a6", stopped: "#94a3b8", new: "#94a3b8" };
  const WORD = { working: "Working", needs_you: "Waiting for you", cut_off: "Cut off", done: "Finished", stopped: "Stopped", new: "Not started" };
  const KIND = { terminal: "#22c55e", edit: "#f59e0b", read: "#3b82f6", web: "#8b5cf6", ask: "#f59e0b", talk: "#14b8a6", notes: "#c2704d", write: "#64748b", tidy: "#94a3b8", other: "#94a3b8" };

  const THEMES = {
    light: {
      planks: ["#ead9be", "#e6d3b5", "#eedfc6"], seam: "rgba(120,90,50,.10)", slab: "#d3bd98", slabSide: "#c2aa83",
      wall: "#f5f3ee", wallSide: "#e9e6df", wallCap: "#d9d3c7", skirting: "#d5cdbf", frame: "#fbfaf7", sky: ["#bfdcf2", "#e3f0f9"], pane: "#cfe3f3",
      rugs: [["#d6e3d7", "#bcd0be"], ["#d7deea", "#bdc8da"], ["#eadccb", "#d9c6ae"], ["#e4e0c6", "#d2cca6"]], office: ["#dedce9", "#c7c3da"], lounge: ["#f0e2cd", "#dfcbac"],
      zoneText: "rgba(60,50,35,.42)", waitFill: "rgba(245,158,11,.14)", waitLine: "rgba(245,158,11,.6)", waitIdle: "rgba(60,50,35,.16)",
      deskTop: "#f4efe6", desk: "#d8c3a1", deskLeg: "#c4ab85", chair: "#5f7a80", monitor: "#20242c", screenOff: "#2c323d", keys: "#b9bec8", paper: "#fbf9f4", contact: "rgba(70,50,20,.10)",
      glass: "rgba(130,175,205,.14)", glassLine: "#55626b", sofa: "#c98672", counter: "#b58c66", counterTop: "#ece2d0", machine: "#454b57",
      plant: ["#4a8a59", "#5fa36c", "#7cbb85"], pot: "#e4e0d8", shelf: "#b08a5e", spines: ["#c0564b", "#4a7fb5", "#d3a03d", "#5a9a6a", "#7b68a6", "#e9e4d8", "#3f8f8f"], lamp: "#efe6d2",
      ink: "#2b303b", pick: "#8d9099", chip: "#ffffff", chipBorder: "rgba(40,35,25,.20)", chipText: "#1c1f26", chipMuted: "#6b6f78", chipShadow: "rgba(60,45,20,.14)",
      alertBg: "#fffbeb", alertText: "#b45309", infoBg: "#eef5ff", infoBorder: "#b9d3fb", infoText: "#1d4ed8", dim: "rgba(40,36,48,.45)",
      boardFace: "#ffffff", boardFrame: "#b9b1a2", boardInk: "#4b5563", boardMark: "#cfd4dc", clockFace: "#ffffff", clockInk: "#2b303b",
    },
    dark: {
      planks: ["#3a3028", "#362c25", "#3f342b"], seam: "rgba(0,0,0,.20)", slab: "#211c18", slabSide: "#191512",
      wall: "#2d323c", wallSide: "#262b34", wallCap: "#3e4451", skirting: "#20242b", frame: "#474e5c", sky: ["#101a36", "#22305c"], pane: "#182346",
      rugs: [["#2a3a36", "#3b504a"], ["#2b3446", "#3d4a61"], ["#40362c", "#56493c"], ["#38382c", "#4c4c3a"]], office: ["#2f3146", "#454862"], lounge: ["#41362c", "#584a3c"],
      zoneText: "rgba(235,238,245,.40)", waitFill: "rgba(245,158,11,.13)", waitLine: "rgba(245,158,11,.55)", waitIdle: "rgba(235,238,245,.16)",
      deskTop: "#64594d", desk: "#51473d", deskLeg: "#3f3730", chair: "#41595f", monitor: "#0d0f13", screenOff: "#171a21", keys: "#373b43", paper: "#8a8175", contact: "rgba(0,0,0,.30)",
      glass: "rgba(150,190,230,.07)", glassLine: "#8a94a0", sofa: "#80574a", counter: "#5d4838", counterTop: "#6f665b", machine: "#1c1f26",
      plant: ["#2c5a3c", "#3a7049", "#4d8a5c"], pot: "#565d6b", shelf: "#5e4a33", spines: ["#8a4039", "#365d86", "#96732d", "#3f6d4b", "#584b79", "#8c877c", "#2d6666"], lamp: "#ffe2a0",
      ink: "#e7e9ee", pick: "#808692", chip: "#1c1f27", chipBorder: "rgba(255,255,255,.16)", chipText: "#f3f4f6", chipMuted: "#a0a5b0", chipShadow: "rgba(0,0,0,.42)",
      alertBg: "#2a2008", alertText: "#fbbf24", infoBg: "#14213a", infoBorder: "#23427a", infoText: "#9cc2ff", dim: "rgba(6,7,12,.55)",
      boardFace: "#f1f3f6", boardFrame: "#565d6b", boardInk: "#394150", boardMark: "#b6bdc9", clockFace: "#f1f3f6", clockInk: "#2b303b",
    },
  };
  let T = THEMES.light;

  /* ---------- drawing basics ---------- */
  const px = (x, y, z = 0) => [view.ox + ((x - y) * TW / 2) * view.s, view.oy + ((x + y) * TH / 2 - z * ZS) * view.s];
  const shades = new Map();
  function shade(col, f) {
    const key = col + "|" + f;
    let out = shades.get(key);
    if (out) return out;
    let r, g, b;
    if (col[0] === "#") { const n = parseInt(col.slice(1), 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
    else { [r, g, b] = col.match(/\d+/g).map(Number); }
    const mix = (c) => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f);
    out = `rgb(${mix(r)},${mix(g)},${mix(b)})`;
    shades.set(key, out);
    return out;
  }
  function quad(a, b, c, d, fill, seam = true) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (seam) { ctx.strokeStyle = fill; ctx.lineWidth = 0.7; ctx.stroke(); }
  }
  function box(x, y, z, w, d, h, col, top) {
    const A = px(x, y, z + h), B = px(x + w, y, z + h), C = px(x + w, y + d, z + h), D = px(x, y + d, z + h);
    const E = px(x, y + d, z), F = px(x + w, y + d, z), G = px(x + w, y, z);
    quad(D, C, F, E, col);
    quad(C, B, G, F, shade(col, -0.14));
    quad(A, B, C, D, top || shade(col, 0.12));
  }
  function line(a, b, color, width) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = color; ctx.lineWidth = width * view.s; ctx.stroke(); }
  function floorQuad(x0, y0, x1, y1, fill) { quad(px(x0, y0), px(x1, y0), px(x1, y1), px(x0, y1), fill, false); }
  function rug(x0, y0, x1, y1, fill, edge, dash) {
    const r = 0.4, P = (x, y) => px(x, y, 0);
    ctx.beginPath();
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (let i = 0; i < 4; i++) {
      const [cx, cy] = corners[i], [nx, ny] = corners[(i + 1) % 4], [bx, by] = corners[(i + 3) % 4];
      const from = P(cx + Math.sign(bx - cx) * r, cy + Math.sign(by - cy) * r);
      const to = P(cx + Math.sign(nx - cx) * r, cy + Math.sign(ny - cy) * r);
      const c = P(cx, cy);
      if (i === 0) ctx.moveTo(from[0], from[1]); else ctx.lineTo(from[0], from[1]);
      ctx.quadraticCurveTo(c[0], c[1], to[0], to[1]);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (dash) ctx.setLineDash([5 * view.s, 4 * view.s]);
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5 * view.s; ctx.stroke(); ctx.setLineDash([]);
  }
  // Draw flat things on a surface. Local units: 32 across one tile, 30 up one unit of height.
  function onWallX(x, y, z, fn) { const p = px(x, y, z); ctx.save(); ctx.transform(view.s, 0.5 * view.s, 0, view.s, p[0], p[1]); fn(); ctx.restore(); }
  function onFloor(x, y, fn) { const p = px(x, y, 0); ctx.save(); ctx.transform(view.s, 0.5 * view.s, -view.s, 0.5 * view.s, p[0], p[1]); fn(); ctx.restore(); }
  function floorText(x, y, text, color) {
    onFloor(x, y, () => { ctx.fillStyle = color || T.zoneText; ctx.font = `600 9.5px ${SANS}`; if ("letterSpacing" in ctx) ctx.letterSpacing = "1.3px"; ctx.textBaseline = "bottom"; ctx.fillText(text.toUpperCase(), 0, 0); });
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }

  const glows = [];
  function glow(x, y, z, radius, color, strength = 1) { if (dark) glows.push({ p: px(x, y, z), r: radius * view.s, color, strength }); }
  function hexRgb(hex) { const n = parseInt(hex.slice(1), 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; }
  function hash(text) { let h = 2166136261; for (const ch of String(text)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ---------- people ---------- */
  const SKIN = ["#f0c8a0", "#e2ab7d", "#c98d5c", "#a06a40", "#7d4f2f"];
  const HAIR = ["#2a211b", "#4a3324", "#7a5230", "#b08a4a", "#1d1d24", "#6e7178"];
  const SHIRT = ["#5b84d6", "#d8785c", "#3d9488", "#c7902f", "#8a6cc0", "#cc6688", "#5d9a5d", "#4f6f93", "#b5654a", "#3f88a8", "#9a7a3a", "#7a6aa8"];
  const TROUSERS = ["#343b4a", "#3d3832", "#2e3d42", "#45405a"];
  function lookFor(info) {
    const h = hash(info.id);
    return {
      skin: SKIN[h % SKIN.length], hair: info.manager ? "#8e9097" : HAIR[(h >>> 4) % HAIR.length], trousers: TROUSERS[(h >>> 8) % TROUSERS.length],
      cut: info.manager ? 0 : (h >>> 16) % 3,
      shirt: info.manager ? "#3a4050" : SHIRT[(info.number != null ? info.number * 5 + 2 : h >>> 12) % SHIRT.length],
    };
  }
  function sideways(col, cx, half) { const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0); g.addColorStop(0, shade(col, 0.14)); g.addColorStop(1, shade(col, -0.16)); return g; }

  function limb(x0, y0, x1, y1, width, color) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineCap = "round"; ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(); ctx.lineCap = "butt"; }
  function pad(x, y, w, h, r, fill) { roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); }
  function disc(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = fill; ctx.fill(); }
  // A person: shoes, legs, a torso with arms, a neck, a head and one of three haircuts. No face, on purpose.
  // Standing (walking swings arms and legs), sitting on the sofa, or at a desk seen from behind with hands on the keys.
  // Returns the point above the head.
  function figure(x, y, look, o = {}) {
    const k = view.s * (o.big ? 1.2 : 1.12), u = (n) => n * k, p = px(x, y, o.seated ? 0.32 : 0);
    const cx = p[0], cy = p[1] - (o.bob || 0) * view.s, step = o.step || 0;
    const shirt = sideways(look.shirt, cx, u(6.5)), sleeve = shade(look.shirt, -0.14), legA = look.trousers, legB = shade(look.trousers, -0.18);
    const skin = look.skin, shoe = dark ? "#15171c" : "#2a2d35";
    let top;                                                // the height of the shoulders
    if (o.seated && o.back) {
      top = cy - u(14.5);
      const tap = o.typing ? Math.sin(o.typing) * 0.8 : 0, tap2 = o.typing ? Math.cos(o.typing * 1.3) * 0.8 : 0;
      limb(cx - u(1.5), top + u(4.5), cx + u(6.5), top + u(0.5 + tap2), u(3.1), sleeve); disc(cx + u(7.2), top + u(0.2 + tap2), u(1.6), skin);
      pad(cx - u(6.3), top, u(12.6), u(16), u(5), shirt);
      limb(cx + u(5.2), top + u(4.2), cx + u(11.2), top + u(2.2 + tap), u(3.1), sleeve); disc(cx + u(12), top + u(1.9 + tap), u(1.6), skin);
    } else if (o.seated) {
      top = cy - u(14.5);
      pad(cx - u(5.5), cy - u(3.5), u(4.9), u(10), u(2.2), legA); pad(cx + u(0.6), cy - u(3.5), u(4.9), u(10), u(2.2), legB);
      ctx.beginPath(); ctx.ellipse(cx - u(3.1), cy + u(6.6), u(2.9), u(1.5), 0, 0, 7); ctx.ellipse(cx + u(3.1), cy + u(6.6), u(2.9), u(1.5), 0, 0, 7); ctx.fillStyle = shoe; ctx.fill();
      limb(cx - u(6.8), top + u(3), cx - u(6.1), top + u(10.5), u(3.1), sleeve); limb(cx + u(6.8), top + u(3), cx + u(6.1), top + u(10.5), u(3.1), sleeve);
      pad(cx - u(6.3), top, u(12.6), u(14), u(5), shirt);
      disc(cx - u(5.6), top + u(11.3), u(1.6), skin); disc(cx + u(5.6), top + u(11.3), u(1.6), skin);
    } else {
      top = cy - u(25.5);
      const liftA = Math.max(0, step) * u(2.2), liftB = Math.max(0, -step) * u(2.2), swing = step * u(1.5);
      ctx.beginPath(); ctx.ellipse(cx - u(2.9), cy - liftA, u(2.9), u(1.5), 0, 0, 7); ctx.fillStyle = shoe; ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + u(2.9), cy - liftB, u(2.9), u(1.5), 0, 0, 7); ctx.fill();
      pad(cx - u(5.1), cy - u(13.5), u(4.6), u(13) - liftA, u(2), legA); pad(cx + u(0.5), cy - u(13.5), u(4.6), u(13) - liftB, u(2), legB);
      limb(cx - u(6.9), top + u(3), cx - u(7.4) - swing, top + u(11.5), u(3.1), sleeve); disc(cx - u(7.5) - swing, top + u(12.6), u(1.6), skin);
      limb(cx + u(6.9), top + u(3), cx + u(7.4) + swing, top + u(11.5), u(3.1), sleeve); disc(cx + u(7.5) + swing, top + u(12.6), u(1.6), skin);
      pad(cx - u(6.3), top, u(12.6), u(14.5), u(4.8), shirt);
    }
    const hx = cx + (o.seated && o.back ? u(0.9) : 0), hy = top - u(6), r = u(4.7), hair = sideways(look.hair, hx, r);
    pad(hx - u(1.7), top - u(2.4), u(3.4), u(3.6), u(1), shade(skin, -0.14));                  // neck
    if (look.cut === 1 && !o.back) pad(hx - r * 1.14, hy - r * 0.5, r * 2.28, r * 2.2, r * 0.8, hair);        // long hair falls behind the head
    disc(hx, hy, r, sideways(skin, hx, r));
    if (o.back) {                                                                              // from behind: hair, and a little cheek on the far side
      ctx.save(); ctx.beginPath(); ctx.arc(hx, hy, r * 1.06, 0, 7); ctx.clip();
      disc(hx - r * 0.22, hy - r * 0.16, r * 1.08, hair); ctx.restore();
      if (look.cut === 1) pad(hx - r * 1.12, hy - r * 0.4, r * 2.0, r * 2.15, r * 0.8, hair);
    } else {
      ctx.beginPath(); ctx.arc(hx, hy, r * 1.06, Math.PI * 1.1, Math.PI * 1.9); ctx.closePath(); ctx.fillStyle = hair; ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy - r * 0.02, r * 1.06, Math.PI * 0.98, Math.PI * 1.22); ctx.lineTo(hx - r * 0.55, hy - r * 0.42); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy - r * 0.02, r * 1.06, Math.PI * 1.78, Math.PI * 2.02); ctx.lineTo(hx + r * 0.55, hy - r * 0.42); ctx.closePath(); ctx.fill();
    }
    if (look.cut === 2) disc(hx - r * 0.15, hy - r * 1.12, r * 0.46, hair);                    // a bun
    return [cx, hy - r - (look.cut === 2 ? r * 0.5 : 0) - 4 * view.s];
  }
  function ringAt(x, y, color, grow, alpha, width = 2) {
    const p = px(x, y);
    ctx.beginPath(); ctx.ellipse(p[0], p[1], (14 + grow * 8) * view.s, (7 + grow * 4) * view.s, 0, 0, 7);
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width * view.s; ctx.stroke(); ctx.globalAlpha = 1;
  }
  function contact(x, y, size = 11) {                 // a soft shadow where something meets the floor
    const p = px(x, y), r = size * 1.25 * view.s;
    ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(1, 0.5);
    const g = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r); g.addColorStop(0, T.contact); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.restore();
  }
  // A round, upright shape (pots, lamp shades): r0 at the bottom, r1 at the top, in tiles.
  function round(x, y, z, r0, r1, h, col) {
    const a = px(x, y, z), b = px(x, y, z + h), k = 45.25 * view.s, x0 = r0 * k, x1 = r1 * k;
    ctx.beginPath(); ctx.moveTo(a[0] - x0, a[1]); ctx.lineTo(b[0] - x1, b[1]); ctx.lineTo(b[0] + x1, b[1]); ctx.lineTo(a[0] + x0, a[1]);
    ctx.ellipse(a[0], a[1], x0, x0 / 2, 0, 0, Math.PI); ctx.closePath();
    ctx.fillStyle = sideways(col, a[0], Math.max(x0, x1)); ctx.fill();
    ctx.beginPath(); ctx.ellipse(b[0], b[1], x1, x1 / 2, 0, 0, 7); ctx.fillStyle = shade(col, 0.16); ctx.fill();
    return b;
  }

  /* ---------- furniture ---------- */
  const LEAVES = [[-7, -3, 8, 0], [7, -4, 8, 0], [0, -1, 9, 0], [-4, -11, 8, 1], [5, -12, 8, 1], [0, -8, 8, 1], [-1, -18, 7, 2], [3, -15, 6, 2]];
  function plant(x, y, big) {
    contact(x, y, 13);
    const top = round(x, y, 0, 0.14, 0.19, big ? 0.42 : 0.34, T.pot), k = view.s * (big ? 1.18 : 0.95);
    for (const [dx, dy, r, c] of big ? LEAVES : LEAVES.slice(0, 6)) {
      const cx = top[0] + dx * k, cy = top[1] + (dy - 5) * k, g = ctx.createRadialGradient(cx - r * k * 0.35, cy - r * k * 0.4, r * k * 0.1, cx, cy, r * k);
      g.addColorStop(0, shade(T.plant[c], 0.18)); g.addColorStop(1, shade(T.plant[c], -0.1));
      ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, 7); ctx.fillStyle = g; ctx.fill();
    }
  }
  function lamp(x, y) {
    contact(x, y, 8);
    round(x, y, 0, 0.13, 0.11, 0.04, "#6d7282");
    line(px(x, y, 0.04), px(x, y, 1.4), "#7b8090", 2);
    round(x, y, 1.36, 0.2, 0.12, 0.3, T.lamp);
    if (!lightsOut) glow(x, y, 1.5, 120, "255,214,150", 0.4);
  }
  function unmerged(info) { return info.state === "done" && !info.merged && Boolean(info.saved || info.unsaved); }
  function tone(info) { return unmerged(info) ? STATE.waiting : STATE[info.state] || STATE.stopped; }

  // The screen shows, at a glance, what the lane is doing.
  function screen(cell, info, t) {
    const w = 26.9, h = 15;
    onWallX(cell.mx - 0.42, cell.dy + 0.161, 1.15, () => {
      const state = info && !lightsOut ? info.state : "new";
      ctx.fillStyle = T.screenOff; ctx.fillRect(0, 0, w, h);
      if (state === "working") {
        ctx.fillStyle = "#101a2b"; ctx.fillRect(0, 0, w, h);
        const tints = ["#7fb2ff", "#a9cbff", "#5a93ea", "#d5e5ff"], shift = Math.floor(t * 1.6 + cell.seed % 7);
        for (let r = 0; r < 5; r++) {
          const s = hash((r + shift) + ":" + cell.seed); let u = 2 + (s % 3) * 1.6;
          for (let n = 0; n < 3 && u < w - 3; n++) { const len = 2.5 + ((s >>> (n * 5)) % 6); ctx.fillStyle = tints[(s >>> (n * 3)) % 4]; ctx.fillRect(u, 2 + r * 2.5, Math.min(len, w - 2 - u), 1.2); u += len + 1.3; }
        }
      } else if (state === "needs_you") {
        ctx.fillStyle = "#3a2a08"; ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 4); ctx.fillStyle = STATE.needs_you; ctx.fillRect(w / 2 - 6, h / 2 - 1.3, 12, 2.6); ctx.globalAlpha = 1;
      } else if (state === "cut_off") {
        ctx.fillStyle = STATE.cut_off; ctx.fillRect(w - 5, h - 4.5, 2.6, 2.6);
      } else if (state === "done" && info.merged) {
        ctx.strokeStyle = "#57c98a"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(w / 2 - 4, h / 2); ctx.lineTo(w / 2 - 1, h / 2 + 3); ctx.lineTo(w / 2 + 5, h / 2 - 3.5); ctx.stroke();
      } else if (state === "done" && unmerged(info)) {
        ctx.fillStyle = STATE.waiting; ctx.fillRect(w / 2 - 5, h / 2 - 1, 10, 2);
      }
    });
    if (info && !lightsOut && (info.state === "working" || info.state === "needs_you")) glow(cell.mx, cell.dy + 0.6, 0.9, 58, hexRgb(STATE[info.state]), 0.4);
  }
  function deskCell(cell, t) {
    const actor = cell.actor, info = actor && actor.info, w = cell.w, dx = cell.dx, dy = cell.dy, mx = cell.mx;
    floorQuad(dx + 0.06, dy + 0.12, dx + w + 0.14, dy + 0.92, T.contact);
    box(dx, dy, 0, 0.07, 0.75, 0.5, T.deskLeg); box(dx + w - 0.07, dy, 0, 0.07, 0.75, 0.5, T.deskLeg);
    box(dx + 0.07, dy + 0.05, 0.12, w - 0.14, 0.04, 0.38, T.desk);
    box(dx - 0.03, dy - 0.03, 0.5, w + 0.06, 0.81, 0.06, T.desk, T.deskTop);
    box(mx - 0.05, dy + 0.1, 0.56, 0.1, 0.08, 0.1, T.monitor);
    box(mx - 0.45, dy + 0.1, 0.62, 0.9, 0.06, 0.56, T.monitor);
    screen(cell, info, t);
    if (cell.wide) { box(mx + 0.56, dy + 0.14, 0.62, 0.5, 0.05, 0.38, T.monitor); box(mx - 1.0, dy + 0.3, 0.56, 0.32, 0.24, 0.05, T.keys); }
    box(mx - 0.28, dy + 0.44, 0.56, 0.56, 0.16, 0.02, T.keys);
    if (cell.seed % 3 === 0) box(dx + 0.12, dy + 0.42, 0.56, 0.09, 0.09, 0.1, T.paper);
    if (cell.seed % 4 === 1) box(dx + w - 0.42, dy + 0.36, 0.56, 0.28, 0.22, 0.04, T.paper);
    // chair, person, chair back
    box(cell.seat[0] - 0.035, cell.seat[1] - 0.035, 0, 0.07, 0.07, 0.24, "#6d7282");
    box(cell.seat[0] - 0.25, cell.seat[1] - 0.25, 0.24, 0.5, 0.5, 0.08, T.chair);
    if (actor && actor.place === "desk" && !actor.path.length) {
      const bob = info.state === "working" ? Math.sin(t * 2.4 + actor.phase) * 0.35 : 0;
      actor.head = figure(cell.seat[0], cell.seat[1], actor.look, { seated: true, back: true, big: cell.manager, bob: bob * 0.4, typing: info.state === "working" && !lightsOut ? t * 9 + actor.phase : 0 });
    }
    box(cell.seat[0] - 0.25, cell.seat[1] + 0.19, 0.32, 0.5, 0.07, 0.34, T.chair);
    if (actor) {
      const a = px(dx, dy, 1.25), c = px(dx + w, cell.seat[1] + 0.35, 0);
      hits.push({ id: actor.id, x0: Math.min(a[0], c[0]) - 22 * view.s, y0: a[1], x1: Math.max(a[0], c[0]) + 22 * view.s, y1: c[1] + 8 * view.s });
    }
  }

  /* ---------- layout ---------- */
  const X0 = -8, Y0 = -1.5, WALL = 2.5, ROW = 5.0, HALL = -0.9;
  const GLASS = { x0: -7.9, x1: -1.6, y1: 4.2, door: [-3.5, -2.3], h: 1.9 };
  const WAIT = { x0: -7.5, y0: 4.7, x1: -2.0, y1: 6.05 };
  const LOUNGE = [
    { x: -6.2, y: 7.3 }, { x: -6.2, y: 8.6 }, { x: -5.0, y: 7.9 }, { x: -3.6, y: 7.3 }, { x: -2.6, y: 8.2 }, { x: -3.9, y: 8.7 },
    { x: -5.0, y: 9.9, sofa: true }, { x: -4.0, y: 9.9, sofa: true },
    { x: -2.5, y: 10.5 }, { x: -6.7, y: 10.2 }, { x: -2.6, y: 9.3 }, { x: -6.3, y: 9.6 },
  ];
  let layout = { cells: [], pods: [], X1: 15.5, Y1: 11.8, shelfX: 9.5, signature: "" };
  const actors = new Map();
  let hits = [], selected = null, hover = null, data = null, feedDown = false, queueOrder = [];

  function makeCell(id, cx, cy, manager) {
    const w = manager ? 2.0 : 1.5, mx = cx + 0.3 + w / 2;
    return { key: id, seed: hash(id), cx, cy, w, wide: manager, manager, dx: cx + 0.3, dy: cy + 0.8, mx, seat: [mx, cy + 1.95],
             gapX: manager ? -2.9 : cx + 0.3 + w + 0.3, aisleY: manager ? 4.95 : cy + 2.9, actor: null };
  }
  function buildLayout(state) {
    const signature = state.people.map((p) => p.id).join(",");
    if (signature === layout.signature) return;
    const cells = [], pods = [];
    state.people.filter((p) => p.manager).forEach((p, i) => cells.push(makeCell(p.id, -6.6 + i * 3.1, 0.2, true)));
    let y = 0.4, X1 = 12;
    for (const project of state.projects) {
      const crew = state.people.filter((p) => !p.manager && p.projectId === project.id)
        .sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.title.localeCompare(b.title));
      if (!crew.length) continue;
      const cols = crew.length <= 3 ? crew.length : Math.min(6, Math.ceil(crew.length / 2));
      const rows = Math.ceil(crew.length / cols);
      crew.forEach((p, i) => cells.push(makeCell(p.id, 0.5 + (i % cols) * 2.3, y + Math.floor(i / cols) * ROW, false)));
      pods.push({ title: project.title, x0: 0.2, y0: y + 0.35, x1: 0.5 + cols * 2.3 + 0.2, y1: y + (rows - 1) * ROW + 3.6 });
      X1 = Math.max(X1, 0.5 + cols * 2.3 + 1.4);
      y += (rows - 1) * ROW + 3.6 + 1.5;
    }
    layout = { cells, pods, X1, Y1: Math.max(11.8, y + 0.1), shelfX: Math.min(X1 - 3.8, 9.5), signature };
    view.auto = true;
  }

  function wanted(info) {
    if (info.state === "needs_you") return "queue";
    if (info.state === "working") return !info.manager && info.doing === "looking something up" ? "shelf" : "desk";
    if (info.state === "done") return info.manager ? "desk" : "lounge";
    return "desk";
  }
  function freeSpot(except) {
    const taken = new Set([...actors.values()].filter((a) => a !== except && a.spot != null).map((a) => a.spot));
    const open = LOUNGE.map((_, i) => i).filter((i) => !taken.has(i));
    return open.length ? open[Math.floor(Math.random() * open.length)] : null;
  }
  function queueSpot(actor) { const i = Math.max(0, queueOrder.indexOf(actor.id)); return [-2.9 - (i % 4) * 1.3, 5.35 + Math.floor(i / 4) * 0.95]; }
  function legs(actor, place) {          // the way from the lane's aisle to a place
    const c = actor.cell;
    if (place === "desk") return [[c.gapX, c.seat[1]], c.seat];
    if (place === "shelf") { const s = [layout.shelfX + 0.5 + (c.seed % 3) * 0.6, Y0 + 1.0]; return [[c.gapX, c.seat[1]], [c.gapX, -0.55], [s[0], -0.55], s]; }
    if (place === "queue") { const q = queueSpot(actor); return c.manager ? [q] : [[HALL, c.aisleY], [HALL, 5.75], [q[0], 5.75], q]; }
    const s = actor.spot == null ? { x: -4.6 + (c.seed % 20) / 10, y: 7.3 + (c.seed % 13) / 10 } : LOUNGE[actor.spot], via = s.sofa ? 10.6 : s.y;
    return [[HALL, c.aisleY], [HALL, via], [s.x, via], [s.x, s.y]];
  }
  function sync(state) {
    buildLayout(state);
    queueOrder = state.people.filter((p) => p.state === "needs_you").sort((a, b) => String(a.waitingSince).localeCompare(String(b.waitingSince))).map((p) => p.id);
    const seen = new Set();
    for (const info of state.people) {
      seen.add(info.id);
      const cell = layout.cells.find((c) => c.key === info.id);
      if (!cell) continue;
      let actor = actors.get(info.id);
      const fresh = !actor;
      if (fresh) {
        actor = { id: info.id, look: lookFor(info), phase: (hash(info.id) % 100) / 10, path: [], legs: [], place: null,
                  x: cell.seat[0], y: cell.seat[1], spot: null, wait: 6 + Math.random() * 14, head: null, queueAt: -1 };
        actors.set(info.id, actor);
      }
      actor.info = info; actor.cell = cell; cell.actor = actor;
      const place = wanted(info);
      if (place !== actor.place) {
        const back = actor.path.length ? [] : [...actor.legs].reverse().slice(1);
        actor.place = place;
        actor.spot = place === "lounge" ? freeSpot(actor) : null;
        actor.queueAt = queueOrder.indexOf(actor.id);
        const next = legs(actor, place);
        if (fresh) [actor.x, actor.y] = next[next.length - 1];
        else actor.path = [...back, [cell.gapX, cell.aisleY], ...next];
        actor.legs = next;
      } else if (place === "queue" && actor.queueAt !== queueOrder.indexOf(actor.id)) {
        actor.queueAt = queueOrder.indexOf(actor.id); actor.legs = legs(actor, "queue"); actor.path = [queueSpot(actor)];
      }
    }
    for (const [id, actor] of actors) if (!seen.has(id)) { actors.delete(id); if (actor.cell) actor.cell.actor = null; }
    lightsOut = Boolean(state.usageLimitUntil);
  }
  function moveActors(dt) {
    for (const actor of actors.values()) {
      if (actor.path.length) {
        const [tx, ty] = actor.path[0], dx = tx - actor.x, dy = ty - actor.y, dist = Math.hypot(dx, dy), stepLen = 1.9 * dt;
        if (dist <= stepLen) { actor.x = tx; actor.y = ty; actor.path.shift(); }
        else { actor.x += (dx / dist) * stepLen; actor.y += (dy / dist) * stepLen; }
      } else if (actor.place === "lounge") {
        actor.wait -= dt;
        if (actor.wait <= 0) {                       // now and then someone moves to another spot
          actor.wait = 14 + Math.random() * 30;
          const next = freeSpot(actor);
          if (next != null && Math.random() < 0.6 && !LOUNGE[next].sofa && !(actor.spot != null && LOUNGE[actor.spot].sofa)) {
            actor.spot = next; actor.legs = legs(actor, "lounge"); actor.path = [[LOUNGE[next].x, LOUNGE[next].y]];
          }
        }
      }
    }
  }

  /* ---------- scene ---------- */
  function drawRoom() {
    const { X1, Y1 } = layout;
    for (let y = Y0, i = 0; y < Y1; y += 0.5, i++) quad(px(X0, y), px(X1, y), px(X1, Math.min(Y1, y + 0.5)), px(X0, Math.min(Y1, y + 0.5)), T.planks[(i * 7) % 3]);
    ctx.strokeStyle = T.seam; ctx.lineWidth = 1;
    for (let y = Y0, i = 0; y < Y1; y += 0.5, i++) for (let x = X0 + ((i * 1.37) % 3); x < X1; x += 3) {
      const a = px(x, y), b = px(x, Math.min(Y1, y + 0.5)); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    quad(px(X0, Y1, 0), px(X1, Y1, 0), px(X1, Y1, -0.26), px(X0, Y1, -0.26), T.slab);
    quad(px(X1, Y0, 0), px(X1, Y1, 0), px(X1, Y1, -0.26), px(X1, Y0, -0.26), T.slabSide);
    quad(px(X0, Y0, 0), px(X1, Y0, 0), px(X1, Y0, WALL), px(X0, Y0, WALL), T.wall);
    quad(px(X0, Y0, 0), px(X0, Y1, 0), px(X0, Y1, WALL), px(X0, Y0, WALL), T.wallSide);
    quad(px(X0, Y0, 0), px(X1, Y0, 0), px(X1, Y0, 0.14), px(X0, Y0, 0.14), T.skirting);
    quad(px(X0, Y0, 0), px(X0, Y1, 0), px(X0, Y1, 0.14), px(X0, Y0, 0.14), shade(T.skirting, -0.06));
    box(X0 - 0.12, Y0 - 0.12, WALL, X1 - X0 + 0.12, 0.12, 0.05, T.wallCap);
    box(X0 - 0.12, Y0, WALL, 0.12, Y1 - Y0, 0.05, T.wallCap);
    // windows
    const sky = ctx.createLinearGradient(0, px(X0, 0, 2.1)[1], 0, px(X0, Y1, 0.9)[1]);
    sky.addColorStop(0, T.sky[0]); sky.addColorStop(1, T.sky[1]);
    for (const [a, b] of [[0.3, 3.5], [6.0, 9.4]]) {
      quad(px(X0, a, 0.9), px(X0, b, 0.9), px(X0, b, 2.1), px(X0, a, 2.1), T.frame);
      quad(px(X0, a + 0.08, 0.97), px(X0, b - 0.08, 0.97), px(X0, b - 0.08, 2.03), px(X0, a + 0.08, 2.03), sky);
      line(px(X0, (a + b) / 2, 0.97), px(X0, (a + b) / 2, 2.03), T.frame, 2.5);
    }
    for (const [a, b] of [[-0.6, 2.6], [4.4, 7.6], [X1 - 2.9, X1 - 0.9]]) {
      if (b > layout.shelfX - 0.3 && a < layout.shelfX + 2.5) continue;
      quad(px(a, Y0, 0.9), px(b, Y0, 0.9), px(b, Y0, 2.1), px(a, Y0, 2.1), T.frame);
      quad(px(a + 0.08, Y0, 0.97), px(b - 0.08, Y0, 0.97), px(b - 0.08, Y0, 2.03), px(a + 0.08, Y0, 2.03), T.pane);
      line(px((a + b) / 2, Y0, 0.97), px((a + b) / 2, Y0, 2.03), T.frame, 2.5);
    }
    wallThings();
    // areas
    rug(-7.6, -0.9, -1.9, 3.9, T.office[0], T.office[1]);
    const waiting = queueOrder.length > 0;
    rug(WAIT.x0, WAIT.y0, WAIT.x1, WAIT.y1, waiting ? T.waitFill : null, waiting ? T.waitLine : T.waitIdle, !waiting);
    floorText(WAIT.x0 + 0.3, WAIT.y1 - 0.12, "Waiting for you", waiting ? T.alertText : T.zoneText);
    rug(-7.4, 6.5, -1.9, 11.5, T.lounge[0], T.lounge[1]);
    floorText(-7.05, 11.32, "Break area");
    layout.pods.forEach((pod, i) => {
      const [fill, edge] = T.rugs[i % T.rugs.length];
      rug(pod.x0, pod.y0, pod.x1, pod.y1, fill, edge);
      onFloor(pod.x1 - 0.45, pod.y1 - 0.16, () => { ctx.fillStyle = T.zoneText; ctx.font = `600 9.5px ${SANS}`; if ("letterSpacing" in ctx) ctx.letterSpacing = "1.3px"; ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.fillText(pod.title.toUpperCase(), 0, 0); });
    });
    onWallX(layout.shelfX + 0.12, Y0, 2.2, () => { ctx.fillStyle = T.zoneText; ctx.font = `600 9.5px ${SANS}`; if ("letterSpacing" in ctx) ctx.letterSpacing = "1.3px"; ctx.textBaseline = "top"; ctx.fillText("REFERENCE", 0, 0); });
    // the lane you picked or point at
    for (const id of new Set([hover, selected])) {
      const actor = id && actors.get(id); if (!actor) continue;
      const c = actor.cell;
      rug(c.dx - 0.3, c.dy - 0.25, c.dx + c.w + 0.3, c.seat[1] + 0.55, null, id === selected ? T.ink : T.pick);
    }
  }
  function wallBoard(x, title, count, rows, color) {
    onWallX(x, Y0, 2.1, () => {
      const w = 76, h = 34;
      ctx.fillStyle = T.boardFrame; ctx.fillRect(-1.4, -1.4, w + 2.8, h + 2.8);
      ctx.fillStyle = T.boardFace; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = T.boardFrame; ctx.fillRect(w * 0.18, h + 1.4, w * 0.64, 1.3);
      ctx.textBaseline = "top"; ctx.fillStyle = T.boardInk; ctx.font = `700 5px ${SANS}`; if ("letterSpacing" in ctx) ctx.letterSpacing = "0.5px";
      ctx.fillText(title, 4, 3.6);
      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
      ctx.textAlign = "right"; ctx.fillStyle = color; ctx.font = `700 6.5px ${SANS}`; ctx.fillText(String(count), w - 4, 2.8); ctx.textAlign = "left";
      ctx.fillStyle = T.boardMark; ctx.fillRect(4, 10.4, w - 8, 0.5);
      rows.slice(0, 5).forEach((row, i) => {
        const y = 13 + i * 4.1;
        ctx.beginPath(); ctx.arc(5.4, y + 1, 1.15, 0, 7); ctx.fillStyle = row.color; ctx.fill();
        ctx.fillStyle = T.boardMark; ctx.fillRect(9, y + 0.2, 22 + (hash(row.text) % 40), 1.6);
      });
    });
  }
  function wallThings() {
    const board = (data && data.board) || { agenda: [], achieved: [] };
    wallBoard(-7.3, "AGENDA", board.agenda.filter((a) => a.state !== "done").length, board.agenda.map((a) => ({ text: a.text, color: STATE[a.state] || STATE.new })), T.boardInk);
    wallBoard(-4.55, "ACHIEVED", board.achieved.length, board.achieved.map((a) => ({ text: a.text, color: STATE.done })), "#16a34a");
    onWallX(3.5, Y0, 2.0, () => {                              // a clock that tells the real time
      const now = new Date(), m = now.getMinutes() / 60, hr = ((now.getHours() % 12) + m) / 12;
      ctx.beginPath(); ctx.arc(0, 9, 8.2, 0, 7); ctx.fillStyle = T.boardFrame; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 9, 7, 0, 7); ctx.fillStyle = T.clockFace; ctx.fill();
      ctx.strokeStyle = T.clockInk; ctx.lineCap = "round";
      for (const [turn, len, width] of [[hr, 3.6, 1.3], [m, 5.4, 0.9]]) { const a = turn * Math.PI * 2 - Math.PI / 2; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(Math.cos(a) * len, 9 + Math.sin(a) * len); ctx.stroke(); }
      ctx.lineCap = "butt";
    });
  }
  function furniture() {
    const { X1, Y1 } = layout, list = [];
    const add = (key, draw) => list.push({ key, draw });
    add(-7.0 + 9.1, () => {                                                            // coffee counter
      floorQuad(-7.7, 6.75, -6.9, 9.25, T.contact);
      box(-7.75, 6.7, 0, 0.75, 2.4, 0.85, T.counter, T.counterTop);
      box(-7.62, 7.0, 0.85, 0.46, 0.52, 0.46, T.machine); box(-7.52, 7.12, 0.85, 0.2, 0.28, 0.16, shade(T.machine, -0.3));
      box(-7.58, 7.9, 0.85, 0.1, 0.1, 0.12, T.paper); box(-7.58, 8.08, 0.85, 0.1, 0.1, 0.12, T.paper); box(-7.42, 7.98, 0.85, 0.1, 0.1, 0.12, T.paper);
    });
    add(-5.6 + 9.3, () => { floorQuad(-5.55, 9.4, -3.1, 10.3, T.contact); box(-5.6, 9.3, 0, 2.4, 0.9, 0.3, T.sofa); box(-5.6, 9.3, 0.3, 2.4, 0.2, 0.44, shade(T.sofa, -0.08)); box(-5.6, 9.5, 0.3, 0.2, 0.7, 0.2, shade(T.sofa, -0.08)); });
    add(-3.4 + 10.25, () => box(-3.4, 9.5, 0.3, 0.2, 0.7, 0.2, shade(T.sofa, -0.08)));
    add(-3.6 + 11.3, () => { box(-4.2, 10.85, 0, 1.2, 0.42, 0.24, T.desk, T.deskTop); box(-3.8, 10.96, 0.24, 0.22, 0.16, 0.025, T.paper); });
    for (const [x, y, big] of [[-1.2, -1.0, true], [X1 - 0.6, -1.0, true], [X1 - 0.6, Y1 - 0.6, true], [-1.3, 11.3, false], [6.4, Y1 - 0.6, false]])
      add(x + y, () => plant(x, y, big));
    for (const [x, y] of [[X1 - 0.7, Math.min(Y1 - 2.4, 8.4)], [-1.5, 9.7]]) add(x + y, () => lamp(x, y));
    const bx = layout.shelfX;
    add(bx + 2.2 - 1.0, () => {                                                         // reference shelf: where lanes go to look things up
      box(bx, Y0 + 0.05, 0, 2.2, 0.45, 1.7, T.shelf);
      for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) {
        const x0 = bx + 0.14 + i * 0.215, z0 = 0.16 + row * 0.5, hgt = 0.3 + ((i * 7 + row * 3) % 4) * 0.03;
        quad(px(x0, Y0 + 0.5, z0), px(x0 + 0.17, Y0 + 0.5, z0), px(x0 + 0.17, Y0 + 0.5, z0 + hgt), px(x0, Y0 + 0.5, z0 + hgt), T.spines[(i + row * 2) % T.spines.length]);
      }
    });
    // glass room: panes in short pieces so people in front and behind are drawn in the right order
    for (let x = GLASS.x0; x < GLASS.x1 - 0.01; x += 0.9) {
      const a = x, b = Math.min(GLASS.x1, x + 0.9);
      if (a >= GLASS.door[0] - 0.01 && b <= GLASS.door[1] + 0.01) continue;
      add((a + b) / 2 + GLASS.y1 - 0.05, () => {
        quad(px(a, GLASS.y1, 0.05), px(b, GLASS.y1, 0.05), px(b, GLASS.y1, GLASS.h), px(a, GLASS.y1, GLASS.h), T.glass, false);
        line(px(a, GLASS.y1, GLASS.h), px(b, GLASS.y1, GLASS.h), T.glassLine, 2); line(px(a, GLASS.y1, 0.03), px(b, GLASS.y1, 0.03), T.glassLine, 1.5);
        if (Math.abs(b - GLASS.door[0]) < 0.02 || Math.abs(a - GLASS.door[1]) < 0.02 || Math.abs(b - GLASS.x1) < 0.02) { const e = Math.abs(a - GLASS.door[1]) < 0.02 ? a : b; line(px(e, GLASS.y1, 0), px(e, GLASS.y1, GLASS.h), T.glassLine, 2); }
      });
    }
    for (let y = Y0; y < GLASS.y1 - 0.01; y += 0.95) {
      const a = y, b = Math.min(GLASS.y1, y + 0.95);
      add(GLASS.x1 + (a + b) / 2 - 0.05, () => {
        quad(px(GLASS.x1, a, 0.05), px(GLASS.x1, b, 0.05), px(GLASS.x1, b, GLASS.h), px(GLASS.x1, a, GLASS.h), T.glass, false);
        line(px(GLASS.x1, a, GLASS.h), px(GLASS.x1, b, GLASS.h), T.glassLine, 2); line(px(GLASS.x1, a, 0.03), px(GLASS.x1, b, 0.03), T.glassLine, 1.5);
      });
    }
    return list;
  }

  function counts() {
    const c = { working: 0, needs_you: 0, cut_off: 0, done: 0 };
    if (data) for (const p of data.people) if (c[p.state] != null) c[p.state]++;
    return c;
  }
  function timerText() {
    const timer = data && data.timers.find((t) => /check-in/i.test(t.title));
    if (!timer) return "";
    if (!timer.enabled || !timer.nextRunAt) return "Check-in paused";
    return "Next check-in " + clock(timer.nextRunAt);
  }

  // Name labels: a status dot, the name, then one or two quiet words.
  function chip(cx, cy, name, extra, color, o = {}) {
    ctx.font = `600 12px ${SANS}`; const w1 = ctx.measureText(name).width;
    ctx.font = `400 11.5px ${SANS}`; const w2 = extra ? ctx.measureText(extra).width + 7 : 0;
    const w = Math.ceil(w1 + w2 + 27), h = 21, x = Math.round(o.left ? cx : cx - w / 2), y = Math.round(cy - h);
    ctx.globalAlpha = o.alpha ?? 1;
    roundRect(x, y + 2, w, h, 6); ctx.fillStyle = T.chipShadow; ctx.fill();
    roundRect(x, y, w, h, 6); ctx.fillStyle = o.alert ? T.alertBg : T.chip; ctx.fill();
    roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 5.5); ctx.lineWidth = o.strong ? 1.6 : 1; ctx.strokeStyle = o.strong ? color : T.chipBorder; ctx.stroke();
    if ((o.alpha ?? 1) >= 1) placed.push({ x, y, w, h });
    ctx.beginPath(); ctx.arc(x + 11.5, y + h / 2, 3.5, 0, 7); ctx.fillStyle = color; ctx.fill();
    ctx.textBaseline = "middle"; ctx.fillStyle = T.chipText; ctx.font = `600 12px ${SANS}`; ctx.fillText(name, x + 20, y + h / 2 + 0.5);
    if (extra) { ctx.fillStyle = T.chipMuted; ctx.font = `400 11.5px ${SANS}`; ctx.fillText(extra, x + 20 + w1 + 7, y + h / 2 + 0.5); }
    ctx.globalAlpha = 1;
  }
  function two(n) { return String(n).padStart(2, "0"); }
  const tag = (info) => info.label || (info.number != null ? two(info.number) : null);
  const initials = (name) => (name.match(/[A-Za-z0-9]+/g) || ["?"]).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  function shortName(info, max = 22) {
    const name = info.name.length > max ? info.name.slice(0, max - 1).trimEnd() + "…" : info.name;
    return tag(info) ? tag(info) + "  " + name : name;
  }
  // What a lane says it is working on: its current to-do step, else its own label for the step, else its last note.
  function headline(info) {
    const step = (info.todo || []).find((s) => s.state === "now");
    return (step && step.text) || info.line || info.note || "";
  }
  function progress(info) {
    const steps = info.todo || [];
    return steps.length ? { done: steps.filter((s) => s.state === "done").length, total: steps.length } : null;
  }
  function wrap(text, width, most) {
    const out = []; let row = "";
    for (const word of text.split(" ")) {
      const next = row ? row + " " + word : word;
      if (ctx.measureText(next).width <= width || !row) { row = next; continue; }
      out.push(row); row = word;
      if (out.length === most) break;
    }
    if (out.length < most && row) out.push(row);
    else if (row && out.length === most) {                   // more text than room: end the last row with dots
      let end = out[most - 1] + "…";
      while (ctx.measureText(end).width > width && end.length > 2) end = end.slice(0, -2).trimEnd() + "…";
      out[most - 1] = end;
    }
    if (out.length && ctx.measureText(out[out.length - 1]).width > width) { let end = out[out.length - 1]; while (ctx.measureText(end).width > width && end.length > 2) end = end.slice(0, -2).trimEnd() + "…"; out[out.length - 1] = end; }
    return out;
  }
  let placed = [];
  function clear(x, y, w, h) {                               // move a card up until it covers no other label
    for (let tries = 0; tries < 14; tries++) {
      if (!placed.some((r) => x < r.x + r.w + 3 && x + w + 3 > r.x && y < r.y + r.h + 3 && y + h + 3 > r.y)) break;
      y -= 7;
    }
    placed.push({ x, y, w, h });
    return y;
  }
  const free = (x, y, w, h) => !placed.some((r) => x < r.x + r.w + 3 && x + w + 3 > r.x && y < r.y + r.h + 3 && y + h + 3 > r.y);
  // A lane's card comes in four sizes. It takes the biggest one that fits beside its neighbours;
  // the lane you point at always gets the full one.
  function cardShape(info, size) {
    const head = headline(info), steps = progress(info), name = shortName(info, 26), wide = size === 4 ? 300 : 236;
    const sub = cap(info.doing || "working") + (steps ? " · step " + Math.min(steps.total, steps.done + 1) + " of " + steps.total : "") + (info.since ? " · " + lasting(info.since) : "");
    ctx.font = `600 12px ${SANS}`; const nameW = ctx.measureText(name).width;
    if (size === 1) {
      ctx.font = `400 12px ${SANS}`; const rows = wrap(head || sub, Math.max(60, 300 - nameW), 1);
      return { name, nameW, rows, sub: "", w: Math.ceil(nameW + (rows[0] ? ctx.measureText(rows[0]).width + 12 : 0) + 37), h: 24 };
    }
    ctx.font = `400 12px ${SANS}`; const rows = head ? wrap(head, wide, size === 4 ? 3 : size === 3 ? 2 : 1) : [];
    let w = Math.max(nameW + 14, ...rows.map((r) => ctx.measureText(r).width));
    ctx.font = `400 11px ${SANS}`; const line = size > 2 || !rows.length ? wrap(sub, Math.max(w, wide), 1)[0] : "";
    w = Math.ceil(Math.max(w, line ? ctx.measureText(line).width : 0) + 26);
    return { name, nameW, rows, sub: line, w, h: 26 + rows.length * 15 + (line ? 15 : 0) + 5 };
  }
  function noteCard(p, info, on) {
    const tipY = p[1] - 3, sizes = on ? [4] : view.s < 0.8 ? [2, 1] : [3, 2, 1];
    let c = null, x = 0, y = 0;
    for (const size of sizes) {
      c = cardShape(info, size); x = Math.round(p[0] - c.w / 2); y = Math.round(tipY - 9 - c.h);
      if (on || free(x, y, c.w, c.h)) break;
    }
    if (on) placed.push({ x, y, w: c.w, h: c.h }); else y = Math.round(clear(x, y, c.w, c.h));
    const w = c.w, h = c.h, r = h < 30 ? 6 : 8;
    ctx.strokeStyle = T.chipBorder; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(p[0], y + h); ctx.lineTo(p[0], tipY); ctx.stroke();      // a thin line down to its screen
    ctx.beginPath(); ctx.arc(p[0], tipY, 2.2, 0, 7); ctx.fillStyle = STATE.working; ctx.fill();
    roundRect(x, y + 2, w, h, r); ctx.fillStyle = T.chipShadow; ctx.fill();
    roundRect(x, y, w, h, r); ctx.fillStyle = T.chip; ctx.fill();
    ctx.save(); roundRect(x, y, w, h, r); ctx.clip(); ctx.fillStyle = KIND[info.kind] || STATE.working; ctx.fillRect(x, y, 3.5, h); ctx.restore();
    roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5); ctx.lineWidth = on ? 1.5 : 1; ctx.strokeStyle = on ? STATE.working : T.chipBorder; ctx.stroke();
    ctx.textBaseline = "middle";
    const top = h < 30 ? y + 12 : y + 14;
    ctx.beginPath(); ctx.arc(x + 16.5, top, 3.5, 0, 7); ctx.fillStyle = STATE.working; ctx.fill();
    ctx.fillStyle = T.chipText; ctx.font = `600 12px ${SANS}`; ctx.fillText(c.name, x + 26, top + 0.5);
    if (h < 30) { ctx.fillStyle = T.chipMuted; ctx.font = `400 12px ${SANS}`; if (c.rows[0]) ctx.fillText(c.rows[0], x + 26 + c.nameW + 9, top + 0.5); return; }
    ctx.font = `400 12px ${SANS}`; c.rows.forEach((row, i) => ctx.fillText(row, x + 13, y + 32.5 + i * 15));
    if (c.sub) { ctx.fillStyle = T.chipMuted; ctx.font = `400 11px ${SANS}`; ctx.fillText(c.sub, x + 13, y + 32 + c.rows.length * 15); }
  }
  const cap = (text) => text.replace(/^./, (c) => c.toUpperCase());

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 45) return;      // about 20 pictures a second is plenty
    draw(now);
  }
  function draw(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)), t = now / 1000;
    last = now;
    moveActors(dt);
    if (view.auto) fit();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = "round";
    hits = []; glows.length = 0;
    drawRoom();
    const things = furniture();
    for (const cell of layout.cells) things.push({ key: cell.mx + cell.seat[1] + 0.3, draw: () => deskCell(cell, t) });
    for (const actor of actors.values()) {
      if (actor.place === "desk" && !actor.path.length) continue;
      things.push({ key: actor.x + actor.y + 0.01, draw: () => {
        const info = actor.info, walking = actor.path.length > 0, spot = actor.place === "lounge" && actor.spot != null ? LOUNGE[actor.spot] : null;
        const seated = Boolean(!walking && spot && spot.sofa);
        if (info.state === "needs_you") {
          ringAt(actor.x, actor.y, STATE.needs_you, 0, 0.95);
          if (!walking) { const k = (t * 0.7 + actor.phase) % 1; ringAt(actor.x, actor.y, STATE.needs_you, k, 0.6 * (1 - k)); }
        } else if (selected === actor.id || hover === actor.id) ringAt(actor.x, actor.y, T.ink, 0, selected === actor.id ? 0.9 : 0.45, 1.6);
        if (!seated) contact(actor.x, actor.y);
        actor.head = figure(actor.x, actor.y, actor.look, { seated, big: info.manager, bob: walking ? Math.abs(Math.sin(t * 7 + actor.phase)) * 1.1 : 0, step: walking ? Math.sin(t * 7 + actor.phase) : 0, back: actor.place === "shelf" && !walking });
        const feet = px(actor.x, actor.y);
        hits.push({ id: actor.id, x0: feet[0] - 15 * view.s, y0: actor.head[1] - 4, x1: feet[0] + 15 * view.s, y1: feet[1] + 6 * view.s });
      } });
    }
    things.sort((a, b) => a.key - b.key);
    for (const thing of things) thing.draw();

    if (lightsOut) { ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = T.dim; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over"; }
    if (glows.length) {
      ctx.globalCompositeOperation = "lighter";
      for (const g of glows) {
        const grad = ctx.createRadialGradient(g.p[0], g.p[1], 0, g.p[0], g.p[1], g.r);
        grad.addColorStop(0, `rgba(${g.color},${0.42 * g.strength})`); grad.addColorStop(1, `rgba(${g.color},0)`);
        ctx.fillStyle = grad; ctx.fillRect(g.p[0] - g.r, g.p[1] - g.r, g.r * 2, g.r * 2);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    // names, always on top and always the same size
    placed = [];
    const cards = [];
    for (const cell of layout.cells) {
      const actor = cell.actor; if (!actor) continue;
      const info = actor.info, away = actor.place !== "desk" || actor.path.length > 0, on = hover === actor.id || selected === actor.id;
      const above = px(cell.mx, cell.dy + 0.13, 1.22), below = px(cell.mx - 0.75, cell.cy + 3.05, 0);
      if (info.state === "working" && !away) { cards.push([above, info, on]); continue; }       // its card carries the name
      // Everyone else gets a small tag; the full name shows when it matters or when you point at it.
      const extra = info.state === "cut_off" ? "cut off" : info.state === "stopped" ? "stopped" : "";
      const full = on || Boolean(extra) || !tag(info);
      if (cell.manager) chip(above[0], above[1] - 6, shortName(info), extra, tone(info), { strong: on });
      else chip(below[0], below[1] + 10, full ? shortName(info) : tag(info), full ? extra : "", tone(info), { strong: on, alpha: away && !on ? 0.5 : 1 });
    }
    // Threads without a lane number have only their title; when many of them stand about, two letters keep the room readable.
    const crowd = [...actors.values()].filter((a) => !tag(a.info) && a.info.state !== "needs_you" && (a.place !== "desk" || a.path.length > 0)).length > 4;
    for (const actor of actors.values()) {
      const info = actor.info, away = actor.place !== "desk" || actor.path.length > 0;
      if (!away || !actor.head) continue;
      const on = hover === actor.id || selected === actor.id;
      if (info.state === "needs_you")
        chip(actor.head[0] - 12, actor.head[1], shortName(info, 14), info.questions > 1 ? info.questions + " questions for you" : "1 question for you", STATE.needs_you, { strong: true, alert: true, left: true });
      else if (info.state === "working" && actor.place === "shelf") chip(actor.head[0], actor.head[1], shortName(info, 14), "looking something up", STATE.working, { strong: on });
      else chip(actor.head[0], actor.head[1], tag(info) || (crowd && !on ? initials(info.name) : info.name.slice(0, 12)), on ? info.name : "", tone(info), { strong: on });
    }
    cards.sort((a, b) => (a[2] - b[2]) || (a[0][1] - b[0][1]));          // the one you point at is drawn last, on top
    for (const [at, info, on] of cards) noteCard(at, info, on);
  }

  /* ---------- view and pointer ---------- */
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  function fit() {
    const { X1, Y1 } = layout, raw = (x, y, z) => [(x - y) * TW / 2, (x + y) * TH / 2 - z * ZS];
    const pts = [raw(X0, Y0, WALL + 0.3), raw(X1, Y0, WALL + 0.3), raw(X0, Y1, WALL + 0.3), raw(X1, Y1, -0.3), raw(X0, Y1, -0.3), raw(X1, Y0, -0.3)];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const wide = W > 900, left = rosterOpen && wide ? 304 : 0, right = selected && wide ? 336 : boardsOpen && wide ? 344 : 0, top = 60, bottom = 30, pad = 18;
    const room = Math.max(120, W - left - right - pad * 2), tall = Math.max(120, H - top - bottom - pad * 2);
    view.s = Math.max(0.35, Math.min(2.4, room / (maxX - minX), tall / (maxY - minY)));
    view.ox = left + pad + (room - (maxX - minX) * view.s) / 2 - minX * view.s;
    view.oy = top + pad + (tall - (maxY - minY) * view.s) / 2 - minY * view.s;
  }
  function hitAt(x, y) { for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1) return h.id; } return null; }
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) { drag.moved = true; view.auto = false; view.ox = drag.ox + dx; view.oy = drag.oy + dy; }
    } else { hover = hitAt(e.offsetX, e.offsetY); canvas.style.cursor = hover ? "pointer" : "grab"; }
  });
  canvas.addEventListener("pointerup", (e) => { if (drag && !drag.moved) select(hitAt(e.offsetX, e.offsetY)); drag = null; });
  canvas.addEventListener("dblclick", (e) => { const id = hitAt(e.offsetX, e.offsetY); if (id) openThread(id); });
  canvas.addEventListener("pointerleave", () => { hover = null; });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault(); view.auto = false;
    const k = Math.exp(-e.deltaY * 0.0015), s = Math.max(0.35, Math.min(4, view.s * k)), r = s / view.s;
    view.ox = e.offsetX - (e.offsetX - view.ox) * r; view.oy = e.offsetY - (e.offsetY - view.oy) * r; view.s = s;
  }, { passive: false });
  window.addEventListener("resize", () => { resize(); draw(performance.now()); });

  function applyTheme() {
    const host = params.get("t3");                       // T3 Code's own look, passed in by the add-on
    dark = themeMode === "dark" || (themeMode === "auto" && (host ? host === "dark" : systemDark.matches));
    T = THEMES[dark ? "dark" : "light"];
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    $("b-theme").textContent = "Theme: " + themeMode;
  }
  $("b-theme").onclick = () => { themeMode = { auto: "light", light: "dark", dark: "auto" }[themeMode] || "auto"; store.set("lane-office-theme", themeMode); applyTheme(); };
  systemDark.addEventListener("change", applyTheme);
  $("b-fit").onclick = () => { view.auto = true; };
  function applyRoster() { $("roster").classList.toggle("open", rosterOpen); $("b-list").setAttribute("aria-pressed", String(rosterOpen)); }
  $("b-list").onclick = () => { rosterOpen = !rosterOpen; store.set("lane-office-list", rosterOpen ? "1" : "0"); applyRoster(); view.auto = true; };
  $("b-boards").onclick = () => { boardsOpen = !boardsOpen; store.set("lane-office-boards", boardsOpen ? "1" : "0"); renderAll(); view.auto = true; };
  $("b-full").onclick = () => {
    if (embedded) window.parent.postMessage({ source: "lane-office", type: "fullscreen" }, "*");
    else if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  };
  if (embedded) { $("b-back").style.display = ""; $("b-back").onclick = () => window.parent.postMessage({ source: "lane-office", type: "close" }, "*"); }

  /* ---------- words, list and details ---------- */
  function ago(iso) {
    if (!iso) return "";
    const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    const h = Math.floor(m / 60); return h < 48 ? h + " h " + (m % 60) + " min ago" : Math.floor(h / 24) + " days ago";
  }
  function lasting(iso) { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; }
  function span(seconds) { const m = Math.round(seconds / 60); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; }
  function clock(iso) { return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }); }
  function brain(model) { return model ? model.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/^./, (c) => c.toUpperCase()) : "?"; }
  function summary(info) {              // one line for the list
    const ended = info.endedAt || info.lastActivityAt;
    switch (info.state) {
      case "working": return (info.doing ? cap(info.doing) : "Working") + (info.since ? " · " + lasting(info.since) : "");
      case "needs_you": return (info.questions > 1 ? info.questions + " questions for you" : "1 question for you") + (info.waitingSince ? " · waiting " + lasting(info.waitingSince) : "");
      case "cut_off": return (info.reason === "usage_limit" ? "Cut off by the usage limit" : "Stopped on an error") + (ended ? " · " + ago(ended) : "");
      case "stopped": return "Stopped part-way" + (ended ? " · " + ago(ended) : "");
      case "new": return "Not started";
      default: return (info.manager ? "Between jobs" : "Finished") + (ended ? " · " + ago(ended) : "");
    }
  }
  function sentence(info) {             // the longer version for the details sheet
    switch (info.state) {
      case "working": return (info.doing ? cap(info.doing) : "Working") + ".";
      case "needs_you": return "Waiting at your door with " + (info.questions > 1 ? info.questions + " questions" : "a question") + ". It cannot carry on until you answer in its thread.";
      case "cut_off": return info.reason === "usage_limit" ? "Cut off by the usage limit part-way through. What it had done is kept, and it can pick up where it stopped." : "Stopped on an error part-way through.";
      case "stopped": return "Stopped part-way through its last job.";
      case "new": return "Has not been given a job yet.";
      default: return info.manager ? "Between jobs." : info.merged ? "Finished. Its work is in the combined copy." : unmerged(info) ? "Finished its last job. Its work is not in the combined copy yet." : "Finished its last job.";
    }
  }
  function el(tagName, className, text) { const node = document.createElement(tagName); if (className) node.className = className; if (text != null) node.textContent = text; return node; }
  function dot(color) { const d = el("i", "dot"); d.style.background = color; return d; }

  let rosterKey = "", alertKey = "", picked = false, downWords = "";
  function renderRoster() {
    if (!data) return;
    const key = JSON.stringify(data.people.map((p) => [p.id, p.state, p.saved, p.unsaved, p.merged, summary(p), headline(p)])) + selected;
    if (key === rosterKey) return;
    rosterKey = key;
    const rows = [];
    const row = (info) => {
      const li = el("li", "row s-" + info.state + (info.id === selected ? " selected" : ""));
      const who = el("div"), name = el("div", "name");
      if (tag(info)) name.append(el("span", "num", tag(info)));
      name.append(document.createTextNode(info.name)); name.title = info.title;
      const tags = el("div", "tags");
      const mark = (text, kind, title) => { const s = el("span", "tag" + (kind ? " " + kind : ""), text); s.title = title; tags.append(s); };
      if (info.saved) mark(info.saved + " saved", "", "Pieces of work it has saved on its own branch");
      if (info.unsaved) mark(info.unsaved + " not saved", "warn", "Files it changed but has not saved yet");
      if (info.merged && !info.manager) mark("in combined copy", "ok", "Its work is already in the combined copy");
      else if (unmerged(info)) mark("not combined yet", "wait", "Finished, but its work is not in the combined copy yet");
      who.append(name, el("div", "what", summary(info)));
      if (info.state === "working" && headline(info)) who.append(el("div", "now", headline(info)));
      who.append(tags);
      li.append(dot(tone(info)), who);
      li.onclick = () => select(info.id === selected ? null : info.id);
      li.ondblclick = () => openThread(info.id);
      li.onmouseenter = () => { hover = info.id; }; li.onmouseleave = () => { hover = null; };
      return li;
    };
    const managers = data.people.filter((p) => p.manager);
    if (managers.length) { rows.push(el("li", "group", "Control")); managers.forEach((p) => rows.push(row(p))); }
    for (const project of data.projects) {
      const crew = data.people.filter((p) => !p.manager && p.projectId === project.id).sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.title.localeCompare(b.title));
      if (!crew.length) continue;
      rows.push(el("li", "group", project.title)); crew.forEach((p) => rows.push(row(p)));
    }
    $("r-list").replaceChildren(...rows);
    $("r-count").textContent = data.people.filter((p) => !p.manager).length + " lanes";
  }
  function renderSheet() {
    const info = data && data.people.find((p) => p.id === selected);
    $("sheet").classList.toggle("open", Boolean(info));
    if (!info) return;
    const color = tone(info), actor = actors.get(info.id);
    $("s-avatar").textContent = tag(info) || info.name.slice(0, 2).toUpperCase();
    $("s-avatar").style.background = actor ? actor.look.shirt : color;
    $("s-name").textContent = tag(info) ? "Lane " + tag(info) : info.name;
    $("s-sub").textContent = "Claude · " + brain(info.model);
    const since = info.state === "working" ? info.since : info.state === "needs_you" ? info.waitingSince : info.endedAt || info.lastActivityAt;
    $("s-status").replaceChildren(dot(color), document.createTextNode(unmerged(info) ? "Finished · not combined yet" : WORD[info.state] || info.state),
      el("span", "for", since ? (info.state === "working" || info.state === "needs_you" ? "for " + lasting(since) : ago(since)) : ""));
    $("s-task").textContent = info.title.replace(/^Lane\s+\d+[a-z]?\s*[·:-]\s*/, "");
    $("s-now").textContent = info.state === "working" && headline(info) ? headline(info) : sentence(info);
    $("s-said-box").style.display = info.state !== "working" && info.note ? "" : "none";
    $("s-said").textContent = info.note || "";
    const steps = info.todo || [], count = progress(info);
    $("s-todo-box").style.display = steps.length ? "" : "none";
    $("s-todo-count").textContent = count ? count.done + " of " + count.total + " done" : "";
    $("s-todo").replaceChildren(...steps.map((step) => { const li = el("li", "step " + step.state); li.append(el("i", "mark"), el("span", "", step.text)); return li; }));
    const tiles = [[info.steps ?? 0, "steps in its last job"], [span(info.workedSeconds || 0), "time at the desk"]];
    if (info.saved != null) tiles.push([info.saved, "saved pieces of work"]);
    if (info.unsaved != null) tiles.push([info.unsaved, "files not saved yet"]);
    if (tiles.length < 4) tiles.push([info.runs ?? 0, "jobs given"]);
    if (tiles.length < 4) tiles.push([info.edits ?? 0, "file edits, last job"]);
    $("s-tiles").replaceChildren(...tiles.slice(0, 4).map(([value, word]) => { const tile = el("div", "tile"); tile.append(el("b", "", String(value)), el("span", "", word)); return tile; }));
    const history = (info.history || []).length ? info.history : [{ word: "nothing yet", kind: "other", times: 1 }];
    $("s-history").replaceChildren(...history.map((entry) => {
      const li = el("li");
      li.append(el("time", "", entry.at ? clock(entry.at) : ""), dot(KIND[entry.kind] || KIND.other), el("span", "", cap(entry.word) + (entry.times > 1 ? " ×" + entry.times : "")));
      return li;
    }));
    $("s-open").style.display = embedded ? "" : "none";
  }
  let boardKey = "";
  function renderBoards() {
    const board = data && data.board, open = Boolean(board && boardsOpen && !selected);
    $("boards").classList.toggle("open", open);
    $("b-boards").setAttribute("aria-pressed", String(boardsOpen));
    if (!open) return;
    const key = JSON.stringify(board) + Math.floor(Date.now() / 60000);
    if (key === boardKey) return;
    boardKey = key;
    const WORDS = { working: "In progress", needs_you: "Waiting for your answer", cut_off: "Cut off", stopped: "Stopped part-way", new: "Not started", todo: "Not started", done: "Done" };
    const item = (entry, done) => {
      const li = el("li", "item" + (done || entry.state === "done" ? " done" : "") + (entry.step ? " step" : "") + (entry.id ? " link" : ""));
      const mark = el("i", "mark"); if (!done && entry.state !== "done") mark.style.background = STATE[entry.state] || "transparent";
      const body = el("div", "body"), title = el("div", "t");
      if (entry.lane) title.append(el("span", "num", entry.lane));
      title.append(document.createTextNode(entry.text));
      body.append(title);
      const count = entry.progress && entry.progress.total ? entry.progress : null;
      const words = done ? null : WORDS[entry.state] + (count ? " · " + count.done + " of " + count.total + " steps" : "");
      if (words && entry.state !== "done") body.append(el("div", "s s-" + entry.state, words));
      if (entry.detail) body.append(el("div", "d", entry.detail));
      if (count && !done && entry.state !== "done") { const bar = el("div", "bar"), fill = el("i"); fill.style.width = Math.round(100 * count.done / count.total) + "%"; bar.append(fill); body.append(bar); }
      li.append(mark, body);
      if (done && entry.at) li.append(el("time", "", clock(entry.at)));
      if (entry.id) { li.onclick = () => select(entry.id); li.onmouseenter = () => { hover = entry.id; }; li.onmouseleave = () => { hover = null; }; }
      return li;
    };
    const open_ = board.agenda.filter((a) => a.state !== "done").length;
    $("bd-agenda-count").textContent = board.agenda.length ? open_ + " open" : "";
    $("bd-agenda").replaceChildren(...(board.agenda.length ? board.agenda.map((a) => item(a, false))
      : [el("li", "empty", board.note || (board.achieved.length ? "Nothing is open. Everything started today is finished." : "Nothing is on yet today."))]));
    $("bd-done-count").textContent = board.achieved.length ? board.achieved.length + " done" : "";
    $("bd-done").replaceChildren(...(board.achieved.length ? board.achieved.map((a) => item(a, true)) : [el("li", "empty", "Nothing finished yet today.")]));
    const share = board.lanesToday ? Math.round(100 * board.lanesDone / board.lanesToday) : 0;
    $("bd-meter").style.display = board.lanesToday ? "" : "none";
    $("bd-meter-fill").style.width = share + "%";
    $("bd-meter-text").textContent = board.lanesDone + " of " + board.lanesToday + " lanes finished today";
  }
  function renderAlerts() {
    const boxes = [], until = data && data.usageLimitUntil;
    if (until) boxes.push(el("div", "alert-box limit", "Usage limit reached. Lanes can carry on at " + clock(until) + "."));
    if (data && data.demo) boxes.push(el("div", "alert-box", "A made-up team, for trying the office out. Nothing here is real."));
    if (data && data.frontend && data.frontend.stale) boxes.push(el("div", "alert-box limit", "T3 Code was updated to " + data.frontend.installed + " but the office add-on is still built for " + data.frontend.built + ". Run build-frontend.py, or use View → Restore Bundled Frontend."));
    if (queueOrder.length) {
      const note = el("div", "alert-box needs", queueOrder.length === 1 ? "1 lane is waiting for your answer" : queueOrder.length + " lanes are waiting for your answer");
      const show = el("button", "btn", embedded ? "Open" : "Show");
      show.onclick = () => { if (embedded) openThread(queueOrder[0]); else select(queueOrder[0]); };
      note.append(show); boxes.push(note);
    }
    const key = boxes.map((b) => b.textContent).join("|") + queueOrder[0];
    if (key !== alertKey) { alertKey = key; $("alerts").replaceChildren(...boxes); }
  }
  function renderBar() {
    const c = counts();
    $("c-working").querySelector("b").textContent = c.working; $("c-needs").querySelector("b").textContent = c.needs_you;
    $("c-cut").querySelector("b").textContent = c.cut_off; $("c-done").querySelector("b").textContent = c.done;
    $("c-needs").classList.toggle("alert", c.needs_you > 0);
    $("c-timer").textContent = timerText();
    $("c-clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  const HINT = $("note").textContent;
  function renderHint() {
    const n = (data && data.notShown) || {}, left = (n.older || 0) + (n.extra || 0);
    const why = n.older && n.hours ? "not active in the last " + (n.hours % 24 ? n.hours + " hours" : n.hours === 24 ? "day" : n.hours / 24 + " days") : "the room is full";
    $("note").textContent = left ? HINT + "  ·  " + left + " older thread" + (left === 1 ? "" : "s") + " not shown (" + why + ")" : HINT;
    $("note").style.display = selected ? "none" : "";
  }
  function renderAll() { renderBar(); renderAlerts(); renderRoster(); renderSheet(); renderBoards(); renderHint(); }
  function select(id) { if (Boolean(id) !== Boolean(selected)) view.auto = view.auto || false; selected = id; renderAll(); }
  function openThread(id) { if (embedded) window.parent.postMessage({ source: "lane-office", type: "open-thread", threadId: id, environmentId: data && data.environmentId }, "*"); else select(id); }
  $("s-x").onclick = () => select(null);
  $("s-open").onclick = () => { if (selected) openThread(selected); };
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (selected) select(null); else if (embedded) window.parent.postMessage({ source: "lane-office", type: "close" }, "*"); } });

  async function poll() {
    try {
      const reply = await fetch("state.json", { cache: "no-store" });
      const next = await reply.json();
      if (next.error) { downWords = next.message || ""; throw new Error(next.error); }
      downWords = "";
      data = next; feedDown = false; sync(data);
      if (params.get("select") && !picked) { picked = true; const p = data.people.find((q) => String(q.number) === params.get("select")); if (p) selected = p.id; }
      renderAll();
      draw(performance.now());                 // paint straight away, even where the browser holds back animation frames
    } catch (error) { feedDown = true; console.warn("lane office:", error); }
    $("down").textContent = downWords || "The office feed is not answering. It will retry by itself.";
    $("down").style.display = feedDown ? "block" : "none";
  }

  resize(); applyTheme(); applyRoster(); fit();
  setInterval(poll, 2000); poll();
  setInterval(() => { applyTheme(); if (data) renderAll(); }, 30000);
  requestAnimationFrame(frame);
})();
