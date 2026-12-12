// Two papers side by side, opened the way the panel's tabs come apart: pull another paper's tab out of the tab strip
// (it holds back, then comes free and floats with you, an outline showing where it will open) and let go over the
// paper: it opens in a second pane at the right, a whole reader of its own (the app in a frame, without the sidebar
// and tabs). Its tab moves there: a paper is in one place at a time. Pull that tab back onto the strip to close it.
// Swap trades the two sides at once, with nothing drawn again. Kept for the visit (sessionStorage).
//
//   setupBeside(r, { closePanes }) → { open(id), close(), cleanup }
import { api, esc } from "../../core.js";
import { icon } from "../../icons.js";
import { drawTabs } from "../../shell.js";

const KEY = (id) => `papers.beside.${id}`;
const PULL = 56; // px of pull before a tab comes free

export function setupBeside(r, { closePanes = () => {} } = {}) {
  const { id } = r;
  let pane = null, other = null;
  const remember = () => {
    try {
      if (other) sessionStorage.setItem(KEY(id), JSON.stringify({ id: other, swapped: document.body.classList.contains("beside-swapped") }));
      else sessionStorage.removeItem(KEY(id));
    } catch { /* this visit */ }
  };
  const settle = () => { drawTabs(); requestAnimationFrame(() => dispatchEvent(new Event("resize"))); };

  const close = () => {
    pane?.remove();
    pane = null;
    other = null;
    document.body.classList.remove("beside-open", "beside-swapped");
    delete document.body.dataset.besideId;
    remember();
    settle();
  };
  const open = async (otherId, { swapped = false } = {}) => {
    otherId = Number(otherId);
    if (!otherId || otherId === id) return;
    closePanes(); // the panel and the notes give the second paper their room
    const p = await api(`/papers/${otherId}`).catch(() => null);
    if (!p) return;
    other = otherId;
    pane?.remove();
    pane = document.createElement("section");
    pane.className = "beside";
    pane.setAttribute("aria-label", `Beside: ${p.title}`);
    pane.innerHTML = `<div class="beside-head">
        <div class="panel-tabs" role="tablist" title="Drag the tab back onto the tabs to close it here">
          <a role="tab" aria-selected="true" class="beside-tab" href="/papers/${otherId}/read" data-beside-tab title="${esc(p.title)}">${icon("document", 14)}<span>${esc(p.title)}</span></a></div>
        <span class="panel-head-tools">
          <button type="button" class="icon-button" data-swap title="Swap sides" aria-label="Swap the two papers' sides">${icon("columns", 16)}</button>
          <button type="button" class="icon-button" data-close title="Close the paper beside" aria-label="Close the paper beside">${icon("close", 16)}</button></span></div>
      <iframe class="beside-frame" title="${esc(p.title)}" src="/papers/${otherId}/read?beside=1"></iframe>`;
    document.body.append(pane);
    document.body.classList.add("beside-open");
    document.body.classList.toggle("beside-swapped", swapped);
    document.body.dataset.besideId = String(otherId);
    pane.querySelector("[data-close]").onclick = close;
    // the two sides trade places: both stay as they are, only where they sit changes
    pane.querySelector("[data-swap]").onclick = () => { document.body.classList.toggle("beside-swapped"); remember(); settle(); };
    pane.querySelector("[data-beside-tab]").addEventListener("click", (e) => e.preventDefault());
    remember();
    settle();
  };

  // ----- Pulling a tab out (or back) -----
  const pull = (e) => {
    const tab = e.target.closest(".reader-tabs .open-tabs .tab, .beside [data-beside-tab]");
    if (!tab || e.button !== 0 || e.target.closest("button")) return;
    const fromBeside = tab.matches("[data-beside-tab]");
    const tabId = fromBeside ? other : Number((tab.getAttribute("href").match(/\/papers\/(\d+)/) || [])[1]);
    if (!tabId || (!fromBeside && tabId === id)) return; // the paper you're reading stays where it is
    const strip = document.querySelector(".reader-tabs");
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false, free = false, ghost = null, hint = null, frame = 0, gx = 0, gy = 0, tx = 0, ty = 0, vx = 0;
    const onStrip = (x, y) => { const b = strip.getBoundingClientRect(); return y < b.bottom + 14 && x > b.left - 10 && x < b.right + 10; };
    const where = () => { // where it would open: the right half (or the strip, going back)
      if (fromBeside) return strip.getBoundingClientRect();
      const s = r.scroller.getBoundingClientRect();
      const w = (s.right - s.left) / 2;
      return { left: s.right - w, top: s.top, width: w, height: s.height };
    };
    const float = () => {
      gx += (tx - gx) * 0.28; gy += (ty - gy) * 0.28; vx = vx * 0.8 + (tx - gx) * 0.2;
      ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${Math.max(-8, Math.min(8, vx * 0.35))}deg)`;
      frame = requestAnimationFrame(float);
    };
    const move = (m) => {
      const dx = m.clientX - x0, dy = m.clientY - y0, d = Math.hypot(dx, dy);
      if (!moved && d < 4) return;
      moved = true;
      if (!free) {
        const k = 0.45 / (1 + d / 80); // held back, more the further you pull, then it comes free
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
        const t = where();
        hint = document.createElement("div");
        hint.className = "dock-hint";
        Object.assign(hint.style, { left: `${t.left}px`, top: `${t.top}px`, width: `${t.width}px`, height: `${t.height}px` });
        document.body.append(hint);
        requestAnimationFrame(() => hint?.classList.add("is-on"));
        frame = requestAnimationFrame(float);
      }
      tx = m.clientX - ghost.offsetWidth / 2;
      ty = m.clientY - 18;
      hint.classList.toggle("is-ready", fromBeside ? onStrip(m.clientX, m.clientY) : !onStrip(m.clientX, m.clientY));
    };
    const end = (u) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      if (moved) addEventListener("click", (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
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
      const go = fromBeside ? onStrip(u.clientX, u.clientY) : !onStrip(u.clientX, u.clientY);
      if (go) { if (fromBeside) close(); else open(tabId); }
      ghost.classList.add("is-landing");
      ghost.style.opacity = "0";
      setTimeout(() => ghost.remove(), 360);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
  };
  document.addEventListener("pointerdown", pull);

  // Asked for on the way here (a paper read beside this one before, this visit).
  try {
    const was = JSON.parse(sessionStorage.getItem(KEY(id)) || "null");
    if (was?.id) open(was.id, { swapped: !!was.swapped });
  } catch { /* none */ }
  addEventListener("beside-close", close);

  return {
    open,
    close,
    get other() { return other; },
    cleanup() {
      document.removeEventListener("pointerdown", pull);
      removeEventListener("beside-close", close);
      pane?.remove();
      document.body.classList.remove("beside-open", "beside-swapped");
      delete document.body.dataset.besideId;
      drawTabs();
    },
  };
}
