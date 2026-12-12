// The reader: the PDF (or the paper's text), with selection tools (explain, translate, highlight, note),
// reading progress, read-aloud and the bar on top. Each part lives in ./reader/; this file opens the paper
// and wires the parts together. They share `r` (reader/state.js): the paper, the page's elements, the view.
import { drawTabs, openTab } from "../shell.js";
import { api, app, go, loading, toast } from "../core.js";
import { askLine } from "../components/ask-line.js";
import { bindNotesList, noteStore } from "../notes.js";
import { bindReadingPrefs } from "../readprefs.js";
import { stopSpeaking } from "../speech.js";
import { setupBar } from "./reader/bar.js";
import { setupFinish } from "./reader/finish.js";
import { setupGuide } from "./reader/guide.js";
import { setupHighlighter } from "./reader/highlighter.js";
import { bindKeys } from "./reader/keys.js";
import { readerHtml } from "./reader/layout.js";
import { citeHandler } from "./reader/cite.js";
import { setupPanel } from "./reader/panel.js";
import { setupProgress } from "./reader/progress.js";
import { setupRoute } from "./reader/route.js";
import { setupSelection } from "./reader/selection.js";
import { readerState } from "./reader/state.js";
import { createViews } from "./reader/views.js";
import { setupVocab } from "./reader/vocab.js";
import { setupZoom } from "./reader/zoom.js";

// /papers/:id/guide/:mid (or /guide/new): the reader, opened on the in-depth guide.
export const guidePage = (id, mid, stale) => readerPage(id, stale, { guide: Number.isNaN(mid) ? "new" : mid });
// /papers/:id/guide: the newest guide, or the one being written.
export const latestGuidePage = (id, stale) => readerPage(id, stale, { guide: "latest" });

// Papers opened during this visit (their tabs): where you were and in which view, so switching between tabs comes
// back to the same spot at once, without the "Back where you stopped" note. The PDF itself stays loaded (pdfview.js).
const visited = new Map(); // id -> { saved, view, guide }
let settingsOnce = null; // the reader's settings, asked once per visit
let panelOpen = false; // the side panel was open in the paper you just left: it stays open in the next one

