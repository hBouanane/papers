// The reader, as an editor: one side of tabs, or two side by side. Each open paper keeps its own live reader (the
// app's reader in a frame), shown when its tab is and hidden otherwise, so going from one paper to another, moving a
// paper to the other side and swapping the sides never draw a paper again.
//
// Pull a tab over the right half to split: it opens beside, in a side of its own; neither side is the main one. You
// open papers in either (its +, a link in a paper, the sidebar: in the side you used last); a side holds a paper once.
// Pull a tab to the other side (its tabs or its page) to move it; a side left without tabs closes. Drag the gap
// between the sides to share the width; the button at its top swaps them.
//
// One panel serves the papers: the usual panel (Ask, Notes, Words, Highlights) in its usual place, for one paper at a
// time; its bar says which, and lets you choose (with two sides open). Selecting in a paper (Explain, To notes, a
// word) turns it to that paper; what it cites is followed in the side showing that paper. It docks beside the papers
// or floats over them. With two sides, the library box at the bottom asks about both papers. Kept between visits.
//
//   readerHost(id, stale)   /papers/:id/read (and /split)        showInHost(id)   that paper, without leaving
//   inSplit()               frameHooks()   (for the frames: what they tell the host)
import { api, app, esc, go } from "./core.js";
import { icon } from "./icons.js";
import { askBarFor, askContext } from "./components/library-ask.js";
import { openPaperFinder } from "./components/paper-finder.js";
import { setTabs, shellFor, tabsList } from "./shell.js";
import { liftChip } from "./paper/reader/fly.js";

const KEY = "papers.split";
const PULL = 56; // px of pull before a tab comes free
const titles = new Map(); // paper id → title

let state = null; // { groups: [{ tabs, active }] (one or two), focused, swapped, share, panel: { open, float, width, ctx } }
let host = null; // the page's controls while it's open

const fresh = (groups) => ({ groups, focused: 0, swapped: false, share: 0.5, panel: { open: false, float: false, width: 420, ctx: null } });
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s?.groups?.length >= 1 && s.groups.every((g) => g.tabs?.length)) {
      state = { ...fresh(s.groups), ...s, panel: { ...fresh([]).panel, ...(s.panel || {}) } };
      (s.titles || []).forEach(([k, v]) => titles.set(k, v));
      state.focused = Math.min(state.focused, state.groups.length - 1);
    } else state = null;
  } catch { state = null; }
};
const keep = () => {
  if (!state) return;
  const ids = state.groups.flatMap((g) => g.tabs);
  try { localStorage.setItem(KEY, JSON.stringify({ ...state, titles: [...titles].filter(([k]) => ids.includes(k)) })); } catch { /* this visit */ }
  setTabs([...new Set(ids)].map((id) => ({ id, title: titles.get(id) || "Paper" }))); // the sidebar and other pages know them
};
export const inSplit = () => !!host;
export const showInHost = (id) => host?.show(id);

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

