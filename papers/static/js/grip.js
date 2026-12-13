// Dragging a pane's edge (or the gap between two panes): from a pointerdown on the grip, the pointer stays with it
// until you let go, and the page wears a class meanwhile (for the resize cursor, and no transitions while it moves).
// The panel's edges (paper/reader/panel.js), the library box's (components/library-ask.js), the split's (split.js).
//
//   holdGrip(e, grip, { move(pointermove), end(), bodyClass })

export function holdGrip(e, grip, { move, end = () => {}, bodyClass = "" }) {
  e.preventDefault();
  try { grip.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
  if (bodyClass) document.body.classList.add(bodyClass);
  const stop = () => {
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", stop);
    grip.removeEventListener("pointercancel", stop);
    if (bodyClass) document.body.classList.remove(bodyClass);
    end();
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", stop);
  grip.addEventListener("pointercancel", stop);
}