export async function readerPage(id, stale, { guide: openOnGuide = null } = {}) {
  // From one open paper to another the reader stays on screen until the next one is ready (no blank loading page).
  if (!document.body.classList.contains("reading")) app.innerHTML = `<div class="container page">${loading()}</div>`;
  settingsOnce ??= api("/settings").catch(() => { settingsOnce = null; return { language: "" }; });
  let p = await api(`/papers/${id}`);
  openTab(id, p.title);
  if (stale()) return;
  const before = visited.get(id);
  if (before) p.position = before.saved; // newer than the server's copy while its save is still on the way
  if (p.can_fetch_pdf) {
    app.innerHTML = `<div class="container page">${loading("Getting the original PDF (only the first time)")}</div>`;
    try { p = await api(`/papers/${id}/fetch-pdf`, { method: "POST" }); }
    catch (e) { toast(`Couldn't get the original PDF, showing the text instead. ${e.message}`); }
    if (stale()) return;
  }
  if (!p.text && !p.has_pdf) { go(`/papers/${id}`, true); return; }
  const { language, ai_pages: allowPages, parts } = await settingsOnce;
  if (stale()) return;
  document.body.classList.add("reading");
  app.innerHTML = readerHtml(p, id, language);
  drawTabs();
  if (parts?.find((x) => x.id === "guide")?.mode === "hidden") app.querySelector('[data-view="guide"]')?.remove(); // Settings: no guide

  // The original PDF is the default; small screens get the reflowed text when there is some.
  // The Text view only when it's switched on in Settings (or there's no PDF); then small screens start in it.
  let textOn = false;
  try { textOn = localStorage.getItem("papers.textView") === "on"; } catch { /* off */ }
  const textView = !!p.text && (!p.has_pdf || textOn);
  const firstView = p.has_pdf && (innerWidth >= 700 || !textView) ? "pdf" : "text";
  const r = readerState({ id, paper: p, language, view: before?.view === "text" && textView ? "text" : firstView });
  const bar = setupBar(r);
  setupRoute(r);
  // A scan is pictures of pages: it can be read, but there are no words to select, highlight or explain.
  if (p.has_pdf && !p.text && !p.preparing) {
    setTimeout(() => toast("This PDF is a scan (pictures of pages), so its text can't be selected or explained. A version with real text will work."), 1200);
  }
  const notes = noteStore(id);
  const vocab = setupVocab(r);
  const views = createViews(r, { notes, vocab, fitBar: bar.fit });

  // In a split (split.js): a side's reader shares one panel with the other side; the shared panel is this reader
  // without its paper (it only shows the panel; what it points to in the paper is followed in the side showing it).
  const splitReader = document.body.classList.contains("split-reader") && !!parent.__splitPanel;
  const panelOnly = document.body.classList.contains("split-panel-frame");
  if (panelOnly) document.body.classList.add("is-unfocused"); // it counts no reading time
  // Open the paper, then go back to where you stopped (or to the note you came to see).
  if (!panelOnly) await views.show(r.view);
  if (stale()) { r.pdf?.close(); bar.cleanup(); vocab.cleanup(); return; }
  // (the shared panel has no paper to go back in: its side does that, and takes the note or page asked for)
  const jumpTo = panelOnly ? null : views.restore({ quiet: !!openOnGuide || !!before });
  // Deep mode can change the library (a note, a highlight, a word): show it right away.
  const libraryChanged = async (kind) => {
    if (kind === "note" || kind === "highlight") return notes.load().catch(() => {});
    if (kind === "word") {
      const fresh = await api(`/papers/${id}`).catch(() => null);
      if (fresh) { p.glossary = fresh.glossary; panel.renderWords(); vocab.refresh(); }
    }
  };
  const citeHere = citeHandler(r, views);
  // (from the shared panel: where the click was, in the host's coordinates, so its chip can fly from there)
  const inHost = (el) => {
    const b = el?.getBoundingClientRect?.(), f = window.frameElement?.getBoundingClientRect();
    return b && f ? { left: b.left + f.left, top: b.top + f.top, width: b.width, height: b.height } : null;
  };
  const cite = panelOnly ? (kind, ref, _ctx, from) => parent.__splitCite?.(id, kind, ref, inHost(from)) : citeHere;
  if (splitReader) { window.__cite = citeHere; window.__jump = (n) => r.pdf?.showPoint(n, 0, { smooth: true }); }
  let guide = null;
  const ownPanel = setupPanel(r, { notes, cite, allowPages, relay: splitReader, panelOnly, onLibraryChanged: (kind) => libraryChanged(kind), onScreen: () => guide?.shown() });
  // A side of a split hands what it asks of the panel to the shared one (split.js), which turns to this paper.
  const toShared = (method) => (...args) => parent.__splitPanel(id, method, args);
  const panel = splitReader ? { ...ownPanel, setOpen: toShared("setOpen"), toggle: toShared("toggle"), explain: toShared("explain"),
    attach: toShared("attach"), openConversation: toShared("openConversation"), renderWords: toShared("refresh"),
    chat: { ...ownPanel.chat, askIn: toShared("askIn"), askHere: toShared("askHere"), newChat: toShared("newChat") } } : ownPanel;
  if (panelOnly) {
    ownPanel.setOpen(true, "ask");
    window.__panel = { ...ownPanel, refresh: async () => { await notes.load().catch(() => {}); await libraryChanged("word"); },
      askIn: (...a) => ownPanel.chat.askIn(...a), askHere: (...a) => ownPanel.chat.askHere(...a), newChat: () => ownPanel.chat.newChat() };
  } else if (panelOpen && !splitReader) panel.setOpen(true);

  // Asked about a part of a live figure: that part comes with the next question, in the Ask panel.
  try {
    const asked = JSON.parse(sessionStorage.getItem(`papers.ask.${id}`) || "null");
    sessionStorage.removeItem(`papers.ask.${id}`);
    if (asked?.text) setTimeout(() => panel.attach(asked.text, asked.label), 300);
  } catch { /* nothing asked */ }
  // A citation clicked in the notes on their own page (a section, a figure): it's followed here, into the paper.
  try {
    const cited = JSON.parse(sessionStorage.getItem(`papers.cite.${id}`) || "null");
    sessionStorage.removeItem(`papers.cite.${id}`);
    if (cited?.kind) setTimeout(() => cite(cited.kind, cited.ref), 500);
  } catch { /* nothing to follow */ }
  guide = setupGuide(r, {
    cite, toPaper: () => views.toPaper(), onShown: () => { vocab.refresh(); views.refreshJump(); },
    onChange: () => panel.chat.redraw(), // the guide on screen isn't repeated in the chat beside it
  });
  // Over the guide: a box to ask about it. The answer opens beside the guide, in the guide's own conversation.
  r.$("#guide-ask").onsubmit = (e) => {
    e.preventDefault();
    const input = r.$("#guide-ask-text");
    const text = input.value.trim();
    if (!text) return input.focus();
    input.value = "";
    panel.setOpen(true, "ask");
    // In the guide: its own conversation. In the paper (Original, Text): the conversation that's open.
    if (document.body.classList.contains("guide-view")) panel.chat.askIn(guide.shown()?.conversation ?? null, text);
    else panel.chat.askHere(text);
  };
  r.$("#guide-ask-new").onclick = () => { panel.setOpen(true, "ask"); panel.chat.newChat(); };
  // It rests as a line while you read the guide, and opens when you come near it (components/ask-line.js).
  const askBox = askLine(r.$("#guide-ask"), { input: r.$("#guide-ask-text"), label: "Ask about this paper", key: "a" });
  // It says what it asks about: the guide in the guide, the paper elsewhere.
  const askSays = () => {
    const inGuide = document.body.classList.contains("guide-view");
    r.$("#guide-ask-text").placeholder = inGuide ? "Ask about the guide…" : "Ask about this paper…";
    askBox.label(inGuide ? "Ask about the guide" : "Ask about this paper");
  };
  const watchView = new MutationObserver(askSays);
  watchView.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  askSays();
  addEventListener("route", function stopAsk() { askBox.stop(); watchView.disconnect(); removeEventListener("route", stopAsk); });
  views.useGuide(guide);
  const notesUi = bindNotesList(r.$("#notes-list"), notes, {
    here: () => ({ position: r.positionNow(), page: r.pdf ? r.pdf.page : null }),
    jump: (note) => views.jumpToNote(note),
  });
  notes.load().then(() => {
    const note = jumpTo && notes.items.find((n) => n.id === jumpTo);
    if (note) { views.jumpToNote(note); panel.setOpen(true, "notes"); }
  }).catch((e) => toast(e.message));

  const progress = setupProgress(r);
  const unbindViews = views.bind();
  const highlighter = setupHighlighter(r, { notes, notesUi, setOpen: panel.setOpen });
  const selection = setupSelection(r, { highlighter, notesUi, panel, vocab });
  setupFinish(r, { flush: progress.flush });
  panel.renderWords();
  panel.onWordsChanged(vocab.refresh);
  const zoom = setupZoom(r);
  const unbindKeys = bindKeys(r, { progress, panel, selection, highlighter, zoom, vocab, guide });
  bindReadingPrefs(r.$("#bar"));
  if (panelOnly) { /* no paper here: no guide over it either */ }
  else if (openOnGuide) views.openGuide(openOnGuide);
  else if (before?.guide) views.openGuide("latest");
  // A long answer in the chat opens here as the guide view.
  const onOpenGuide = (e) => { e.preventDefault(); panel.setOpen(false); views.openGuide(e.detail, { exact: true }); };
  addEventListener("open-guide", onOpenGuide);

  return () => {
    const was = { view: r.view, guide: r.guideOn };
    panelOpen = document.body.classList.contains("notes-open");
    stopSpeaking();
    guide.cleanup();
    removeEventListener("open-guide", onOpenGuide);
    document.body.classList.remove("guide-view");
    unbindKeys();
    notesUi.destroy();
    highlighter.cleanup();
    unbindViews();
    progress.cleanup();
    bar.cleanup();
    r.pdf?.close();
    panel.cleanup();
    vocab.cleanup();
    visited.set(id, { ...was, saved: r.saved }); // after the progress was saved, so this is where you really were
  };
}
