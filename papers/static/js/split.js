// Two papers side by side, as an editor splits: two groups, left and right, each with its own tabs and its own reader
// (the app's reader in a frame, with its own panel: its Ask, Notes, Words and Highlights belong to the paper it shows).
// Neither is the main one. You open papers in either: its + finds one, a link in it opens there, and the sidebar opens
// papers in the group you used last. A group holds a paper once; the other group may hold it too.
//
// Pull a tab out of the reader's tabs and let go over the right half: the split opens with that paper on the right.
// Pull a tab from one group to the other (onto its tabs or its page): it moves there. A group left without tabs closes,
// and the other goes back to being the whole reader. Swap trades the groups' places, nothing drawn again. The library
// box at the bottom asks about both papers at once. Kept between visits (localStorage).
//
//   splitPage(stale)          the /split page
//   initSplit()               once: pulling a tab out of the reader starts a split
//   inSplit() / openInSplit(id)
import { api, app, esc, go } from "./core.js";
import { icon } from "./icons.js";
import { askContext } from "./components/library-ask.js";
import { openPaperFinder } from "./components/paper-finder.js";
import { setTabs, tabsList } from "./shell.js";

const KEY = "papers.split";
const PULL = 56; // px of pull before a tab comes free
const titles = new Map(); // paper id → title

let groups = null; // [{ tabs: [id], active: id }, { tabs, active }]
let focused = 0;
let swapped = false;
let root = null; // the page while it's open

const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s?.groups?.length === 2 && s.groups.every((g) => g.tabs?.length)) { groups = s.groups; focused = s.focused || 0; swapped = !!s.swapped; (s.titles || []).forEach(([k, v]) => titles.set(k, v)); }
  } catch { groups = null; }
};
const keep = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ groups, focused, swapped, titles: [...titles].filter(([k]) => groups?.some((g) => g.tabs.includes(k))) })); } catch { /* this visit */ }
};
export const inSplit = () => !!root;

// ---------- Starting and ending ----------
function start(left, right) {
  groups = [left, right];
  focused = 1;
  swapped = false;
  keep();
  go("/split");
}
// A group with no tabs left: the other becomes the whole reader again (its tabs the reader's tabs).
function end(keepIndex) {
  const g = groups[keepIndex];
  setTabs(g.tabs.map((id) => ({ id, title: titles.get(id) || "Paper" })));
  groups = null;
  try { localStorage.removeItem(KEY); } catch { /* this visit */ }
  go(`/papers/${g.active}/read`, true);
}

