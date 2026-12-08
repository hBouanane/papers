// The side panel: Ask (conversations with the AI about the paper, chat/conversation.js), Words (the paper's
// vocabulary) and Notes, one tab at a time. Drag its left edge to resize it, or use Wider; the width is remembered.
import { conversationView } from "../../chat/conversation.js";
import { api, renderVocab, toast } from "../../core.js";

const WIDTH_KEY = "papers.panelWidth";
const MIN = 340;
// the paper keeps at least 440px beside the sidebar (shell.css narrows the panel further when the notes page is open too)
const maxWidth = () => Math.max(MIN, innerWidth - (document.getElementById("sidebar")?.offsetWidth || 0) - 460);
// At first, a split screen on a wide screen: the paper (or the guide) and the conversation side by side.
const firstWidth = () => (innerWidth >= 1100 ? Math.round(innerWidth * 0.42) : 420);
const savedWidth = () => { try { return Number(localStorage.getItem(WIDTH_KEY)) || firstWidth(); } catch { return firstWidth(); } };
const saveWidth = (w) => { try { localStorage.setItem(WIDTH_KEY, String(Math.round(w))); } catch { /* not remembered */ } };

export function setupPanel(r, { notes, cite, allowPages = false, onLibraryChanged, onScreen } = {}) {
  const { id, $ } = r;
  const panel = $("#notes");
  const isOpen = () => document.body.classList.contains("notes-open");
  const setOpen = (open, pane) => {
    document.body.classList.toggle("notes-open", open);
    if (!pane) return;
    r.$$(".panel-tabs [data-pane]").forEach((b) => b.setAttribute("aria-selected", b.dataset.pane === pane));
    r.$$(".pane").forEach((el) => (el.hidden = el.dataset.pane !== pane));
  };
  // The notes page: its own pane between the paper and this panel (the button on the tabs row opens and closes it).
  let doc = null;
  const setNotesPage = (open) => {
    document.body.classList.toggle("notesdoc-open", open);
    $("#notes-page").hidden = !open;
    $("#toggle-notes-page").classList.toggle("is-on", open);
    try { localStorage.setItem("papers.notesPage", open ? "open" : ""); } catch { /* this visit */ }
    if (open && !doc) import("../../components/notes-doc.js").then(({ notesDoc }) => { doc = doc || notesDoc($("#notes-page-doc"), id, { docked: true }); });
  };
  $("#toggle-notes-page").onclick = () => setNotesPage($("#notes-page").hidden);
  // The notes page is as wide as you drag its left edge (remembered); shell.css still keeps the paper readable beside it.
  const NOTES_W = "papers.notesPageWidth";
  const setNotesWidth = (w) => document.body.style.setProperty("--notes-page-w", `${Math.round(Math.min(760, Math.max(280, w)))}px`);
  try { const w = Number(localStorage.getItem(NOTES_W)); if (w) setNotesWidth(w); } catch { /* the usual width */ }
  const notesGrip = $("#notes-page-resize");
  notesGrip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    notesGrip.setPointerCapture(e.pointerId);
    document.body.classList.add("notes-resizing");
    const right = $("#notes-page").getBoundingClientRect().right;
    const move = (m) => setNotesWidth(right - m.clientX);
    notesGrip.addEventListener("pointermove", move);
    notesGrip.addEventListener("pointerup", () => {
      notesGrip.removeEventListener("pointermove", move);
      document.body.classList.remove("notes-resizing");
      try { localStorage.setItem(NOTES_W, String(Math.round($("#notes-page").offsetWidth))); } catch { /* this visit */ }
    }, { once: true });
  });
  $("#close-notes-page").onclick = () => setNotesPage(false);
  try { if (localStorage.getItem("papers.notesPage") === "open") setNotesPage(true); } catch { /* closed */ }
  addEventListener("route", function closeNotesPage() { document.body.classList.remove("notesdoc-open"); removeEventListener("route", closeNotesPage); });

  // ----- Width: drag the left edge -----
  const setWidth = (w, remember = true) => {
    const width = Math.min(maxWidth(), Math.max(MIN, w));
    document.body.style.setProperty("--panel-w", `${width}px`);
    if (remember) saveWidth(width);
  };
  setWidth(savedWidth(), false);
  const handle = $("#panel-resize");
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("panel-resizing");
    const move = (m) => setWidth(innerWidth - m.clientX, false);
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("panel-resizing");
      saveWidth(panel.offsetWidth);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
  });
  const onResize = () => setWidth(panel.offsetWidth, false);
  addEventListener("resize", onResize);

  // ----- Ask: conversations -----
  let figures = null;
  const chat = conversationView($("#chat"), {
    paperId: id,
    toast,
    onLibraryChanged,
    onScreen,
    // the paper's figures (cut out of the PDF the first time) for visuals; citations go where they point
    visuals: { figures: () => (figures ??= api(`/papers/${id}/figures`).catch(() => [])), onCite: cite, allowPages },
    onSaveNote: async (body, quote) => {
      await notes.add({ kind: "note", body: body.slice(0, 6000), quote: quote.slice(0, 2000), position: r.positionNow?.() || 0 });
      toast("Saved to your notes.");
    },
  });

  // ----- Opening, closing and the tabs -----
  $(".panel-tabs").onclick = (e) => {
    const b = e.target.closest("[data-pane]");
    if (b) setOpen(true, b.dataset.pane);
  };
  const toggle = () => setOpen(!isOpen());
  $("#toggle-notes").onclick = toggle;
  $("#close-notes").onclick = () => setOpen(false);

  // ----- Words -----
  const renderWords = () => renderVocab($("#reader-vocab"), r.paper, { compact: true });

  return {
    setOpen,
    toggle,
    // A conversation picked in the sidebar: open it in the Ask panel.
    async openConversation(cid) { setOpen(true, "ask"); await chat.open(cid); },
    // Explain, Simplify or Translate a selected passage: a new conversation (label: where it's from).
    explain(passage, _question = "", mode = "explain", label = "") {
      setOpen(true, "ask");
      chat.start(mode, passage, label);
    },
    // Attach a selected passage to the next message.
    attach(passage, label = "") {
      setOpen(true, "ask");
      chat.attach(passage, label);
    },
    renderWords,
    chat,
    // A newly made vocabulary, or a word marked as known (or shown again), changes the marks in the page.
    onWordsChanged(refresh) {
      const vocab = $("#reader-vocab");
      vocab.addEventListener("click", () => setTimeout(refresh, 0));
      vocab.addEventListener("known-changed", refresh);
    },
    cleanup() {
      document.body.classList.remove("notes-open");
      document.body.style.removeProperty("--panel-w");
      document.body.style.removeProperty("--notes-page-w");
      removeEventListener("resize", onResize);
    },
  };
}
