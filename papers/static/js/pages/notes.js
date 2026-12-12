// /papers/:id/notes: a paper's notes as a page of their own (components/notes-doc.js): the paper's title and details at
// the top, an outline of your headings on the left, the page in the middle, your requests to Papers at the right. "Read beside the
// paper" (in the More menu) opens the reader with the notes in their pane.
import { api, app, cite, esc, go, setBar } from "../core.js";
import { icon } from "../icons.js";
import { notesDoc } from "../components/notes-doc.js";

export async function notesPage(id, stale) {
  const p = await api(`/papers/${id}`);
  if (stale()) return;
  // back to where you read it (the reader), with the notes beside the paper
  setBar({ back: { href: `/papers/${id}/read`, label: p.title } });
  app.innerHTML = `<div class="notes-full">
    <nav class="notes-outline" aria-label="Outline"><p class="notes-outline-head">Outline</p><div class="notes-outline-list"></div></nav>
    <div class="notes-main">
      <header class="notes-full-head">
        <p class="notes-full-kicker">${icon("note", 14)} Notes</p>
        <h1 class="notes-full-title">${esc(p.title)}</h1>
        <p class="notes-full-meta">${cite(p)}<a href="/papers/${id}/read" class="notes-full-read">${icon("document", 14)} Read beside the paper</a></p>
      </header>
      <div class="notes-full-doc"></div>
    </div></div>`;
  app.querySelector(".notes-full-read").addEventListener("click", () => { try { localStorage.setItem("papers.notesPage", "open"); } catch { /* opens closed */ } });
  const jump = (page) => {
    if (!page) return;
    try { sessionStorage.setItem(`papers.page.${id}`, String(page)); } catch { /* opens where you stopped */ }
    go(`/papers/${id}/read`);
  };
  // a citation in the notes (a section, a figure): the reader opens and follows it, as it does from the chat
  const followCite = (kind, ref) => {
    try { sessionStorage.setItem(`papers.cite.${id}`, JSON.stringify({ kind, ref })); } catch { /* opens where you stopped */ }
    go(`/papers/${id}/read`);
  };
  const doc = notesDoc(app.querySelector(".notes-full-doc"), id, { mode: "page", onJump: jump, onCite: followCite });
  // The outline: the headings of the page you're on; click one to go to it.
  const list = app.querySelector(".notes-outline-list");
  const drawOutline = () => {
    const heads = [...app.querySelectorAll(".nd-page > h2, .nd-page > h3")];
    list.innerHTML = heads.length ? heads.map((h, i) => `<button type="button" class="notes-outline-item is-${h.tagName.toLowerCase()}" data-h="${i}">${esc(h.textContent.trim() || "Untitled")}</button>`).join("")
      : `<p class="notes-outline-none">Headings you write show here.</p>`;
  };
  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-h]");
    if (b) app.querySelectorAll(".nd-page > h2, .nd-page > h3")[Number(b.dataset.h)]?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  const watch = new MutationObserver(() => { clearTimeout(watch.t); watch.t = setTimeout(drawOutline, 200); });
  await doc.ready;
  if (stale()) return () => doc.destroy();
  drawOutline();
  watch.observe(app.querySelector(".nd-page"), { childList: true, subtree: true, characterData: true });
  app.querySelector(".nd-tabs").addEventListener("click", () => setTimeout(drawOutline, 50));
  // Asked to print (from the notes pane's More menu): the page prints as a clean document.
  try { if (sessionStorage.getItem("papers.printNotes")) { sessionStorage.removeItem("papers.printNotes"); setTimeout(() => print(), 400); } } catch { /* nothing to print */ }
  return () => { watch.disconnect(); doc.destroy(); };
}
