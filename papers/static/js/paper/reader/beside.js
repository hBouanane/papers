// Two papers side by side. "Read beside" on another open tab puts that paper in a second pane at the right of this
// one: a whole reader of its own (Original, Guide, its tools; the app inside a frame, without the sidebar and tabs),
// so you can compare them line by line. Its tab has Swap (it becomes the main paper, this one goes beside) and Close.
// Kept for the visit (sessionStorage), so going back to the paper finds it the same.
//
//   setupBeside(r, { closePanes }) → { open(id), close(), cleanup }
import { api, esc, go } from "../../core.js";
import { icon } from "../../icons.js";

const KEY = (id) => `papers.beside.${id}`;

export function setupBeside(r, { closePanes = () => {} } = {}) {
  const { id } = r;
  let pane = null, other = null;

  const close = () => {
    pane?.remove();
    pane = null;
    other = null;
    document.body.classList.remove("beside-open");
    try { sessionStorage.removeItem(KEY(id)); } catch { /* this visit */ }
    requestAnimationFrame(() => dispatchEvent(new Event("resize")));
  };
  const open = async (otherId) => {
    otherId = Number(otherId);
    if (!otherId || otherId === id) return;
    closePanes(); // the panel and the notes give the second paper their room
    const p = await api(`/papers/${otherId}`).catch(() => null);
    if (!p) return;
    other = otherId;
    pane?.remove();
    pane = document.createElement("section");
    pane.className = "beside";
    pane.setAttribute("aria-label", `Beside: ${p.title}`);
    pane.innerHTML = `<div class="beside-head">
        <div class="panel-tabs" role="tablist"><span role="tab" aria-selected="true" class="beside-tab" title="${esc(p.title)}">${icon("document", 14)}<span>${esc(p.title)}</span></span></div>
        <span class="panel-head-tools">
          <button type="button" class="icon-button" data-swap title="Swap: read this one as the main paper" aria-label="Swap the two papers">${icon("columns", 16)}</button>
          <button type="button" class="icon-button" data-close title="Close the paper beside" aria-label="Close the paper beside">${icon("close", 16)}</button></span></div>
      <iframe class="beside-frame" title="${esc(p.title)}" src="/papers/${otherId}/read?beside=1"></iframe>`;
    document.body.append(pane);
    document.body.classList.add("beside-open");
    try { sessionStorage.setItem(KEY(id), String(otherId)); } catch { /* this visit */ }
    pane.querySelector("[data-close]").onclick = close;
    pane.querySelector("[data-swap]").onclick = () => {
      try { sessionStorage.setItem(KEY(otherId), String(id)); } catch { /* opens alone */ }
      go(`/papers/${otherId}/read`);
    };
    requestAnimationFrame(() => dispatchEvent(new Event("resize")));
  };

  // "Read beside" on a tab (shell.js), or the paper beside was asked for on the way here (Swap).
  const onAsk = (e) => open(e.detail.id);
  addEventListener("read-beside", onAsk);
  addEventListener("beside-close", close);
  try { const was = Number(sessionStorage.getItem(KEY(id))); if (was) open(was); } catch { /* none */ }

  return {
    open,
    close,
    get other() { return other; },
    cleanup() {
      removeEventListener("read-beside", onAsk);
      removeEventListener("beside-close", close);
      pane?.remove();
      document.body.classList.remove("beside-open");
    },
  };
}
