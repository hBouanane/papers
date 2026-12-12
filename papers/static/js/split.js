// Two papers side by side, as an editor splits: two sides, left and right, each with its own tabs. Neither is the main
// one. You open papers in either (its + finds one, a link in a paper opens beside it, the sidebar opens papers in the
// side you used last); a side holds a paper once. Pull a tab to the other side (its tabs or its page) to move it; a
// side left without tabs closes, and the other is the whole reader again.
//
// Nothing is drawn twice: each open paper keeps its own live reader (the app's reader in a frame), shown when its tab
// is, hidden otherwise. Switching tabs, moving a paper to the other side and swapping the sides only show, hide and
// move readers that are already there. Drag the gap between the sides to share the width; the button at its top
// swaps them.
//
// One panel serves both: the usual panel (Ask, Notes, Words, Highlights) in its usual place, for one paper at a time;
// its bar says which, and lets you choose the other. Selecting in a paper (Explain, To notes, a word) turns it to that
// paper; what it cites is followed in the side showing that paper. It docks beside the papers or floats over them.
// The library box at the bottom asks about both papers at once. Kept between visits (localStorage).
//
//   splitPage(stale)   the /split page          initSplit()   once: pulling a tab out of the reader starts a split
//   inSplit()          frameHooks()             (for the frames: what they tell the split)
import { api, app, esc, go } from "./core.js";
import { icon } from "./icons.js";
import { askContext } from "./components/library-ask.js";
import { openPaperFinder } from "./components/paper-finder.js";
import { setTabs, tabsList } from "./shell.js";

const KEY = "papers.split";
const PULL = 56; // px of pull before a tab comes free
const titles = new Map(); // paper id → title

let state = null; // { groups: [{ tabs, active }, { tabs, active }], focused, swapped, share, panel: { open, float, width, ctx } }
let root = null; // the page while it's open

const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s?.groups?.length === 2 && s.groups.every((g) => g.tabs?.length)) {
      state = { focused: 0, swapped: false, share: 0.5, panel: { open: false, float: false, width: 420, ctx: null }, ...s };
      (s.titles || []).forEach(([k, v]) => titles.set(k, v));
    } else state = null;
  } catch { state = null; }
};
const keep = () => {
  if (!state) return;
  const ids = state.groups.flatMap((g) => g.tabs);
  try { localStorage.setItem(KEY, JSON.stringify({ ...state, titles: [...titles].filter(([k]) => ids.includes(k)) })); } catch { /* this visit */ }
};
export const inSplit = () => !!root;

function start(left, right) {
  state = { groups: [left, right], focused: 1, swapped: false, share: 0.5, panel: { open: false, float: false, width: 420, ctx: null } };
  keep();
  go("/split");
}
// A side with no tabs left: the other becomes the whole reader again (its tabs the reader's tabs).
function end(keepIndex) {
  const g = state.groups[keepIndex];
  setTabs(g.tabs.map((id) => ({ id, title: titles.get(id) || "Paper" })));
  state = null;
  try { localStorage.removeItem(KEY); } catch { /* this visit */ }
  go(`/papers/${g.active}/read`, true);
}

// When a frame's app is ready (it sets these), do something in it.
const whenReady = (frame, name, fn) => {
  let tries = 0;
  const tick = () => {
    const w = frame?.contentWindow;
    if (w && w[name]) return fn(w[name], w);
    if (++tries < 100) setTimeout(tick, 100);
  };
  tick();
};