// ---------- The page ----------
export async function splitPage(stale) {
  load();
  if (!groups) { go("/", true); return; }
  // their titles, for the tabs
  await Promise.all(groups.flatMap((g) => g.tabs).filter((id) => !titles.has(id))
    .map((id) => api(`/papers/${id}`).then((p) => titles.set(id, p.title)).catch(() => titles.set(id, "Paper"))));
  if (stale()) return;
  document.body.classList.add("split-on");
  app.innerHTML = `<div class="split${swapped ? " is-swapped" : ""}" id="split">${[0, 1].map((i) => `
    <section class="split-group" data-g="${i}" aria-label="${i ? "Right" : "Left"} papers">
      <div class="split-head">
        <nav class="open-tabs split-tabs" aria-label="Papers on this side"></nav>
        <button type="button" class="reader-tab-add" data-add title="Open a paper on this side" aria-label="Open a paper on this side">${icon("plus", 16)}</button>
        <span class="split-tools">
          ${i === 1 ? `<button type="button" class="tool-btn" data-swap title="Swap the two sides" aria-label="Swap the two sides">${icon("columns", 16)}</button>` : ""}
          <button type="button" class="tool-btn" data-cmd="notes" title="Notes for this paper" aria-label="Notes for this paper">${icon("note", 17)}</button>
          <button type="button" class="tool-btn" data-cmd="panel" title="Ask, notes, words and highlights for this paper" aria-label="The panel for this paper">${icon("panel", 18)}</button></span>
      </div>
      <iframe class="split-frame" title="${i ? "Right" : "Left"} paper"></iframe>
    </section>`).join("")}</div>`;
  root = app.querySelector("#split");
  // the library box asks about both papers
  const both = () => [...new Set(groups.map((g) => g.active))];
  const scope = () => askContext({ kind: "papers", label: "these two papers", paper_ids: both() });
  scope();
  const frameOf = (i) => root.querySelector(`.split-group[data-g="${i}"] .split-frame`);
  const show = (i) => {
    const f = frameOf(i), path = `/papers/${groups[i].active}/read`;
    const w = f.contentWindow;
    if (w?.__go && w.location.pathname !== path) w.__go(path);
    else if (!w?.__go) f.src = `${path}?beside=1`;
  };
  const drawGroup = (i) => {
    const g = groups[i];
    root.querySelector(`.split-group[data-g="${i}"]`).classList.toggle("is-focused", i === focused);
    root.querySelector(`.split-group[data-g="${i}"] .split-tabs`).innerHTML = g.tabs.map((id) => `<a class="tab${id === g.active ? " active" : ""}" href="/papers/${id}/read" data-id="${id}" draggable="false" title="${esc(titles.get(id) || "")}">
        ${icon("document", 14)}<span>${esc(titles.get(id) || "Paper")}</span>
        <button type="button" class="tab-x" data-close="${id}" title="Close" aria-label="Close ${esc(titles.get(id) || "")}">${icon("close", 13)}</button></a>`).join("");
  };
  const draw = () => { drawGroup(0); drawGroup(1); scope(); keep(); };
  const focus = (i) => {
    focused = i;
    [0, 1].forEach((k) => { try { frameOf(k).contentDocument?.body.classList.toggle("is-unfocused", k !== i); } catch { /* still loading */ } });
    draw();
  };
  const activate = (i, id) => { groups[i].active = id; draw(); show(i); };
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
    show(i);
  };
  const move = (from, id, to) => { remove(from, id); if (groups) add(to, id); };

  draw();
  show(0);
  show(1);
  root.querySelectorAll(".split-frame").forEach((f, i) => f.addEventListener("load", () => focus(focused)));

  // The frames tell us what happens in them (same site: they call these).
  window.__splitFocus = (win) => { const i = [0, 1].find((k) => frameOf(k).contentWindow === win); if (i !== undefined && i !== focused) focus(i); };
  window.__splitOpened = (win, id, title) => {
    const i = [0, 1].find((k) => frameOf(k).contentWindow === win);
    if (i === undefined) return;
    titles.set(id, title);
    if (!groups[i].tabs.includes(id)) groups[i].tabs = [...groups[i].tabs, id];
    groups[i].active = id;
    draw();
  };
  window.__splitOpen = (id) => add(focused, id);

  root.addEventListener("click", (e) => {
    const group = e.target.closest(".split-group");
    if (!group) return;
    const i = Number(group.dataset.g);
    const x = e.target.closest("[data-close]");
    if (x) { e.preventDefault(); return remove(i, Number(x.dataset.close)); }
    const tab = e.target.closest(".split-tabs .tab");
    if (tab) { e.preventDefault(); focus(i); return activate(i, Number(tab.dataset.id)); }
    const addBtn = e.target.closest("[data-add]");
    if (addBtn) return openPaperFinder(addBtn, { openIds: groups[i].tabs, onPick: (id, title) => { focus(i); add(i, id, title); } });
    if (e.target.closest("[data-swap]")) { swapped = !swapped; root.classList.toggle("is-swapped", swapped); keep(); return; }
    const cmd = e.target.closest("[data-cmd]")?.dataset.cmd;
    if (cmd) { focus(i); frameOf(i).contentWindow?.dispatchEvent(new CustomEvent("reader-command", { detail: cmd })); }
  });

  // Pulling a tab to the other group (onto its tabs, or anywhere over it).
  const onDown = (e) => {
    const tab = e.target.closest(".split-tabs .tab");
    if (!tab || e.button !== 0 || e.target.closest("button")) return;
    const from = Number(tab.closest(".split-group").dataset.g), id = Number(tab.dataset.id);
    pull(e, tab, {
      target: (x, y) => {
        const over = [...root.querySelectorAll(".split-group")].find((g) => { const b = g.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; });
        const to = over ? Number(over.dataset.g) : null;
        return to === null || to === from ? null : over.getBoundingClientRect();
      },
      drop: (x, y) => {
        const over = [...root.querySelectorAll(".split-group")].find((g) => { const b = g.getBoundingClientRect(); return x >= b.left && x <= b.right; });
        const to = over ? Number(over.dataset.g) : from;
        if (to !== from) { focus(to); move(from, id, to); }
      },
    });
  };
  root.addEventListener("pointerdown", onDown);

  return () => {
    root = null;
    delete window.__splitFocus; delete window.__splitOpened; delete window.__splitOpen;
    document.body.classList.remove("split-on");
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
  const place = (rect) => {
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
    place(target(m.clientX, m.clientY));
  };
  const end = (u) => {
    tab.removeEventListener("pointermove", move);
    tab.removeEventListener("pointerup", end);
    tab.removeEventListener("pointercancel", end);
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

// For the frames (?beside=1): where to tell what happens in them.
export function frameHooks() {
  if (!document.body.classList.contains("is-beside") || parent === window) return;
  window.__go = go;
  document.addEventListener("pointerdown", () => parent.__splitFocus?.(window), true);
  addEventListener("focus", () => parent.__splitFocus?.(window));
}
