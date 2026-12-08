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
    if (!open) document.body.classList.remove("chat-full");
    if (!pane) return;
    r.$$(".panel-tabs [data-pane]").forEach((b) => b.setAttribute("aria-selected", b.dataset.pane === pane));
    r.$$(".pane").forEach((el) => (el.hidden = el.dataset.pane !== pane));
  };
  // The notes page: its own pane between the paper and this panel (the button on the tabs row opens and closes it).
  let doc = null;
  // A quote or a figure in the notes leads to its page in the paper.
  const jumpTo = (n) => {
    if (!n) return;
    setNotesFull(false); // the paper comes back to show it
    if (r.pdf) r.pdf.goToPage(n);
    else toast(`On page ${n} of the original PDF (switch to Original to see it).`);
  };
  const notesDocument = () => (doc ??= import("../../components/notes-doc.js")
    .then(({ notesDoc }) => notesDoc($("#notes-page-doc"), id, { mode: "pane", onJump: jumpTo, onClose: () => setNotesPage(false), onFull: (on) => setNotesFull(on) })));
  // Full view of the notes: they widen in place over the paper and the panel (notes-doc's button; again to come back).
  const setNotesFull = (on) => {
    document.body.classList.toggle("notes-full", on);
    if (on) document.body.classList.remove("chat-full");
    doc?.then((d) => d.setFull(on));
  };
  const setNotesPage = (open) => {
    document.body.classList.toggle("notesdoc-open", open);
    if (!open) setNotesFull(false);
    $("#notes-page").hidden = !open;
    $("#toggle-notes-page").classList.toggle("is-on", open);
    try { localStorage.setItem("papers.notesPage", open ? "open" : ""); } catch { /* this visit */ }
    if (open) notesDocument();
  };
  // Things sent to the notes: a passage of the paper ("To notes" on a selection), an answer from the chat.
  const toNotes = async (e) => {
    setNotesPage(true);
    const d = await notesDocument();
    if (e.type === "notes-add-quote") await d.addQuote(e.detail.text, e.detail.page);
    else await d.addMarkdown(e.detail.md, e.detail.label);
    toast("Added to your notes.");
  };
  addEventListener("notes-add-quote", toNotes);
  addEventListener("notes-add-md", toNotes);
  // Words from your notes to ask about ("Ask in chat" in the notes): attached to your next message in the chat.
  const toChat = (e) => { setOpen(true, "ask"); chat.attach(e.detail.text, "From your notes"); };
  addEventListener("notes-ask-chat", toChat);
  addEventListener("route", function stopNotes() {
    removeEventListener("notes-add-quote", toNotes); removeEventListener("notes-add-md", toNotes); removeEventListener("notes-ask-chat", toChat);
    doc?.then((d) => d.destroy());
    removeEventListener("route", stopNotes);
  });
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
    // "Save as a note" on an answer: it goes into the notes page, under where it came from.
    onSaveNote: async (body, quote) => {
      const md = (quote ? `> ${quote.slice(0, 600).replace(/\n+/g, " ")}\n\n` : "") + body.slice(0, 12000);
      dispatchEvent(new CustomEvent("notes-add-md", { detail: { md, label: "From a conversation" } }));
    },
  });

  // ----- Opening, closing and the tabs -----
  $(".panel-tabs").onclick = (e) => {
    const b = e.target.closest("[data-pane]");
    if (b) setOpen(true, b.dataset.pane);
  };
  // Full view: the conversation takes the paper's place, read like the guide (its button is in the conversation's bar).
  const setFull = (on) => {
    document.body.classList.toggle("chat-full", on);
    if (on) setNotesFull(false);
    const b = panel.querySelector(".chat-full-btn");
    if (b) { b.title = on ? "Back beside the paper" : "Full view: the conversation where the paper is, like the guide"; b.classList.toggle("is-on", on); }
  };
  panel.addEventListener("click", (e) => { if (e.target.closest(".chat-full-btn")) setFull(!document.body.classList.contains("chat-full")); });
  addEventListener("route", function endFull() { setFull(false); setNotesFull(false); removeEventListener("route", endFull); });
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