export async function splitPage(stale) {
  load();
  if (!state) { go("/", true); return; }
  await Promise.all(state.groups.flatMap((g) => g.tabs).filter((id) => !titles.has(id))
    .map((id) => api(`/papers/${id}`).then((p) => titles.set(id, p.title)).catch(() => titles.set(id, "Paper"))));
  if (stale()) return;
  const { groups } = state;
  document.body.classList.add("split-on");
  app.innerHTML = `<div class="split" id="split">
      ${[0, 1].map((i) => `<section class="split-side" data-g="${i}" aria-label="${i ? "Right" : "Left"} papers">
        <div class="split-head"><nav class="open-tabs split-tabs" aria-label="Papers on this side"></nav>
          <button type="button" class="reader-tab-add" data-add title="Open a paper on this side" aria-label="Open a paper on this side">${icon("plus", 16)}</button></div>
        <div class="split-slot"></div></section>`).join(`<div class="split-gap" role="separator" aria-orientation="vertical" title="Drag to share the width">
          <button type="button" class="split-swap" data-swap title="Swap the two sides" aria-label="Swap the two sides">${icon("swap", 15)}</button></div>`)}
      <span class="split-tools">
        <button type="button" class="tool-btn" data-cmd="notes" title="Your notes on the paper the panel is for" aria-label="Notes">${icon("note", 17)}</button>
        <button type="button" class="tool-btn" data-cmd="panel" title="Ask, notes, words and highlights (n)" aria-label="The panel">${icon("panel", 18)}</button></span>
      <div class="split-frames"></div>
    </div>
    <aside class="split-panel" id="split-panel" hidden><div class="split-panel-grip" title="Drag to resize" aria-hidden="true"></div><div class="split-panel-frames"></div></aside>
    <div class="split-ctx-menu sheet" id="split-ctx-menu" hidden></div>`;
  root = app.querySelector("#split");
  const panelEl = app.querySelector("#split-panel"), ctxMenu = app.querySelector("#split-ctx-menu");
  const layer = root.querySelector(".split-frames"), panelLayer = panelEl.querySelector(".split-panel-frames");
  const frames = new Map(); // `${side}:${id}` → the reader frame of that paper on that side
  const panels = new Map(); // id → the shared panel's frame for that paper

  // ----- Layout -----
  const place = () => {
    root.style.setProperty("--share", String(state.share));
    root.classList.toggle("is-swapped", state.swapped);
    const docked = state.panel.open && !state.panel.float;
    document.body.classList.toggle("split-docked", docked);
    document.body.style.setProperty("--sp-w", `${Math.round(state.panel.width)}px`);
    panelEl.hidden = !state.panel.open;
    panelEl.classList.toggle("is-floating", state.panel.float);
    const box = root.getBoundingClientRect();
    frames.forEach((f, key) => {
      const [side, id] = key.split(":").map(Number);
      const slot = root.querySelector(`.split-side[data-g="${side}"] .split-slot`).getBoundingClientRect();
      Object.assign(f.style, { left: `${slot.left - box.left}px`, top: `${slot.top - box.top}px`, width: `${slot.width}px`, height: `${slot.height}px` });
      // hidden, not removed and not shrunk: it stays drawn, at its size, for when its tab comes back
      f.classList.toggle("is-shown", groups[side]?.active === id);
    });
    panels.forEach((f, id) => f.classList.toggle("is-shown", id === state.panel.ctx));
  };
  const sizes = new ResizeObserver(() => place());
  sizes.observe(root);

  // ----- The readers: one per open paper and side -----
  const frameFor = (side, id) => {
    const key = `${side}:${id}`;
    if (!frames.has(key)) {
      const f = document.createElement("iframe");
      f.className = "split-frame";
      f.title = titles.get(id) || "Paper";
      f.src = `/papers/${id}/read?beside=1`;
      f.addEventListener("load", () => focusMark());
      layer.append(f);
      frames.set(key, f);
    }
    return frames.get(key);
  };
  const shownFrame = (side) => frames.get(`${side}:${groups[side].active}`);
  const sideOf = (win) => { for (const [key, f] of frames) if (f.contentWindow === win) return Number(key.split(":")[0]); return null; };
  const focusMark = () => {
    root.querySelectorAll(".split-side").forEach((s) => s.classList.toggle("is-focused", Number(s.dataset.g) === state.focused));
    // only the side you use counts reading time
    frames.forEach((f, key) => { try { f.contentDocument?.body.classList.toggle("is-unfocused", Number(key.split(":")[0]) !== state.focused); } catch { /* loading */ } });
  };
  const drawTabsOf = (i) => {
    const g = groups[i];
    root.querySelector(`.split-side[data-g="${i}"] .split-tabs`).innerHTML = g.tabs.map((id) => `<a class="tab${id === g.active ? " active" : ""}" href="/papers/${id}/read" data-id="${id}" draggable="false" title="${esc(titles.get(id) || "")}">
        ${icon("document", 14)}<span>${esc(titles.get(id) || "Paper")}</span>
        <button type="button" class="tab-x" data-close="${id}" title="Close" aria-label="Close ${esc(titles.get(id) || "")}">${icon("close", 13)}</button></a>`).join("");
  };
  const tidy = () => { // readers and panels of papers no longer open go away
    frames.forEach((f, key) => { const [side, id] = key.split(":").map(Number); if (!groups[side].tabs.includes(id)) { f.remove(); frames.delete(key); } });
    const open = new Set(groups.flatMap((g) => g.tabs));
    panels.forEach((f, id) => { if (!open.has(id)) { f.remove(); panels.delete(id); } });
    if (!open.has(state.panel.ctx)) state.panel.ctx = groups[state.focused].active;
  };
  const draw = () => {
    drawTabsOf(0); drawTabsOf(1);
    groups.forEach((g, i) => frameFor(i, g.active));
    tidy();
    focusMark();
    place();
    askContext({ kind: "papers", label: "these two papers", paper_ids: [...new Set(groups.map((g) => g.active))] });
    keep();
  };
  const focus = (i) => { if (state.focused !== i) { state.focused = i; focusMark(); keep(); } };
  const activate = (i, id) => { groups[i].active = id; draw(); };
  const add = (i, id, title) => {
    if (title) titles.set(id, title);
    if (!groups[i].tabs.includes(id)) groups[i].tabs = [...groups[i].tabs, id];
    activate(i, id);
  };
  const remove = (i, id) => {
    const g = groups[i], at = g.tabs.indexOf(id);
    g.tabs = g.tabs.filter((x) => x !== id);
    if (!g.tabs.length) return end(1 - i);
    if (g.active === id) g.active = g.tabs[Math.max(0, at - 1)];
    draw();
  };
  // to the other side: its reader moves with it (nothing drawn again), unless that side has the paper already
  const move = (from, id, to) => {
    const f = frames.get(`${from}:${id}`);
    if (f && !frames.has(`${to}:${id}`)) { frames.delete(`${from}:${id}`); frames.set(`${to}:${id}`, f); }
    groups[from].tabs = groups[from].tabs.filter((x) => x !== id);
    if (!groups[to].tabs.includes(id)) groups[to].tabs = [...groups[to].tabs, id];
    groups[to].active = id;
    focus(to);
    if (!groups[from].tabs.length) return end(to);
    if (groups[from].active === id) groups[from].active = groups[from].tabs[groups[from].tabs.length - 1];
    draw();
  };

  // ----- The shared panel -----
  const panelFor = (id) => {
    if (!panels.has(id)) {
      const f = document.createElement("iframe");
      f.className = "split-panel-frame";
      f.title = `The panel for ${titles.get(id) || "this paper"}`;
      f.src = `/papers/${id}/read?beside=1&panel=1`;
      panelLayer.append(f);
      panels.set(id, f);
    }
    return panels.get(id);
  };
  const openPanel = (id = state.panel.ctx || groups[state.focused].active) => {
    state.panel.ctx = id;
    state.panel.open = true;
    panelFor(id);
    place();
    keep();
  };
  const closePanel = () => { state.panel.open = false; place(); keep(); };
  // what a paper (or the split's buttons) asks of the panel: it turns to that paper first
  const ask = (id, method, args = []) => {
    if (method === "refresh") { if (panels.has(id)) whenReady(panels.get(id), "__panel", (p) => p.refresh()); return; }
    if (method === "toggle" && state.panel.open && state.panel.ctx === id) return closePanel();
    if (method === "setOpen" && args[0] === false) return state.panel.ctx === id && closePanel();
    openPanel(id);
    const f = panels.get(id);
    if (method === "toggle") return;
    if (method === "event") return whenReady(f, "__panel", (_, w) => w.dispatchEvent(new CustomEvent(args[0], { detail: args[1] })));
    if (method === "setOpen" && (args[1] === "notes" || args[1] === "words")) whenReady(f, "__panel", (p) => p.refresh());
    whenReady(f, "__panel", (p) => p[method]?.(...args));
  };
  // what the panel points to (a citation, a page in the notes): followed in the side showing that paper
  const follow = (id, name, args) => {
    let side = [state.focused, 1 - state.focused].find((i) => groups[i].active === id);
    if (side === undefined) {
      side = [state.focused, 1 - state.focused].find((i) => groups[i].tabs.includes(id));
      if (side === undefined) { side = state.focused; groups[side].tabs.push(id); }
      groups[side].active = id;
      draw();
    }
    focus(side);
    whenReady(shownFrame(side), name, (fn) => fn(...args));
  };
  // which paper the panel is for: the papers shown on either side
  const choose = (at) => {
    const box = panelEl.getBoundingClientRect();
    const ids = [...new Set([groups[0].active, groups[1].active])];
    ctxMenu.innerHTML = ids.map((id) => `<button type="button" data-ctx="${id}" class="${id === state.panel.ctx ? "is-on" : ""}">
      ${icon(id === state.panel.ctx ? "check" : "document", 14)}<span>${esc(titles.get(id) || "Paper")}</span>
      <small>${groups[0].active === id && groups[1].active === id ? "both sides" : groups[0].active === id ? (state.swapped ? "right" : "left") : (state.swapped ? "left" : "right")}</small></button>`).join("");
    Object.assign(ctxMenu.style, { left: `${box.left + at.left}px`, top: `${box.top + at.top + 6}px` });
    ctxMenu.hidden = false;
  };
  ctxMenu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ctx]");
    ctxMenu.hidden = true;
    if (b) openPanel(Number(b.dataset.ctx));
  });
  const shut = (e) => { if (!ctxMenu.hidden && !ctxMenu.contains(e.target)) ctxMenu.hidden = true; };
  document.addEventListener("pointerdown", shut);

  window.__splitPanel = ask;
  window.__splitCite = (id, kind, ref) => follow(id, "__cite", [kind, ref]);
  window.__splitJump = (id, page) => follow(id, "__jump", [page]);
  window.__splitChoose = choose;
  window.__splitFloat = () => { state.panel.float = !state.panel.float; place(); keep(); };
  window.__splitPanelClose = closePanel;
  window.__splitFocus = (win) => { const i = sideOf(win); if (i !== null) focus(i); };
  window.__splitOpened = (win, id, title) => { // a link in a paper opened another: it opens on that side
    const i = sideOf(win);
    if (i === null || groups[i].active === id) return;
    titles.set(id, title);
    // that reader now shows the new paper: it becomes that paper's reader
    for (const [key, f] of frames) if (f.contentWindow === win) { frames.delete(key); if (!frames.has(`${i}:${id}`)) frames.set(`${i}:${id}`, f); else f.remove(); }
    if (!groups[i].tabs.includes(id)) groups[i].tabs = [...groups[i].tabs, id];
    groups[i].active = id;
    draw();
  };
  window.__splitOpen = (id) => add(state.focused, id);

  draw();
  if (state.panel.open) openPanel(state.panel.ctx);

  // ----- Clicks: tabs, +, swap, the panel's buttons -----
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-swap]")) { state.swapped = !state.swapped; place(); keep(); return; }
    const cmd = e.target.closest("[data-cmd]")?.dataset.cmd;
    if (cmd === "panel") return state.panel.open ? closePanel() : openPanel();
    if (cmd === "notes") return ask(state.panel.ctx || groups[state.focused].active, "setOpen", [true, "doc"]);
    const side = e.target.closest(".split-side");
    if (!side) return;
    const i = Number(side.dataset.g);
    const x = e.target.closest("[data-close]");
    if (x) { e.preventDefault(); return remove(i, Number(x.dataset.close)); }
    const tab = e.target.closest(".split-tabs .tab");
    if (tab) { e.preventDefault(); focus(i); return activate(i, Number(tab.dataset.id)); }
    const addBtn = e.target.closest("[data-add]");
    if (addBtn) openPaperFinder(addBtn, { openIds: groups[i].tabs, onPick: (id, title) => { focus(i); add(i, id, title); } });
  });
  const onKey = (e) => { if (e.key === "Escape") ctxMenu.hidden = true; };
  addEventListener("keydown", onKey);

  // ----- Dragging: the gap shares the width; the panel's edge sets its width; tabs move between the sides -----
  const drag = (el, onMove) => el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    document.body.classList.add("split-resizing");
    const move = (m) => { onMove(m); place(); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", () => {
      el.removeEventListener("pointermove", move);
      document.body.classList.remove("split-resizing");
      keep();
    }, { once: true });
  });
  drag(root.querySelector(".split-gap"), (m) => {
    const b = root.getBoundingClientRect();
    const x = (m.clientX - b.left) / b.width;
    state.share = Math.min(0.8, Math.max(0.2, state.swapped ? 1 - x : x));
  });
  drag(panelEl.querySelector(".split-panel-grip"), (m) => {
    state.panel.width = Math.min(760, Math.max(320, panelEl.getBoundingClientRect().right - m.clientX));
  });
  root.addEventListener("pointerdown", (e) => {
    const tab = e.target.closest(".split-tabs .tab");
    if (!tab || e.button !== 0 || e.target.closest("button")) return;
    const from = Number(tab.closest(".split-side").dataset.g), id = Number(tab.dataset.id);
    const over = (x, y) => [...root.querySelectorAll(".split-side")].find((s) => { const b = s.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; });
    pull(e, tab, {
      target: (x, y) => { const s = over(x, y); return s && Number(s.dataset.g) !== from ? s.getBoundingClientRect() : null; },
      drop: (x, y) => { const s = over(x, y); if (s && Number(s.dataset.g) !== from) move(from, id, Number(s.dataset.g)); },
    });
  });

  return () => {
    root = null;
    sizes.disconnect();
    document.removeEventListener("pointerdown", shut);
    removeEventListener("keydown", onKey);
    ["__splitPanel", "__splitCite", "__splitJump", "__splitChoose", "__splitFloat", "__splitPanelClose", "__splitFocus", "__splitOpened", "__splitOpen"]
      .forEach((k) => delete window[k]);
    document.body.classList.remove("split-on", "split-docked");
    askContext(null);
  };
}

