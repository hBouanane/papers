// Pulling a tab out of the panel, as in a browser (the pull itself: tab-pull.js). Let go away from the tabs and it
// opens in a pane of its own beside the panel (or, pulled from that pane, goes back into the panel); let go on the tabs
// and it sinks back into place. One tab can be out at a time, so two panes at most: taking out another puts the first back.
//
//   tabDrag({ panel, side, out: () => name | null, takeOut(name), putBack(name), isOpen })
import { pullTab } from "../../tab-pull.js";

export function tabDrag({ panel, side, out, takeOut, putBack, isOpen }) {
  const start = (e) => {
    const tab = e.target.closest(".panel-tabs [role=tab][data-pane]");
    if (!tab || e.button !== 0 || tab.hidden) return;
    const fromSide = side.contains(tab), name = tab.dataset.pane;
    const head = tab.closest(".panel-head");

    // Where it would go: beside the panel (from the panel), or back into the panel (from the pane beside it).
    const where = () => {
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
    let rect = null; // (worked out once, when the tab comes free: the panes don't move while it's pulled)
    const outsideTabs = (x, y) => { const h = head.getBoundingClientRect(); return y > h.bottom + 18 || y < h.top - 18 || x < h.left - 18 || x > h.right + 18; };
    pullTab(e, tab, {
      pull: 64,
      target: (x, y) => ({ rect: (rect ||= where()), ready: outsideTabs(x, y) }),
      drop: () => (fromSide ? putBack(name) : takeOut(name)),
      home: () => [...document.querySelectorAll(`.panel-tabs [role=tab][data-pane="${name}"]`)].find((b) => !b.hidden && b.offsetParent)?.getBoundingClientRect() || null,
    });
  };
  panel.addEventListener("pointerdown", start);
  side.addEventListener("pointerdown", start);
}
