// A floating ask box that stays out of the way while you read: it rests as a short line at the bottom of the page.
// Bring the pointer near and the line says what it's for ("Ask your library"); point at it, click it, or press the
// key (A, when you aren't typing somewhere: browsers keep Ctrl K for themselves) and it opens, ready to type in. It folds back into a line on its own, smartly: only when it's empty and not being
// typed in, a moment after the pointer leaves it, or as soon as you scroll on (you went back to reading). Escape in an
// empty box folds it too.
//
//   askLine(form, { input, label: "Ask your library", key: "a" })   form: the floating box; key: pressed alone, opens it

const NEAR = 56; // px from the bottom where the line starts to show its label
const WIDE = 170; // px either side of the line's middle where that holds
const OPEN_DELAY = 220; // ms of pointing at it before it opens (passing over it on the way elsewhere does nothing)

export function askLine(form, { input, label, key = "" } = {}) {
  form.classList.add("ask-line", "is-line");
  const tag = document.createElement("span");
  tag.className = "ask-line-label";
  tag.setAttribute("aria-hidden", "true");
  tag.innerHTML = `<span class="ask-line-text">${label}</span>${key ? ` <kbd>${key.toUpperCase()}</kbd>` : ""}`;
  form.prepend(tag);
  let leaveTimer = 0, pinned = false; // pinned: kept open (the answers are showing, say)

  const busy = () => pinned || document.activeElement === input || input.value.trim() || form.matches(":hover");
  const open = (focus = false) => {
    clearTimeout(leaveTimer);
    form.classList.remove("is-line", "is-near");
    if (focus) input.focus();
  };
  const fold = (soon = 900) => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { if (!busy()) form.classList.add("is-line"); }, soon);
  };

  // Pointing at it a moment opens it ready to type. Not while you're typing somewhere else, or using something else
  // at the bottom of the page (a menu, a box, a card there): then it stays a line.
  const typingElsewhere = () => document.activeElement?.matches?.("input, textarea, select, [contenteditable], [contenteditable] *") && document.activeElement !== input;
  // (and not when something sits over it or just above it: a card asking something, a menu)
  const covered = () => {
    const b = form.getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return top && !form.contains(top);
  };
  const busyElsewhere = () => typingElsewhere() || covered()
    || !!document.querySelector("details[open] > .menu-list, .nd-bar:not([hidden]), .nd-menu:not([hidden]), .finish-card:not([hidden]), .reader-away-card");
  let openTimer = 0;
  form.addEventListener("pointerenter", () => {
    if (!form.classList.contains("is-line")) return clearTimeout(leaveTimer);
    if (busyElsewhere()) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { if (form.matches(":hover") && !busyElsewhere()) open(true); }, OPEN_DELAY);
  });
  form.addEventListener("pointerleave", () => { clearTimeout(openTimer); fold(); });
  form.addEventListener("focusin", () => open());
  form.addEventListener("focusout", () => fold(400));
  form.addEventListener("click", () => { if (form.classList.contains("is-line")) { clearTimeout(openTimer); open(true); } });
  input.addEventListener("keydown", (e) => { if (e.key === "Escape" && !input.value.trim()) { input.blur(); form.classList.add("is-line"); } });
  // Near the bottom middle of the screen: the line shows what it's for.
  const near = (e) => {
    if (!form.classList.contains("is-line") || !form.isConnected || form.hidden) return;
    const box = form.getBoundingClientRect();
    const isNear = e.clientY > innerHeight - NEAR && Math.abs(e.clientX - (box.left + box.width / 2)) < WIDE && !busyElsewhere()
      && !e.target.closest?.("input, textarea, select, button, a, [contenteditable]"); // pointing at something else there
    form.classList.toggle("is-near", isNear);
  };
  // Scrolling on means reading again: fold it (unless it's in use).
  const scrolled = () => { if (!busy() && !form.classList.contains("is-line")) fold(150); };
  const shortcut = (e) => {
    if (!key || e.key.toLowerCase() !== key || e.ctrlKey || e.metaKey || e.altKey || form.hidden || !form.isConnected) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return; // typing a word with an "a" in it
    e.preventDefault();
    open(true);
  };
  addEventListener("pointermove", near, { passive: true });
  addEventListener("scroll", scrolled, { passive: true, capture: true });
  addEventListener("keydown", shortcut);
  const stop = () => {
    removeEventListener("pointermove", near);
    removeEventListener("scroll", scrolled, { capture: true });
    removeEventListener("keydown", shortcut);
  };
  return {
    open, fold,
    pin(on) { pinned = on; if (on) open(); else fold(); },
    // the box was drawn again: keep its label and its state
    refresh() { if (!form.contains(tag)) form.prepend(tag); },
    label(text) { tag.querySelector(".ask-line-text").textContent = text; },
    stop,
  };
}
