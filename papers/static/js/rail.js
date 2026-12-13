// A rail beside a scrolling area, in place of its scrollbar: a mark for each part (a guide's sections; in a
// conversation, its questions and the sections of the answers), the part on screen, and the part's name while you
// move. Hover it and every part's name floats out beside its own mark, where it really is in the text, so you see how
// the parts are spread; the one you're in stands out. Click a name or a mark, or anywhere on the rail (and drag).
//   createRail(railEl, scroller, { items: () => [{ el, label, kind?: "question" | "section" }], onPick?(index, clickedEl) })
//   (an item can give `at`, a share of the whole scroll from 0 to 1, in place of `el`: a place known only roughly)
import { esc } from "./core.js";

const GAP = 24; // the least room between two names, in px

export function createRail(rail, scroller, { items, onPick = null }) {
  rail.classList.add("rail");
  rail.innerHTML = `<span class="rail-track"></span><span class="rail-thumb"></span><div class="rail-marks"></div>
    <span class="rail-label" aria-live="polite"></span>
    <div class="rail-float" aria-hidden="true"><svg class="rail-leaders"></svg><div class="rail-tags"></div></div>`;
  const marks = rail.querySelector(".rail-marks"), thumb = rail.querySelector(".rail-thumb");
  const label = rail.querySelector(".rail-label"), tags = rail.querySelector(".rail-tags"), leaders = rail.querySelector(".rail-leaders");
  let parts = [];
  // Where each part is, in the scroll (measured once, again when the text grows or shrinks): scrolling only reads these.
  let tops = [], measuredAt = -1;
  const measured = () => {
    if (scroller.scrollHeight !== measuredAt) { tops = parts.map((p) => topOf(p.el || p)); measuredAt = scroller.scrollHeight; }
    return tops;
  };

  const topOf = (el) => (el?.nodeType ? el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    : (el?.at ?? 0) * Math.max(1, scroller.scrollHeight));
  const current = (kind) => {
    let at = -1;
    const line = scroller.scrollTop + scroller.clientHeight / 3;
    const y = measured();
    parts.forEach((p, i) => { if ((!kind || (p.kind || "section") === kind) && y[i] < line) at = i; });
    return at;
  };
  const go = (i) => {
    const p = parts[Math.max(0, Math.min(parts.length - 1, i))];
    if (p) scroller.scrollTo({ top: topOf(p.el || p) - 20, behavior: "smooth" });
  };

  let hideLabel = 0;
  const paint = (moving = false) => {
    // (on screen: it has a box; a scroller fixed to the window has no offsetParent, so that can't be the test)
    const show = parts.length > 0 && scroller.getClientRects().length > 0 && scroller.scrollHeight > scroller.clientHeight + 4;
    rail.hidden = !show;
    if (!show) return;
    // (everything read first, then written: no layout forced on each scroll)
    const total = Math.max(1, scroller.scrollHeight);
    const at = Math.max(0, current());
    const asked = current("question"); // in a conversation, the question you're under stands out too
    thumb.style.top = `${(scroller.scrollTop / total) * 100}%`;
    thumb.style.height = `${Math.max(2, (scroller.clientHeight / total) * 100)}%`;
    const mark = (el, i) => {
      el.classList.toggle("is-here", i === at || i === asked);
      el.classList.toggle("is-read", i < at);
    };
    marks.querySelectorAll("[data-rail]").forEach((m) => mark(m, Number(m.dataset.rail)));
    tags.querySelectorAll("[data-rail]").forEach((m) => mark(m, Number(m.dataset.rail)));
    label.textContent = parts[at].label;
    label.style.top = thumb.style.top;
    if (moving) {
      rail.classList.add("is-moving");
      clearTimeout(hideLabel);
      hideLabel = setTimeout(() => rail.classList.remove("is-moving"), 1200);
    }
  };

  // Each name sits at its mark; names too close are pushed apart (down, then back up from the bottom), and a thin
  // line leads from each name to its mark. More names than fit at a readable size: they stand in a list a name apart,
  // and the list slides as you move along the marks, so the name of the mark you point at is beside the pointer (the
  // first ones at the top, the last at the bottom); the others fade at the list's edges.
  let pointerY = null; // where the pointer is along the marks (null: not on them)
  const placeTags = () => {
    const H = rail.clientHeight;
    if (!H || !parts.length) return;
    const total = Math.max(1, scroller.scrollHeight);
    const at = measured().map((t) => (t / total) * H);
    let y, gap = Math.max(15, Math.min(GAP, H / parts.length));
    const list = parts.length * 20 > H; // they'd be squeezed under 20px apart
    rail.classList.toggle("is-list", list);
    if (list) {
      gap = 22;
      // Where the pointer is along the marks, as a place in the list that moves continuously (between two marks it
      // is part of the way from one name to the next), so the names glide with the pointer instead of stepping.
      // The pointer is kept a name's height inside the rail: at the very top the first name is fully in view, at
      // the very bottom the last one.
      const pad = gap * 1.25, n = parts.length;
      let f, p;
      if (pointerY === null) { f = Math.max(0, current()); p = at[f]; } else {
        p = Math.min(H - pad, Math.max(pad, pointerY));
        const span = H - 2 * pad;
        f = ((p - pad) / Math.max(1, span)) * (n - 1); // (the pointer's share of the rail, as a share of the list)
      }
      const top = Math.min(pad, Math.max(H - pad - (n - 1) * gap, p - f * gap));
      y = parts.map((_, i) => top + i * gap);
      const near = Math.round(f);
      tags.querySelectorAll("[data-rail]").forEach((t, i) => t.classList.toggle("is-near", i === near));
    } else {
      y = [...at];
      for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] + gap);
      if (y.at(-1) > H) { y[y.length - 1] = H; for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] - gap); }
    }
    rail.style.setProperty("--tag-size", gap < 20 ? "12px" : "13.5px");
    tags.querySelectorAll("[data-rail]").forEach((t, i) => {
      // (in a long list the names move by `translate`, which needs no new layout, so sliding stays smooth)
      if (list) { t.style.top = "0px"; t.style.translate = `0 ${y[i]}px`; } else { t.style.top = `${y[i]}px`; t.style.translate = ""; }
      t.classList.toggle("is-out", y[i] < -gap || y[i] > H + gap); // well past the edges: not drawn
    });
    leaders.setAttribute("viewBox", `0 0 24 ${H}`);
    leaders.setAttribute("height", H);
    leaders.innerHTML = at.map((m, i) => `<path d="M0 ${y[i].toFixed(1)} C 12 ${y[i].toFixed(1)}, 10 ${m.toFixed(1)}, 22 ${m.toFixed(1)}" style="--i:${i}"/>`).join("");
  };

  const refresh = () => {
    parts = items().filter((p) => p.el?.isConnected || (!p.el && typeof p.at === "number"));
    measuredAt = -1;
    const total = Math.max(1, scroller.scrollHeight), y = measured();
    marks.innerHTML = parts.map((p, i) => `<button type="button" class="rail-mark is-${p.kind || "section"}" data-rail="${i}"
      style="top:${(y[i] / total) * 100}%" aria-label="${esc(p.label)}"></button>`).join("");
    tags.innerHTML = parts.map((p, i) => `<button type="button" class="rail-tag is-${p.kind || "section"}" data-rail="${i}" style="--i:${Math.min(i, 30)}"
      tabindex="-1">${esc(p.label)}</button>`).join("");
    placeTags();
    paint();
  };

  // The names come out after a short hover (passing the mouse by doesn't flash them) and stay while you're over them.
  let openTimer = 0, closeTimer = 0;
  // The fade behind the names is the page's own colour (white, grey or dark, whatever is under the rail).
  const backdrop = () => {
    for (let el = scroller; el; el = el.parentElement) {
      const c = getComputedStyle(el).backgroundColor;
      if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  // Open, the names close as soon as the pointer is on neither the rail nor a name, the page scrolls under the pointer
  // somewhere else, or Escape is pressed: whatever happens, they never stay in the way.
  const over = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return !!el && (el.closest(".rail-tag") || (rail.contains(el) && !el.closest(".rail-float")));
  };
  const close = () => {
    rail.classList.remove("is-open");
    pointerY = null;
    removeEventListener("pointermove", watch, true);
    removeEventListener("keydown", onEsc, true);
    removeEventListener("wheel", watch, true);
  };
  const watch = (e) => { if (!over(e)) { clearTimeout(closeTimer); closeTimer = setTimeout(close, 120); } else clearTimeout(closeTimer); };
  const onEsc = (e) => { if (e.key === "Escape") close(); };
  const openTags = () => {
    rail.style.setProperty("--rail-bg", backdrop());
    placeTags();
    paint();
    rail.classList.add("is-open");
    addEventListener("pointermove", watch, true);
    addEventListener("wheel", watch, true);
    addEventListener("keydown", onEsc, true);
  };
  rail.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "touch") return;
    clearTimeout(closeTimer);
    openTimer = setTimeout(openTags, 150);
  });
  rail.addEventListener("pointerleave", () => {
    clearTimeout(openTimer);
    closeTimer = setTimeout(close, 160);
  });
  // Moving along the marks (not over the names): in a long list, the names slide with you.
  let sliding = 0;
  rail.addEventListener("pointermove", (e) => {
    if (!rail.classList.contains("is-open") || !rail.classList.contains("is-list") || e.target.closest(".rail-tag")) return;
    const b = rail.getBoundingClientRect();
    if (e.clientX < b.right - 28) return;
    pointerY = e.clientY - b.top;
    sliding ||= requestAnimationFrame(() => { sliding = 0; placeTags(); });
  });
  rail.addEventListener("pointerover", (e) => { // pointing at a name lights its mark
    const i = e.target.closest?.("[data-rail]")?.dataset.rail;
    marks.querySelectorAll(".rail-mark").forEach((m) => m.classList.toggle("is-pointed", m.dataset.rail === i));
  });
  rail.addEventListener("pointerdown", (e) => {
    const pick = e.target.closest("[data-rail]");
    if (pick) {
      e.preventDefault();
      const i = Number(pick.dataset.rail);
      if (onPick) { onPick(i, pick); close(); return; } // the page decides how to get there (and measures the click first)
      close();
      return go(i);
    }
    if (e.target.closest(".rail-float")) return;
    const to = (ev) => {
      const b = rail.getBoundingClientRect();
      scroller.scrollTop = ((ev.clientY - b.top) / b.height) * scroller.scrollHeight - scroller.clientHeight / 2;
    };
    e.preventDefault();
    rail.setPointerCapture(e.pointerId);
    to(e);
    rail.onpointermove = to;
    rail.onpointerup = () => { rail.onpointermove = null; };
  });

  let painting = 0; // (one paint a frame, however many scroll events come)
  const onScroll = () => { painting ||= requestAnimationFrame(() => { painting = 0; paint(true); }); };
  scroller.addEventListener("scroll", onScroll, { passive: true });
  const sizes = new ResizeObserver(() => refresh());
  sizes.observe(scroller);
  if (scroller.firstElementChild) sizes.observe(scroller.firstElementChild);

  return {
    refresh,
    paint,
    go,
    step: (d) => go(current() + d),
    observe: (el) => sizes.observe(el),
    destroy() { sizes.disconnect(); cancelAnimationFrame(painting); scroller.removeEventListener("scroll", onScroll); },
  };
}