// ---------- Pulling a tab (held back as if drawn out of water, then free, an outline where it will land) ----------
function pull(e, tab, { target, drop }) {
  const x0 = e.clientX, y0 = e.clientY;
  let moved = false, free = false, ghost = null, hint = null, frame = 0, gx = 0, gy = 0, tx = 0, ty = 0, vx = 0;
  try { tab.setPointerCapture(e.pointerId); } catch { /* gone already */ } // keeps the pointer even over the frames
  const float = () => {
    gx += (tx - gx) * 0.28; gy += (ty - gy) * 0.28; vx = vx * 0.8 + (tx - gx) * 0.2;
    ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${Math.max(-8, Math.min(8, vx * 0.35))}deg)`;
    frame = requestAnimationFrame(float);
  };
  const show = (rect) => {
    if (!rect) { hint.classList.remove("is-on", "is-ready"); return; }
    Object.assign(hint.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    hint.classList.add("is-on", "is-ready");
  };
  const move = (m) => {
    const dx = m.clientX - x0, dy = m.clientY - y0, d = Math.hypot(dx, dy);
    if (!moved && d < 4) return;
    moved = true;
    if (!free) {
      const k = 0.45 / (1 + d / 80);
      tab.classList.add("is-pulling");
      tab.style.transform = `translate(${dx * k}px, ${dy * k}px) scale(${1 + Math.min(d, PULL) / 700})`;
      if (d <= PULL) return;
      free = true;
      document.body.classList.add("split-dragging"); // the frames let the pointer through to the page
      const b = tab.getBoundingClientRect();
      ghost = Object.assign(document.createElement("div"), { className: "tab-ghost", textContent: tab.textContent.trim() });
      ghost.style.width = `${Math.min(240, b.width)}px`;
      document.body.append(ghost);
      gx = b.left; gy = b.top;
      tab.classList.remove("is-pulling");
      tab.style.transform = "";
      tab.classList.add("is-lifted");
      hint = Object.assign(document.createElement("div"), { className: "dock-hint" });
      document.body.append(hint);
      frame = requestAnimationFrame(float);
    }
    tx = m.clientX - ghost.offsetWidth / 2;
    ty = m.clientY - 18;
    show(target(m.clientX, m.clientY));
  };
  const end = (u) => {
    tab.removeEventListener("pointermove", move);
    tab.removeEventListener("pointerup", end);
    tab.removeEventListener("pointercancel", end);
    document.body.classList.remove("split-dragging");
    if (moved) { // the click that ends a drag isn't a click (and only that one: it comes at once, or not at all)
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", eat, { capture: true }), 80);
    }
    if (!free) {
      tab.classList.remove("is-pulling");
      tab.classList.add("is-settling");
      tab.style.transform = "";
      setTimeout(() => tab.classList.remove("is-settling"), 450);
      return;
    }
    cancelAnimationFrame(frame);
    hint?.remove();
    tab.classList.remove("is-lifted");
    ghost.classList.add("is-landing");
    ghost.style.opacity = "0";
    setTimeout(() => ghost.remove(), 360);
    if (u.type === "pointerup" && target(u.clientX, u.clientY)) drop(u.clientX, u.clientY);
  };
  tab.addEventListener("pointermove", move);
  tab.addEventListener("pointerup", end);
  tab.addEventListener("pointercancel", end);
}

// ---------- From the reader: pull a tab out to start a split ----------
export function initSplit() {
  document.addEventListener("pointerdown", (e) => {
    if (!document.body.classList.contains("reading") || document.body.classList.contains("is-beside")) return;
    const tab = e.target.closest(".reader-tabs .open-tabs .tab");
    if (!tab || e.button !== 0 || e.target.closest("button")) return;
    const id = Number((tab.getAttribute("href").match(/\/papers\/(\d+)/) || [])[1]);
    const here = Number((location.pathname.match(/^\/papers\/(\d+)/) || [])[1]);
    const list = tabsList();
    if (!id || list.length < 2) return; // one paper: nothing to put beside it
    const strip = document.querySelector(".reader-tabs");
    const rightHalf = () => {
      const s = document.getElementById("scroller")?.getBoundingClientRect();
      const left = s ? s.left : 0, right = s ? s.right : innerWidth, top = strip.getBoundingClientRect().top;
      return { left: left + (right - left) / 2, top, width: (right - left) / 2, height: (s ? s.bottom : innerHeight) - top };
    };
    pull(e, tab, {
      target: (x, y) => { const h = rightHalf(); return x > h.left || y > strip.getBoundingClientRect().bottom + 30 ? h : null; },
      drop: () => {
        list.forEach((t) => titles.set(t.id, t.title));
        const leftTabs = list.map((t) => t.id).filter((x) => x !== id);
        const leftActive = id === here ? leftTabs[leftTabs.length - 1] : here || leftTabs[0];
        start({ tabs: leftTabs, active: leftActive }, { tabs: [id], active: id });
      },
    });
  });
}

// For the frames (?beside=1): what they tell the split.
export function frameHooks() {
  if (!document.body.classList.contains("is-beside") || parent === window) return;
  window.__go = go;
  document.addEventListener("pointerdown", () => parent.__splitFocus?.(window), true);
  addEventListener("focus", () => parent.__splitFocus?.(window));
}
