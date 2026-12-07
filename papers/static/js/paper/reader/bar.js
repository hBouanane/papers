// The reader bar: the paper starts just below it, and it keeps to one row.
import { icon } from "../../icons.js";
import { setPageTone } from "../../readprefs.js";

// Skimming, Words, the page tone and reading preferences live in the ⋯ menu. When the bar still doesn't fit, the
// zoom, then "Go to…", move in too, and come back when there's room again.
const OVERFLOW = ["#zoom", ".jump-wrap"];

export function setupBar(r) {
  const { $ } = r;
  const bar = $("#bar");
  const inner = $(".reader-bar-inner");
  const placeScroller = () => document.body.style.setProperty("--reader-top", `${bar.offsetHeight}px`);
  const barObserver = new ResizeObserver(placeScroller);
  barObserver.observe(bar);
  placeScroller();

  const homes = new Map(); // where each tool sits in the bar, marked by a comment
  const fit = () => {
    const more = $("#bar-more"), list = $("#bar-more-list");
    if (!inner || !more) return;
    OVERFLOW.forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      if (!homes.has(sel)) { const mark = document.createComment(sel); el.before(mark); homes.set(sel, mark); }
      homes.get(sel).after(el);
    });
    for (const sel of OVERFLOW) {
      if (inner.scrollWidth <= inner.clientWidth) break;
      const el = $(sel);
      if (!el || el.hidden) continue;
      list.append(el);
    }
  };
  const fitObserver = new ResizeObserver(() => fit());
  fitObserver.observe(inner);

  // The tools row: pinned (always shown), or shown when you point at the top of the reader (remembered).
  const pin = $("#tools-pin");
  const setPinned = (on) => {
    bar.classList.toggle("is-auto", !on);
    pin.setAttribute("aria-pressed", String(on));
    pin.title = on ? "Tools: shown only when you point here" : "Tools: keep them shown";
    pin.setAttribute("aria-label", pin.title);
    pin.innerHTML = icon(on ? "pin" : "pinoff", 16);
    placeScroller();
  };
  try { setPinned(localStorage.getItem("papers.readerTools") !== "auto"); } catch { setPinned(true); }
  pin.onclick = () => {
    const on = bar.classList.contains("is-auto");
    setPinned(on);
    try { localStorage.setItem("papers.readerTools", on ? "pinned" : "auto"); } catch { /* this visit */ }
  };

  $("#page-tone").onclick = (e) => { const b = e.target.closest("[data-pages]"); if (b) setPageTone(b.dataset.pages); };

  return {
    fit,
    cleanup() {
      barObserver.disconnect();
      fitObserver.disconnect();
      document.body.style.removeProperty("--reader-top");
    },
  };
}
