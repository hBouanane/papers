// Pulling a tab out of the panel, as in a browser. Press a tab and pull: it holds back at first, as if drawn out of
// water (it moves less than your pointer, and more reluctantly the further you pull), then it comes free and floats
// with you, tilting with your motion, while a soft outline shows where it will open. Let go away from the tabs and it
// opens in a pane of its own beside the panel (or, pulled from that pane, goes back into the panel); let go on the tabs
// and it sinks back into place. One tab can be out at a time, so two panes at most: taking out another puts the first back.
//
//   tabDrag({ panel, side, out: () => name | null, takeOut(name), putBack(name), isOpen })

const PULL = 64; // px of pull before the tab comes free

export function tabDrag({ panel, side, out, takeOut, putBack, isOpen }) {
  const start = (e) => {
    const tab = e.target.closest(".panel-tabs [role=tab][data-pane]");
    if (!tab || e.button !== 0 || tab.hidden) return;
    const fromSide = side.contains(tab), name = tab.dataset.pane;
    const head = tab.closest(".panel-head");
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false, free = false, ghost = null, hint = null, frame = 0;
    let gx = 0, gy = 0, tx = 0, ty = 0, vx = 0; // the floating tab: where it is, where the pointer is, its speed
    try { tab.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }

    // Where it would go: beside the panel (from the panel), or back into the panel (from the pane beside it).
    const target = () => {
      const p = panel.getBoundingClientRect();
      if (fromSide) {
        if (isOpen()) return p;
        const w = parseFloat(getComputedStyle(document.body).getPropertyValue("--panel-w")) || 420;
        return { left: innerWidth - 8 - w, top: p.top || 8, width: w, height: innerHeight - 16 };
      }
      if (out()) return side.getBoundingClientRect(); // the one out now goes back; this one takes its place
      const w = Math.min(400, Math.max(280, (p.left - 260) * 0.5));
      const right = isOpen() ? p.left - 8 : innerWidth - 8;
      return { left: right - w, top: p.top + 40, width: w, height: p.height - 40 };
    };
    const outsideTabs = (x, y) => { const h = head.getBoundingClientRect(); return y > h.bottom + 18 || y < h.top - 18 || x < h.left - 18 || x > h.right + 18; };

    const float = () => {
      gx += (tx - gx) * 0.28;
      gy += (ty - gy) * 0.28;
      vx = vx * 0.8 + (tx - gx) * 0.2;
      const tilt = Math.max(-8, Math.min(8, vx * 0.35));
      ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${tilt}deg)`;
      frame = requestAnimationFrame(float);
    };
    const comeFree = (x, y) => {
      free = true;
      const r = tab.getBoundingClientRect();
      ghost = document.createElement("div");
      ghost.className = "tab-ghost";
      ghost.textContent = tab.textContent;
      ghost.style.width = `${r.width}px`;
      document.body.append(ghost);
      gx = r.left; gy = r.top; tx = x - r.width / 2; ty = y - 18;
      ghost.style.transform = `translate(${gx}px, ${gy}px)`;
      tab.classList.remove("is-pulling");
      tab.style.transform = "";
      tab.classList.add("is-lifted");
      const t = target();
      hint = document.createElement("div");
      hint.className = "dock-hint";
      Object.assign(hint.style, { left: `${t.left}px`, top: `${t.top}px`, width: `${t.width}px`, height: `${t.height}px` });
      document.body.append(hint);
      requestAnimationFrame(() => hint?.classList.add("is-on"));
      frame = requestAnimationFrame(float);
    };

    const move = (m) => {
      const dx = m.clientX - x0, dy = m.clientY - y0, d = Math.hypot(dx, dy);
      if (!moved && d < 4) return;
      moved = true;
      if (!free) {
        // held back by the water: it follows less and less the further you pull
        const k = 0.45 / (1 + d / 80);
        tab.classList.add("is-pulling");
        tab.style.transform = `translate(${dx * k}px, ${dy * k}px) scale(${1 + Math.min(d, PULL) / 700})`;
        if (d > PULL) comeFree(m.clientX, m.clientY);
        return;
      }
      tx = m.clientX - ghost.offsetWidth / 2;
      ty = m.clientY - 18;
      hint.classList.toggle("is-ready", outsideTabs(m.clientX, m.clientY));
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
      if (!free) { // back into place, with a little give
        tab.classList.remove("is-pulling");
        tab.classList.add("is-settling");
        tab.style.transform = "";
        setTimeout(() => tab.classList.remove("is-settling"), 450);
        return;
      }
      cancelAnimationFrame(frame);
      const go = u.type === "pointerup" && outsideTabs(u.clientX, u.clientY);
      hint?.remove();
      if (go) { if (fromSide) putBack(name); else takeOut(name); }
      tab.classList.remove("is-lifted");
      // the floating tab lands where the tab now is (its new place, or back where it came from)
      requestAnimationFrame(() => {
        const home = [...document.querySelectorAll(`.panel-tabs [role=tab][data-pane="${name}"]`)].find((b) => !b.hidden && b.offsetParent);
        const r = home?.getBoundingClientRect();
        ghost.classList.add("is-landing");
        ghost.style.transform = r ? `translate(${r.left}px, ${r.top}px)` : `translate(${gx}px, ${gy + 12}px)`;
        ghost.style.opacity = "0";
        setTimeout(() => ghost.remove(), 360);
      });
    };
    tab.addEventListener("pointermove", move);
    tab.addEventListener("pointerup", end);
    tab.addEventListener("pointercancel", end);
  };
  panel.addEventListener("pointerdown", start);
  side.addEventListener("pointerdown", start);
}
