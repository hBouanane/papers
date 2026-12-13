// What you clicked (a section on the rail, a citation in the chat) lifts as a small chip with its name and waits there
// while the paper glides; once the place is found, the chip flies onto it and melts into its mark. It ties the click
// to where it led, so the eye follows instead of losing its place.
//
//   const chip = liftChip(fromEl, label)   then chip.land(toRect) → Promise (resolves as it lands), or chip.drop()

export function liftChip(from, label) {
  const r = from?.getBoundingClientRect?.();
  if (!r || (!r.width && !r.height) || matchMedia("(prefers-reduced-motion: reduce)").matches) return { land: () => Promise.resolve(), drop() {} };
  const el = document.createElement("div");
  el.className = "cite-fly";
  el.textContent = label.length > 60 ? `${label.slice(0, 58)}…` : label;
  document.body.append(el);
  // it starts where you clicked, as wide as its name
  const w = Math.min(320, Math.max(r.width, el.offsetWidth));
  Object.assign(el.style, { left: `${r.left + r.width / 2 - w / 2}px`, top: `${r.top + r.height / 2 - 15}px`, width: `${w}px` });
  requestAnimationFrame(() => el.classList.add("is-up"));
  let gone = false;
  const drop = () => {
    if (gone) return;
    gone = true;
    el.classList.add("is-gone");
    setTimeout(() => el.remove(), 260);
  };
  const timer = setTimeout(drop, 6000); // the place was never found
  return {
    land(to) {
      clearTimeout(timer);
      if (gone || !to) { drop(); return Promise.resolve(); }
      el.classList.add("is-flying");
      Object.assign(el.style, { left: `${to.left - 4}px`, top: `${to.top - 3}px`, width: `${to.width + 8}px`, height: `${to.height + 6}px` });
      return new Promise((done) => setTimeout(() => { done(); drop(); }, 820));
    },
    drop,
  };
}
