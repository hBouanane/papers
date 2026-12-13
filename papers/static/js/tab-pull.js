// Pulling a tab, as in a browser (the reader's tabs, split.js; the panel's tabs, paper/reader/tab-drag.js). Press a
// tab and pull: it holds back at first, as if drawn out of water (it moves less than your pointer, and more
// reluctantly the further you pull), then it comes free and floats with you, tilting with your motion, while a soft
// outline shows where it will land. Let go there and it goes; anywhere else it sinks back into place.
//
//   pullTab(e, tab, { pull, target(x, y) → { rect, ready } | null, drop(x, y), home() → rect | null })
//   target: the outline (rect) and whether letting go there moves it (ready). home: where the floating tab lands after.

export function pullTab(e, tab, { pull = 56, target, drop, home = () => null }) {
  const x0 = e.clientX, y0 = e.clientY;
  let moved = false, free = false, ghost = null, hint = null, frame = 0;
  let gx = 0, gy = 0, tx = 0, ty = 0, vx = 0; // the floating tab: where it is, where the pointer is, its speed
  try { tab.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ } // (it keeps it even over frames)

  const float = () => {
    gx += (tx - gx) * 0.28;
    gy += (ty - gy) * 0.28;
    vx = vx * 0.8 + (tx - gx) * 0.2;
    ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${Math.max(-8, Math.min(8, vx * 0.35))}deg)`;
    frame = requestAnimationFrame(float);
  };
  const show = (x, y) => {
    const t = target(x, y);
    if (!t?.rect) { hint.classList.remove("is-on", "is-ready"); return; }
    const { left, top, width, height } = t.rect;
    Object.assign(hint.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    if (!hint.classList.contains("is-on")) requestAnimationFrame(() => hint?.classList.add("is-on")); // (it fades in)
    hint.classList.toggle("is-ready", !!t.ready);
  };
  const comeFree = (x, y) => {
    free = true;
    document.body.classList.add("split-dragging"); // frames let the pointer through to the page
    const r = tab.getBoundingClientRect();
    // the floating tab looks like the tab: its icon and its name, cut short with "…" (a long title never spills out)
    ghost = Object.assign(document.createElement("div"), { className: "tab-ghost" });
    const icon = tab.querySelector("svg");
    if (icon) ghost.append(icon.cloneNode(true));
    ghost.append(Object.assign(document.createElement("span"), { textContent: (tab.querySelector(":scope > span") || tab).textContent.trim() }));
    ghost.style.width = `${Math.min(240, r.width)}px`;
    document.body.append(ghost);
    gx = r.left; gy = r.top;
    ghost.style.transform = `translate(${gx}px, ${gy}px)`;
    tab.classList.remove("is-pulling");
    tab.style.transform = "";
    tab.classList.add("is-lifted");
    hint = Object.assign(document.createElement("div"), { className: "dock-hint" });
    document.body.append(hint);
    frame = requestAnimationFrame(float);
    tx = x - ghost.offsetWidth / 2; ty = y - 18;
  };
  const move = (m) => {
    const dx = m.clientX - x0, dy = m.clientY - y0, d = Math.hypot(dx, dy);
    if (!moved && d < 4) return;
    moved = true;
    if (!free) { // held back by the water: it follows less and less the further you pull
      const k = 0.45 / (1 + d / 80);
      tab.classList.add("is-pulling");
      tab.style.transform = `translate(${dx * k}px, ${dy * k}px) scale(${1 + Math.min(d, pull) / 700})`;
      if (d <= pull) return;
      comeFree(m.clientX, m.clientY);
    }
    tx = m.clientX - ghost.offsetWidth / 2;
    ty = m.clientY - 18;
    show(m.clientX, m.clientY);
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
    if (!free) { // back into place, with a little give
      tab.classList.remove("is-pulling");
      tab.classList.add("is-settling");
      tab.style.transform = "";
      setTimeout(() => tab.classList.remove("is-settling"), 450);
      return;
    }
    cancelAnimationFrame(frame);
    hint.remove();
    hint = null;
    tab.classList.remove("is-lifted");
    if (u.type === "pointerup" && target(u.clientX, u.clientY)?.ready) drop(u.clientX, u.clientY);
    // the floating tab lands where its tab now is (its new place, or back where it came from), or fades where it is
    requestAnimationFrame(() => {
      const r = home();
      ghost.classList.add("is-landing");
      if (r) ghost.style.transform = `translate(${r.left}px, ${r.top}px)`;
      ghost.style.opacity = "0";
      setTimeout(() => ghost.remove(), 360);
    });
  };
  tab.addEventListener("pointermove", move);
  tab.addEventListener("pointerup", end);
  tab.addEventListener("pointercancel", end);
}
