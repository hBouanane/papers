// The side panel: Ask (conversations with the AI about the paper, chat/conversation.js), Notes (your notes, a
// document: components/notes-doc.js), Words (the paper's vocabulary) and Highlights, one tab at a time. One of them can
// be dragged out into a pane of its own beside the panel (reader/tab-drag.js). Drag the left edges to resize.
import { conversationView } from "../../chat/conversation.js";
import { api, esc, renderVocab, toast } from "../../core.js";
import { icon } from "../../icons.js";
import { tabDrag } from "./tab-drag.js";
import { createRail } from "../../rail.js";

const WIDTH_KEY = "papers.panelWidth";
const MIN = 340;
// the paper keeps at least 440px beside the sidebar (shell.css narrows the panel further when the notes page is open too)
const maxWidth = () => Math.max(MIN, innerWidth - (document.getElementById("sidebar")?.offsetWidth || 0) - 460);
// At first, a split screen on a wide screen: the paper (or the guide) and the conversation side by side.
const firstWidth = () => (innerWidth >= 1100 ? Math.round(innerWidth * 0.42) : 420);
const savedWidth = () => { try { return Number(localStorage.getItem(WIDTH_KEY)) || firstWidth(); } catch { return firstWidth(); } };
const saveWidth = (w) => { try { localStorage.setItem(WIDTH_KEY, String(Math.round(w))); } catch { /* not remembered */ } };