export async function readerHost(wanted, stale) {
  load();
  if (!state) {
    const open = tabsList().map((t) => { titles.set(t.id, t.title); return t.id; });
    if (!wanted && !open.length) { go("/", true); return; }
    state = fresh([{ tabs: open.length ? open : [wanted], active: wanted || open[open.length - 1] }]);
  }
  if (wanted) {
    if (!state.groups.some((g) => g.tabs.includes(wanted))) state.groups[state.focused].tabs.push(wanted);
    const side = [state.focused, ...state.groups.keys()].find((i) => state.groups[i].tabs.includes(wanted));
    state.groups[side].active = wanted;
    state.focused = side;
  }
  await Promise.all(state.groups.flatMap((g) => g.tabs).filter((id) => !titles.has(id))
    .map((id) => api(`/papers/${id}`).then((p) => titles.set(id, p.title)).catch(() => titles.set(id, "Paper"))));
  if (stale()) return;
  const { groups } = state;
  document.body.classList.add("split-on");
  app.innerHTML = `<div class="split" id="split"><div class="split-grid"></div>
      <span class="split-tools">
        <button type="button" class="tool-btn" data-cmd="notes" title="Your notes on the paper (the panel's paper)" aria-label="Notes">${icon("note", 17)}</button>
        <button type="button" class="tool-btn" data-cmd="panel" title="Ask, notes, words and highlights (n)" aria-label="The panel">${icon("panel", 18)}</button></span>
      <div class="split-frames"></div></div>
    <aside class="split-panel" id="split-panel" hidden><div class="split-panel-grip" title="Drag to resize" aria-hidden="true"></div><div class="split-panel-frames"></div></aside>
    <div class="split-ctx-menu sheet" id="split-ctx-menu" hidden></div>`;
  const root = app.querySelector("#split"), grid = root.querySelector(".split-grid");
  const panelEl = app.querySelector("#split-panel"), ctxMenu = app.querySelector("#split-ctx-menu");
  const layer = root.querySelector(".split-frames"), panelLayer = panelEl.querySelector(".split-panel-frames");
  const frames = new Map(); // `${side}:${id}` → that paper's reader on that side
  const panels = new Map(); // id → the panel's frame for that paper
  const wides = new Set(); // the papers whose panel has a tab pulled out (twice as wide)
  const fulls = new Set(); // the papers whose panel is in full view (over the papers)

  // ----- The sides (one or two): drawn again when their number changes; the readers stay where they are -----
  let built = 0;
  const build = () => {
    built = groups.length;
    root.classList.toggle("is-split", built === 2);
    grid.innerHTML = groups.map((_, i) => `<section class="split-side" data-g="${i}" aria-label="${built === 2 ? (i ? "Right papers" : "Left papers") : "Open papers"}">
        <div class="split-head"><a href="/" class="tool-btn split-back" title="Back to the library" aria-label="Back to the library">${icon("back", 17)}</a>
          <nav class="open-tabs split-tabs" aria-label="Papers on this side"></nav>
          <button type="button" class="reader-tab-add" data-add title="Open a paper${built === 2 ? " on this side" : ""}" aria-label="Open a paper">${icon("plus", 16)}</button></div>
        <div class="split-slot"></div></section>`).join(`<div class="split-gap" role="separator" aria-orientation="vertical" title="Drag to share the width">
          <button type="button" class="split-swap" data-swap title="Swap the two sides" aria-label="Swap the two sides">${icon("swap", 15)}</button></div>`);
  };

  // ----- Layout -----
  const place = () => {
    if (built !== groups.length) build();
    root.style.setProperty("--share", String(state.share));
    root.classList.toggle("is-swapped", state.swapped && groups.length === 2);
    document.body.classList.toggle("split-docked", state.panel.open && !state.panel.float);
    document.body.classList.toggle("split-panel-open", state.panel.open); // (its buttons leave the papers' bar)
    // the panels of the papers on screen are made ready in the background, so turning to one is at once
    if (state.panel.open) groups.forEach((g) => panelFor(g.active));
    // (a tab pulled out of the panel gets a pane of its own beside it: the panel is twice as wide)
    const isWide = wides.has(state.panel.ctx);
    const wide = isWide ? Math.min(state.panel.width * 2 + 8, innerWidth * 0.62) : state.panel.width;
    document.body.style.setProperty("--sp-w", `${Math.round(wide)}px`);
    panelEl.hidden = !state.panel.open;
    panelEl.classList.toggle("is-floating", state.panel.float);
    panelEl.classList.toggle("is-full", fulls.has(state.panel.ctx));
    const box = root.getBoundingClientRect();
    frames.forEach((f, key) => {
      const [side, id] = key.split(":").map(Number);
      const slot = root.querySelector(`.split-side[data-g="${side}"] .split-slot`)?.getBoundingClientRect();
      if (!slot) return;
      Object.assign(f.style, { left: `${slot.left - box.left}px`, top: `${slot.top - box.top}px`, width: `${slot.width}px`, height: `${slot.height}px` });
      // hidden, not removed and not shrunk: it stays drawn, at its size, for when its tab comes back
      f.classList.toggle("is-shown", groups[side]?.active === id);
    });
    // the panel for the paper it's for, once it's ready; until then the one already on screen stays (no blank)
    const want = panels.get(state.panel.ctx);
    const showing = want?.dataset.ready ? want : [...panels.values()].find((f) => f.classList.contains("is-shown")) || want;
    panels.forEach((f) => f.classList.toggle("is-shown", f === showing));
  };
  const sizes = new ResizeObserver(() => place());
  sizes.observe(root);

  // ----- The readers -----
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
    root.querySelectorAll(".split-side").forEach((s) => s.classList.toggle("is-focused", groups.length === 2 && Number(s.dataset.g) === state.focused));
    // only the side you use counts reading time
    frames.forEach((f, key) => { try { f.contentDocument?.body.classList.toggle("is-unfocused", Number(key.split(":")[0]) !== state.focused); } catch { /* loading */ } });
    // the panel's paper chooser and its float button are for two sides
    panels.forEach((f) => { try { f.contentDocument?.body.classList.toggle("split-one", groups.length === 1); } catch { /* loading */ } });
  };
  const drawTabsOf = (i) => {
    const g = groups[i];
    const nav = root.querySelector(`.split-side[data-g="${i}"] .split-tabs`);
    if (nav) nav.innerHTML = g.tabs.map((id) => `<a class="tab${id === g.active ? " active" : ""}" href="/papers/${id}/read" data-id="${id}" draggable="false" title="${esc(titles.get(id) || "")}">
        ${icon("document", 14)}<span>${esc(titles.get(id) || "Paper")}</span>
        <button type="button" class="tab-x" data-close="${id}" title="Close" aria-label="Close ${esc(titles.get(id) || "")}">${icon("close", 13)}</button></a>`).join("");
  };
  const tidy = () => { // readers and panels of papers no longer open go away
    frames.forEach((f, key) => { const [side, id] = key.split(":").map(Number); if (!groups[side]?.tabs.includes(id)) { f.remove(); frames.delete(key); } });
    const open = new Set(groups.flatMap((g) => g.tabs));
    panels.forEach((f, id) => { if (!open.has(id)) { f.remove(); panels.delete(id); } });
    if (!open.has(state.panel.ctx)) state.panel.ctx = groups[state.focused].active;
  };
  const draw = () => {
    if (built !== groups.length) build();
    // one side: the panel is for the paper you're on (with two, for the one you chose in its bar)
    if (groups.length === 1 && state.panel.open && state.panel.ctx !== groups[0].active) { state.panel.ctx = groups[0].active; panelFor(state.panel.ctx); }
    groups.forEach((_, i) => drawTabsOf(i));
    groups.forEach((g, i) => frameFor(i, g.active));
    tidy();
    focusMark();
    place();
    // the address is the paper you're on (a reload comes back to it); with two sides the library box asks about both
    const path = `/papers/${groups[state.focused].active}/read`;
    if (location.pathname !== path) history.replaceState(null, "", path);
    shellFor(path);
    askBarFor(groups.length === 2 ? "/split" : path);
    askContext(groups.length === 2 ? { kind: "papers", label: "these two papers", paper_ids: [...new Set(groups.map((g) => g.active))] } : null);
    keep();
  };
  const focus = (i) => { if (state.focused !== i) { state.focused = i; draw(); } };
  const activate = (i, id) => { groups[i].active = id; state.focused = i; draw(); };
  const add = (i, id, title) => {
    if (title) titles.set(id, title);
    if (!groups[i].tabs.includes(id)) groups[i].tabs = [...groups[i].tabs, id];
    activate(i, id);
  };
  // a side with no tabs left closes; the last one going leaves the reader
  const close = (i) => {
    groups.splice(i, 1);
    // its readers' keys follow their side's new place
    if (i === 0) {
      for (const [key, f] of [...frames]) { const [side, id] = key.split(":").map(Number); if (side === 1) { frames.delete(key); frames.set(`0:${id}`, f); } }
    }
    state.focused = 0;
    state.swapped = false;
  };
  const remove = (i, id) => {
    const g = groups[i], at = g.tabs.indexOf(id);
    g.tabs = g.tabs.filter((x) => x !== id);
    frames.get(`${i}:${id}`)?.remove();
    frames.delete(`${i}:${id}`);
    if (!g.tabs.length) {
      if (groups.length === 1) { state = null; try { localStorage.removeItem(KEY); } catch { /* */ } setTabs([]); return go("/"); }
      close(i);
    } else if (g.active === id) g.active = g.tabs[Math.max(0, at - 1)];
    draw();
  };
  // to the other side (a new side when there's one): its reader moves with it, nothing drawn again
  const move = (from, id, to) => {
    if (to === groups.length) groups.push({ tabs: [], active: id });
    const f = frames.get(`${from}:${id}`);
    frames.delete(`${from}:${id}`);
    if (f && !frames.has(`${to}:${id}`)) frames.set(`${to}:${id}`, f); else f?.remove();
    groups[from].tabs = groups[from].tabs.filter((x) => x !== id);
    if (!groups[to].tabs.includes(id)) groups[to].tabs = [...groups[to].tabs, id];
    groups[to].active = id;
    state.focused = to;
    if (!groups[from].tabs.length) close(from);
    else if (groups[from].active === id) groups[from].active = groups[from].tabs[groups[from].tabs.length - 1];
    draw();
  };

  // ----- The panel -----
  const panelFor = (id) => {
    if (!panels.has(id)) {
      const f = document.createElement("iframe");
      f.className = "split-panel-iframe";
      f.title = `The panel for ${titles.get(id) || "this paper"}`;
      f.src = `/papers/${id}/read?beside=1&panel=1`;
      f.addEventListener("load", () => focusMark());
      panelLayer.append(f);
      panels.set(id, f);
      whenReady(f, "__panel", () => { f.dataset.ready = "1"; place(); });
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
  // what a paper (or the host's buttons) asks of the panel: it turns to that paper first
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
    const order = [state.focused, ...groups.keys()];
    let side = order.find((i) => groups[i].active === id);
    if (side === undefined) {
      side = order.find((i) => groups[i].tabs.includes(id)) ?? state.focused;
      if (!groups[side].tabs.includes(id)) groups[side].tabs.push(id);
      groups[side].active = id;
    }
    state.focused = side;
    draw();
    whenReady(shownFrame(side), name, (fn) => fn(...args));
  };
  const choose = (at) => {
    const box = panelEl.getBoundingClientRect();
    const ids = [...new Set(groups.map((g) => g.active))];
    const where = (id) => (groups.length === 1 ? "" : groups.every((g) => g.active === id) ? "both sides"
      : (groups[0].active === id) !== state.swapped ? "left" : "right");
    ctxMenu.innerHTML = ids.map((id) => `<button type="button" data-ctx="${id}" class="${id === state.panel.ctx ? "is-on" : ""}">
      ${icon(id === state.panel.ctx ? "check" : "document", 14)}<span>${esc(titles.get(id) || "Paper")}</span><small>${where(id)}</small></button>`).join("");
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

  const hooks = {
    __splitPanel: ask,
    // a citation clicked in the panel: its chip lifts here, over everything, and lands on the place in the paper's
    // reader (whose positions are its own: they're moved into the host's)
    __splitCite: (id, kind, ref, from) => {
      const chip = from ? liftChip({ getBoundingClientRect: () => from }, ref) : null;
      const side = () => [state.focused, ...groups.keys()].find((i) => groups[i].active === id);
      const lands = chip && {
        land: (to) => {
          const f = side() !== undefined ? shownFrame(side())?.getBoundingClientRect() : null;
          return chip.land(to && f ? { left: to.left + f.left, top: to.top + f.top, width: to.width, height: to.height } : null);
        },
        drop: () => chip.drop(),
      };
      follow(id, "__cite", [kind, ref, null, lands]);
    },
    __splitJump: (id, page) => follow(id, "__jump", [page]),
    __splitChoose: choose,
    __splitFloat: () => { state.panel.float = !state.panel.float; place(); keep(); },
    __splitPanelClose: closePanel,
    __splitPanelFull: (on, win) => {
      const id = [...panels].find(([, f]) => f.contentWindow === win)?.[0];
      if (id === undefined) return;
      if (on) fulls.add(id); else fulls.delete(id);
      place();
    },
    // "Are you still here?" from a paper: the whole page softens (not just that paper), and its answer goes back there
    __splitAway: (win, on) => {
      document.body.classList.toggle("reader-away", on);
      let card = document.getElementById("split-away");
      if (!on) { card?.remove(); return; }
      if (card) return;
      card = document.createElement("div");
      card.id = "split-away";
      card.className = "reader-away-card";
      card.setAttribute("role", "dialog");
      card.innerHTML = `<p class="reader-away-title">Are you still here?</p>
        <p class="reader-away-text">Reading time stopped counting while you were away.</p><button type="button" class="button">I'm here</button>`;
      document.body.append(card);
      card.querySelector("button").onclick = () => win.__backHere?.();
      card.querySelector("button").focus({ preventScroll: true });
    },
    __splitPanelWide: (on, win) => {
      const id = [...panels].find(([, f]) => f.contentWindow === win)?.[0];
      if (id === undefined) return;
      if (on) wides.add(id); else wides.delete(id);
      place();
    },
    __splitFocus: (win) => { const i = sideOf(win); if (i !== null) focus(i); },
    __splitOpened: (win, id, title) => { // a link in a paper opened another: it opens on that side, in that reader
      const i = sideOf(win);
      if (i === null || groups[i].active === id) return;
      titles.set(id, title);
      for (const [key, f] of frames) if (f.contentWindow === win) { frames.delete(key); if (!frames.has(`${i}:${id}`)) frames.set(`${i}:${id}`, f); else f.remove(); }
      if (!groups[i].tabs.includes(id)) groups[i].tabs = [...groups[i].tabs, id];
      groups[i].active = id;
      draw();
    },
    __splitOpen: (id) => add(state.focused, id),
  };
  Object.assign(window, hooks);

  // ----- Clicks: tabs, +, back, swap, the panel's buttons -----
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-swap]")) { state.swapped = !state.swapped; place(); keep(); return; }
    const cmd = e.target.closest("[data-cmd]")?.dataset.cmd;
    if (cmd === "panel") return state.panel.open ? closePanel() : openPanel(groups[state.focused].active);
    if (cmd === "notes") return ask(state.panel.ctx || groups[state.focused].active, "setOpen", [true, "doc"]);
    const side = e.target.closest(".split-side");
    if (!side) return;
    const i = Number(side.dataset.g);
    const x = e.target.closest("[data-close]");
    if (x) { e.preventDefault(); return remove(i, Number(x.dataset.close)); }
    const tab = e.target.closest(".split-tabs .tab");
    if (tab) { e.preventDefault(); return activate(i, Number(tab.dataset.id)); }
    const addBtn = e.target.closest("[data-add]");
    if (addBtn) openPaperFinder(addBtn, { openIds: groups[i].tabs, onPick: (id, title) => add(i, id, title) });
  });
  const onKey = (e) => {
    if (e.key === "Escape") ctxMenu.hidden = true;
    if (e.key === "n" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.("input, textarea, select, [contenteditable]")) {
      if (state.panel.open) closePanel(); else openPanel();
    }
  };
  addEventListener("keydown", onKey);

  // ----- Dragging: the gap shares the width; the panel's edge sets its width; tabs split off or move between sides -----
  const drag = (getEl, onMove) => root.parentNode.addEventListener("pointerdown", (e) => {
    const el = getEl(e);
    if (!el || e.button !== 0 || e.target.closest("button")) return;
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
  drag((e) => e.target.closest(".split-gap"), (m) => {
    const b = root.getBoundingClientRect();
    const x = (m.clientX - b.left) / b.width;
    state.share = Math.min(0.8, Math.max(0.2, state.swapped ? 1 - x : x));
  });
  drag((e) => e.target.closest(".split-panel-grip"), (m) => {
    const w = panelEl.getBoundingClientRect().right - m.clientX;
    state.panel.width = Math.min(760, Math.max(320, wides.has(state.panel.ctx) ? (w - 8) / 2 : w));
  });
  root.addEventListener("pointerdown", (e) => {
    const tab = e.target.closest(".split-tabs .tab");
    if (!tab || e.button !== 0 || e.target.closest("button")) return;
    const from = Number(tab.closest(".split-side").dataset.g), id = Number(tab.dataset.id);
    // where it would go: the other side; with one side, the right half of the paper (a new side)
    const where = (x, y) => {
      if (groups.length === 1) {
        if (groups[0].tabs.length < 2) return null; // one paper: nothing to put beside it
        // (the new side: the right half, from its tab bar down, as it will be)
        const s = root.querySelector(".split-side").getBoundingClientRect();
        return x > s.left + s.width / 2 ? { to: 1, rect: { left: s.left + s.width / 2, top: s.top, width: s.width / 2, height: s.height } } : null;
      }
      const s = [...root.querySelectorAll(".split-side")].find((el) => { const b = el.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; });
      return s && Number(s.dataset.g) !== from ? { to: Number(s.dataset.g), rect: s.getBoundingClientRect() } : null;
    };
    pull(e, tab, {
      target: (x, y) => where(x, y)?.rect || null,
      drop: (x, y) => { const w = where(x, y); if (w) move(from, id, w.to); },
    });
  });

  host = {
    show(id) { // a paper asked for from outside (the sidebar, a link): to the side that has it, or the one you use
      if (!state) return;
      const side = [state.focused, ...groups.keys()].find((i) => groups[i].tabs.includes(id));
      if (side !== undefined) return activate(side, id);
      if (!titles.has(id)) api(`/papers/${id}`).then((p) => { titles.set(id, p.title); draw(); }).catch(() => {});
      add(state.focused, id);
    },
  };
  draw();
  if (state.panel.open) openPanel(state.panel.ctx);

  return () => {
    host = null;
    sizes.disconnect();
    document.removeEventListener("pointerdown", shut);
    removeEventListener("keydown", onKey);
    Object.keys(hooks).forEach((k) => delete window[k]);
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

// For the frames (?beside=1): what they tell the host.
export function frameHooks() {
  if (!document.body.classList.contains("is-beside") || parent === window) return;
  window.__go = go;
  document.addEventListener("pointerdown", () => parent.__splitFocus?.(window), true);
  addEventListener("focus", () => parent.__splitFocus?.(window));
}
