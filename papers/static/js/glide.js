// A calm scroll to a place: eases out and in, quicker for short hops and never long for far ones, and stops the
// moment you scroll yourself (wheel, touch, a key). A newer glide on the same scroller replaces the one under way.
//
//   glide(scroller, top) → Promise (resolves when it arrives or is stopped)
const running = new WeakMap();
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function glide(scroller, top) {
  running.get(scroller)?.();
  const from = scroller.scrollTop;
  const to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
  const distance = to - from;
  if (Math.abs(distance) < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scroller.scrollTop = to;
    return Promise.resolve();
  }
  const duration = Math.min(1000, 380 + Math.sqrt(Math.abs(distance)) * 10);
  return new Promise((done) => {
    let frame = 0;
    const start = performance.now();
    const stop = () => {
      cancelAnimationFrame(frame);
      running.delete(scroller);
      ["wheel", "touchstart", "keydown", "pointerdown"].forEach((t) => scroller.removeEventListener(t, stop));
      done();
    };
    ["wheel", "touchstart", "keydown", "pointerdown"].forEach((t) => scroller.addEventListener(t, stop, { passive: true }));
    running.set(scroller, stop);
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      scroller.scrollTop = from + distance * ease(t);
      if (t < 1) frame = requestAnimationFrame(step);
      else stop();
    };
    frame = requestAnimationFrame(step);
  });
}