// relay: this reader is a side of a split; what's sent to its panel goes to the shared one (split.js).
// panelOnly: this is the shared panel itself, its paper shown in a side; what it points to is followed there.
export function setupPanel(r, { notes, cite, allowPages = false, relay = false, panelOnly = false, onLibraryChanged, onScreen } = {}) {
  const { id, $ } = r;
  const panel = $("#notes"), side = $("#notes-page");
  // The panel's tabs, in their order. Any of them can be dragged out into a pane of its own beside the panel
  // (reader/tab-drag.js): one at a time, so two panes at most; dragging it back (or its ×) puts it back.
  const ORDER = ["ask", "doc", "words", "notes"];
  const NAMES = { ask: "Ask", doc: "Notes", words: "Words", notes: "Highlights" };
  const SIDE_KEY = "papers.sidePane";
  let out = null; // the tab that's out of the panel, in the pane beside it
  const paneOf = (name) => r.$(`.pane[data-pane="${name}"]`);
  const tabOf = (name) => panel.querySelector(`.panel-tabs [data-pane="${name}"]`);
  const isOpen = () => document.body.classList.contains("notes-open");
  const selected = () => panel.querySelector(".panel-tabs [aria-selected=true]:not([hidden])")?.dataset.pane;
  const select = (pane) => {
    panel.querySelectorAll(".panel-tabs [data-pane]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.pane === pane)));
    panel.querySelectorAll(":scope > .pane").forEach((el) => (el.hidden = el.dataset.pane !== pane));
    if (pane === "doc") notesDocument();
  };
  const syncNotesBtn = () => $("#toggle-notes-page").classList.toggle("is-on", out === "doc" || (isOpen() && selected() === "doc"));
  const setOpen = (open, pane) => {
    if (pane && pane === out) { // it has a pane of its own: that's where it shows
      if (open) showSide(true);
      return;
    }
    document.body.classList.toggle("notes-open", open);
    if (!open) setFull(null, false, "panel");
    if (pane) select(pane);
    else if (open && !selected()) select(ORDER.find((n) => n !== out));
    syncNotesBtn();
  };

  // ----- The pane beside the panel: a tab taken out of it -----
  const showSide = (on) => {
    if (panelOnly) parent.__splitPanelWide?.(on, window); // the shared panel widens to hold the tab pulled out of it
    side.hidden = !on;
    document.body.classList.toggle("notesdoc-open", on);
    if (!on) setFull(null, false, "side");
    syncNotesBtn();
  };
  const settle = () => requestAnimationFrame(() => dispatchEvent(new Event("resize"))); // rails and the paper measure again
  const takeOut = (name) => {
    if (out === name || !ORDER.includes(name)) return;
    if (out) putBack(out, { show: false });
    setFull(null, false);
    out = name;
    const el = paneOf(name);
    side.append(el);
    el.hidden = false;
    tabOf(name).hidden = true;
    side.querySelector(".panel-tabs").innerHTML = `<button role="tab" data-pane="${name}" aria-selected="true">${NAMES[name]}</button>`;
    if (!selected()) select(ORDER.find((n) => n !== name));
    showSide(true);
    if (name === "doc") notesDocument();
    try { localStorage.setItem(SIDE_KEY, name); } catch { /* this visit */ }
    settle();
  };
  const putBack = (name = out, { show = true } = {}) => {
    if (!name || out !== name) return;
    setFull(null, false);
    const el = paneOf(name);
    const next = ORDER.slice(ORDER.indexOf(name) + 1).map(paneOf).find((p) => p?.parentNode === panel);
    panel.insertBefore(el, next || null);
    tabOf(name).hidden = false;
    out = null;
    side.querySelector(".panel-tabs").innerHTML = "";
    showSide(false);
    try { localStorage.setItem(SIDE_KEY, ""); } catch { /* this visit */ }
    if (show) setOpen(true, name);
    else el.hidden = selected() !== name;
    settle();
  };
  $("#side-back").onclick = () => putBack(out, { show: isOpen() });

  // ----- Your notes (components/notes-doc.js), a tab like the others -----
  let doc = null;
  // A quote or a figure in the notes leads to its page in the paper.
  const jumpTo = (n) => {
    if (!n) return;
    if (panelOnly) return parent.__splitJump?.(id, n);
    setFull(null, false); // the paper comes back to show it
    if (r.pdf) r.pdf.showPoint(n, 0, { smooth: true });
    else toast(`On page ${n} of the original PDF (switch to Original to see it).`);
  };
  const notesDocument = () => (doc ??= import("../../components/notes-doc.js")
    .then(({ notesDoc }) => notesDoc($("#notes-page-doc"), id, { mode: "pane", onJump: jumpTo, onCite: (kind, ref) => { setFull(null, false); cite(kind, ref); }, onFull: (on) => setFull("doc", on) })));
  // Full view: the pane a tab is in (the panel, or the one beside it) widens over the paper; again to come back.
  const setFull = (name, on, where = null) => {
    const cl = document.body.classList;
    if (name === null) {
      if (!on) cl.remove(...(where === "side" ? ["notes-full"] : where === "panel" ? ["chat-full"] : ["chat-full", "notes-full"]));
    } else {
      const inSide = name === out;
      cl.toggle(inSide ? "notes-full" : "chat-full", on);
      if (on) cl.remove(inSide ? "chat-full" : "notes-full");
    }
    // the buttons say whether the pane they're in is in full view
    const full = (n) => document.body.classList.contains(n === out ? "notes-full" : "chat-full");
    const b = paneOf("ask")?.querySelector(".chat-full-btn");
    if (b) { b.classList.toggle("is-on", full("ask")); b.title = full("ask") ? "Back beside the paper" : "Full view: the conversation where the paper is, like the guide"; }
    doc?.then((d) => d.setFull(full("doc")));
    // the shared panel of the reader host (split.js): its full view widens the panel over the papers
    if (panelOnly) parent.__splitPanelFull?.(cl.contains("chat-full") || cl.contains("notes-full"), window);
  };
  // The notes button on the strip: your notes in a click while the panel is closed (when it's open, its Notes tab is there).
  // (it opens the panel on Notes, with the other tabs beside it: drag Notes out to read it in a pane of its own)
  $("#toggle-notes-page").onclick = () => (out === "doc" ? showSide(side.hidden) : setOpen(true, "doc"));
  // Things sent to the notes: a passage of the paper ("To notes" on a selection), an answer from the chat.
  const toNotes = async (e) => {
    if (relay) return parent.__splitPanel(id, "event", [e.type, e.detail]);
    if (out !== "doc" && !(isOpen() && selected() === "doc")) setOpen(true, "doc");
    const d = await notesDocument();
    if (e.type === "notes-add-quote") await d.addQuote(e.detail.text, e.detail.page);
    else await d.addMarkdown(e.detail.md, e.detail.label);
    toast("Added to your notes.");
  };
  addEventListener("notes-add-quote", toNotes);
  addEventListener("notes-add-md", toNotes);
  // Words from your notes to ask about ("Ask in chat" in the notes): attached to your next message in the chat.
  const toChat = (e) => {
    if (relay) return parent.__splitPanel(id, "event", [e.type, e.detail]);
    setOpen(true, "ask");
    chat.attach(e.detail.text, "From your notes");
  };
  addEventListener("notes-ask-chat", toChat);
  addEventListener("route", function stopNotes() {
    removeEventListener("notes-add-quote", toNotes); removeEventListener("notes-add-md", toNotes); removeEventListener("notes-ask-chat", toChat);
    doc?.then((d) => d.destroy());
    removeEventListener("route", stopNotes);
  });
  // The pane beside the panel is as wide as you drag its left edge (remembered); shell.css keeps the paper readable.
  const NOTES_W = "papers.notesPageWidth";
  const setNotesWidth = (w) => document.body.style.setProperty("--notes-page-w", `${Math.round(Math.min(760, Math.max(280, w)))}px`);
  try { const w = Number(localStorage.getItem(NOTES_W)); if (w) setNotesWidth(w); } catch { /* the usual width */ }
  const notesGrip = $("#notes-page-resize");
  notesGrip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    notesGrip.setPointerCapture(e.pointerId);
    document.body.classList.add("notes-resizing");
    const right = side.getBoundingClientRect().right;
    const move = (m) => setNotesWidth(right - m.clientX);
    notesGrip.addEventListener("pointermove", move);
    notesGrip.addEventListener("pointerup", () => {
      notesGrip.removeEventListener("pointermove", move);
      document.body.classList.remove("notes-resizing");
      try { localStorage.setItem(NOTES_W, String(Math.round(side.offsetWidth))); } catch { /* this visit */ }
    }, { once: true });
  });
  addEventListener("route", function closeSide() { document.body.classList.remove("notesdoc-open", "notes-full"); removeEventListener("route", closeSide); });
  tabDrag({ panel, side, out: () => out, takeOut, putBack, isOpen });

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
  panel.querySelector(".panel-tabs").onclick = (e) => {
    const b = e.target.closest("[data-pane]");
    if (b) setOpen(true, b.dataset.pane);
  };
  // Full view of the conversation (the button in its bar): the pane it's in widens over the paper.
  const fullClick = (e) => { const b = e.target.closest(".chat-full-btn"); if (b) setFull("ask", !b.classList.contains("is-on")); };
  panel.addEventListener("click", fullClick);
  side.addEventListener("click", fullClick);
  addEventListener("route", function endFull() { setFull(null, false); removeEventListener("route", endFull); });
  const toggle = () => setOpen(!isOpen());
  // The shared panel of a split: in its bar, which paper it's for (choose the other side's), docked or floating over
  // the papers, and closing it (split.js does each).
  if (panelOnly) {
    const tools = panel.querySelector(".panel-head-tools");
    tools.insertAdjacentHTML("afterbegin", `<button type="button" class="split-ctx" data-split-ctx title="Which paper this panel is for">
        ${icon("document", 14)}<span>${esc(r.paper.title)}</span>${icon("down", 13)}</button>
      <button type="button" class="icon-button" data-split-float title="Float over the papers (again to dock it beside them)" aria-label="Float or dock the panel">${icon("float", 16)}</button>`);
    tools.addEventListener("click", (e) => {
      const ctx = e.target.closest("[data-split-ctx]");
      if (ctx) { const b = ctx.getBoundingClientRect(); parent.__splitChoose?.({ left: b.left, top: b.bottom, width: b.width }); }
      if (e.target.closest("[data-split-float]")) parent.__splitFloat?.();
    });
  }
  // In a side of a split (split.js), the side's own buttons ask for the panel and the notes.
  const onCommand = (e) => { if (e.detail === "panel") toggle(); else if (e.detail === "notes") setOpen(!(isOpen() && selected() === "doc"), "doc"); };
  addEventListener("reader-command", onCommand);
  addEventListener("route", function stopCommands() { removeEventListener("reader-command", onCommand); removeEventListener("route", stopCommands); });
  $("#toggle-notes").onclick = toggle;
  $("#close-notes").onclick = () => (panelOnly ? parent.__splitPanelClose?.() : setOpen(false));

  // The tab you had out last time comes out again (the notes page's "Read beside the paper" asks for the notes).
  try {
    let start = localStorage.getItem(SIDE_KEY) || "";
    if (localStorage.getItem("papers.notesPage") === "open") { start = "doc"; localStorage.removeItem("papers.notesPage"); }
    if (start && !panelOnly && !relay) takeOut(start); // (not in a split: its panel is shared, and one pane)
  } catch { /* none out */ }

  // ----- Words and Highlights: the reader's rail beside each list, in place of its scrollbar -----
  // (a mark for each word, by its name; for each highlight or note, by its first words)
  const lists = [["words", ".word", (el) => el.querySelector(".term-name, dt")?.textContent],
    ["notes", ".note-item", (el) => (el.querySelector(".note-quote, .note-body, p")?.textContent || "").trim().slice(0, 60)]]
    .map(([name, sel, label]) => {
      const pane = paneOf(name), scroller = pane.querySelector(".pane-scroll");
      // (a long list gets a dozen marks at most, spread evenly through it: an index you can read, not a comb)
      const sparse = (all, most = 12) => (all.length <= most ? all : Array.from({ length: most }, (_, k) => all[Math.round((k * (all.length - 1)) / (most - 1))]));
      const rail = createRail(pane.querySelector(".pane-rail"), scroller, {
        items: () => sparse([...scroller.querySelectorAll(sel)]).map((el) => ({ el, label: (label(el) || "").replace(/\s+/g, " ").trim(), kind: "section" })),
      });
      new MutationObserver(() => { clearTimeout(rail.t); rail.t = setTimeout(() => rail.refresh(), 150); })
        .observe(scroller, { childList: true, subtree: true });
      return rail;
    });
  panel.querySelector(".panel-tabs").addEventListener("click", () => setTimeout(() => lists.forEach((l) => l.refresh()), 50));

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
