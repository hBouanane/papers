// The reader bar: the paper starts just below it, and it keeps to one row.
import { setPageTone } from "../../readprefs.js";
import { icon } from "../../icons.js";

// Skimming, Words, the page tone and reading preferences live in the ⋯ menu. When the row is too narrow for the rest,
// tools move into the menu one by one, the least needed first, and come back as soon as there's room again: your
// reading time, how much you've read, the zoom, "Go to…", the page number, then the highlighter. The view switch, the
// pin and ⋯ always stay.
const OVERFLOW = ["#today-ring", "#pct", "#zoom", ".jump-wrap", "#page-nav", "#hl-tool"];
const PEEK_DELAY = 260; // ms of pointing at the line before the tools show (passing over it does nothing)
const HIDE_DELAY = 380; // ms after the pointer leaves before they hide again

export function setupBar(r) {
  const { $ } = r;
  const bar = $("#bar");
  const inner = $(".reader-bar-inner");
  const placeScroller = () => document.body.style.setProperty("--reader-top", `${bar.offsetHeight}px`);
  const barObserver = new ResizeObserver(placeScroller);
  barObserver.observe(bar);
  placeScroller();

  const homes = new Map(); // where each tool sits in the bar, marked by a comment
  let fitting = false;
  const fit = () => {
    const more = $("#bar-more"), list = $("#bar-more-list");
    if (!inner || !more || fitting) return;
    fitting = true;
    // a group at the top of the menu for the tools that moved in
    let moved = list.querySelector(".bar-more-moved");
    if (!moved) { moved = document.createElement("div"); moved.className = "bar-more-moved"; list.prepend(moved); }
    OVERFLOW.forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      if (!homes.has(sel)) { const mark = document.createComment(sel); el.before(mark); homes.set(sel, mark); }
      homes.get(sel).after(el);
      el.querySelector("details.bar-time")?.removeAttribute("open");
    });
    for (const sel of OVERFLOW) {
      if (inner.scrollWidth <= inner.clientWidth + 1) break;
      const el = $(sel);
      if (!el || el.hidden || !el.childElementCount && !el.textContent.trim()) continue;
      moved.prepend(el); // the last to move in comes first, under the others' order
      el.querySelector("details.bar-time")?.setAttribute("open", ""); // in the menu, reading time shows as rows
    }
    moved.hidden = !moved.childElementCount;
    fitting = false;
  };
  const fitObserver = new ResizeObserver(() => fit());
  fitObserver.observe(inner);

  // The tools row: pinned (always shown), or unpinned: hidden behind a short line under the tabs, shown when you point
  // at the line for a moment, in exactly the place and size it has when pinned. The pin at the end of the row pins and
  // unpins it (remembered). Unpinning while you point at it hides it at once, and it stays hidden until you leave and
  // come back. While a menu is open, the highlighter is on, or you're typing in it, it stays.
  const handle = $("#tools-handle"), pin = $("#tools-pin");
  let pinned = true, held = false, peekTimer = 0, hideTimer = 0;
  const busy = () => inner.matches(":focus-within") || inner.querySelector("details[open]") || inner.querySelector('.hl-tool-btn[aria-pressed="true"]');
  const setPeek = (on) => bar.classList.toggle("is-peek", on);
  const setPinned = (on, remember = true) => {
    pinned = on;
    bar.classList.toggle("is-auto", !on);
    pin.setAttribute("aria-pressed", String(on));
    pin.innerHTML = icon("pin", 16);
    pin.title = on ? "Unpin the tools: they hide until you point at the line under the tabs" : "Pin the tools: keep them shown";
    pin.setAttribute("aria-label", on ? "Unpin the tools" : "Pin the tools");
    placeScroller();
    if (remember) try { localStorage.setItem("papers.readerTools", on ? "pinned" : "auto"); } catch { /* this visit */ }
  };
  try { setPinned(localStorage.getItem("papers.readerTools") !== "auto", false); } catch { setPinned(true, false); }
  handle.addEventListener("pointerenter", () => {
    if (pinned || held) return;
    clearTimeout(hideTimer);
    peekTimer = setTimeout(() => setPeek(true), PEEK_DELAY);
  });
  handle.addEventListener("pointerleave", () => clearTimeout(peekTimer));
  inner.addEventListener("pointerenter", () => clearTimeout(hideTimer));
  bar.addEventListener("pointerleave", () => {
    clearTimeout(peekTimer);
    held = false; // you left: pointing at the line again shows them again
    if (!pinned) hideTimer = setTimeout(() => { if (!busy()) setPeek(false); }, HIDE_DELAY);
  });
  // a menu closed or the focus left the row while the pointer is elsewhere: hide
  inner.addEventListener("focusout", () => setTimeout(() => { if (!pinned && !bar.matches(":hover") && !busy()) setPeek(false); }, 200));
  inner.addEventListener("toggle", () => setTimeout(() => { if (!pinned && !bar.matches(":hover") && !busy()) setPeek(false); }, 200), true);
  handle.onclick = () => setPeek(true); // a click (or a tap) shows them right away
  pin.onclick = () => {
    if (pinned) { setPinned(false); held = true; setPeek(false); pin.blur(); }
    else { setPinned(true); setPeek(false); }
    fit();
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
