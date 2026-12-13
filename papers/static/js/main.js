import { addFromLink, app, currentGoal, esc, go, looksLikePaperLink, noteVisit, setBar, showShortcuts, toast, uploadPdfs } from "./core.js";
import { askBarFor, askContext, initAskBar } from "./components/library-ask.js";
import { comparePage } from "./pages/compare.js";
import { goalPage, goalsPage } from "./pages/goals.js";
import { libraryPage } from "./pages/library.js";
import { mapPage } from "./pages/map.js";
import { recallPage } from "./pages/recall.js";
import { settingsPage } from "./pages/settings.js";
import { paperPage } from "./paper/overview.js";
import { notesPage } from "./pages/notes.js";
import { guidePage, latestGuidePage, readerPage } from "./paper/reader.js";
import { quizPage } from "./paper/review.js";
import "./theme.js";
import { initShell, shellFor } from "./shell.js";
import { frameHooks, inSplit, readerHost, showInHost } from "./split.js";

// The reader: on its own it's the host of the open papers (split.js: each paper's reader live in a frame, one side or
// two); in a frame, the reader of one paper (paper/reader.js).
const inFrame = new URLSearchParams(location.search).has("beside");

const routes = [
  [/^\/$/, libraryPage, "library"],
  [/^\/goals$/, goalsPage, "goals"],
  [/^\/goals\/(\d+)$/, goalPage, "goals"],
  [/^\/goals\/(\d+)\/compare$/, comparePage, "goals"],
  [/^\/papers\/(\d+)$/, paperPage, "library"],
  [/^\/papers\/(\d+)\/read$/, inFrame ? readerPage : readerHost, "library"],
  [/^\/papers\/(\d+)\/notes$/, notesPage, "library"],
  [/^\/papers\/(\d+)\/quiz$/, quizPage, "library"],
  [/^\/papers\/(\d+)\/guide\/(\d+|new)$/, guidePage, "library"],
  [/^\/papers\/(\d+)\/guide$/, latestGuidePage, "library"],
  [/^\/recall$/, recallPage, "recall"],
  [/^\/map$/, mapPage, "map"],
  [/^\/settings$/, settingsPage, "settings"],
  [/^\/split$/, (stale) => readerHost(null, stale), "library"],
];

let cleanup = null;
let renderId = 0;

async function render() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  noteVisit(path);
  // another paper while the reader is open: it shows it (a tab of its own, or the tab it has), nothing drawn again
  const reading = path.match(/^\/papers\/(\d+)\/read$/);
  if (reading && !inFrame && inSplit()) { showInHost(Number(reading[1])); return; }
  const id = ++renderId;
  cleanup?.();
  cleanup = null;
  const match = routes.find(([re]) => re.test(path));
  // From one open paper to another the reader's frame stays (paper/reader.js swaps the paper in): no flash of the page.
  const readerToReader = document.body.classList.contains("reading") && [readerPage, guidePage, latestGuidePage].includes(match?.[1]);
  if (!readerToReader) document.body.classList.remove("reading");
  setBar();
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === match?.[2]));
  shellFor(path);
  if (!match) {
    app.innerHTML = `<div class="container page"><h1>Not found</h1><p><a href="/">Back to your library</a></p></div>`;
    return;
  }
  const [re, page] = match;
  const params = path.match(re).slice(1).map(Number);
  // A page can bail out if the user navigated away while it was loading.
  const stale = () => id !== renderId;
  window.scrollTo(0, 0);
  document.querySelector(".shell-main")?.scrollTo(0, 0); // pages scroll inside the page sheet (shell.css)
  // The ask bar goes everywhere (not in the reader, which has its own); each page tells it what it's about.
  askContext(null);
  askBarFor(path);
  try {
    cleanup = (await page(...params, stale)) || null;
  } catch (e) {
    if (!stale()) document.body.classList.remove("reading");
    if (!stale()) app.innerHTML = `<div class="container page"><h1>Something went wrong</h1><p class="muted">${esc(e.message)}</p></div>`;
  }
}

// Addresses are plain paths. Links inside the app open their page here instead of loading it again; old
// addresses (/#/papers/3, from bookmarks made before) still work.
if (location.hash.startsWith("#/")) history.replaceState(null, "", location.hash.slice(1));
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.contains(e.target.closest("button"))) { e.preventDefault(); return; } // a button on a link (a tab's ×, "Read beside") does its own thing
  if (a.target && a.target !== "_self" || a.hasAttribute("download")) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !routes.some(([re]) => re.test(url.pathname))) return;
  // two papers side by side (split.js): a paper picked in the sidebar opens in the side you used last
  const read = url.pathname.match(/^\/papers\/(\d+)\/read$/);
  if (read && inSplit()) { e.preventDefault(); showInHost(Number(read[1])); return; }
  e.preventDefault();
  if (url.pathname + url.search !== location.pathname + location.search) go(url.pathname + url.search);
  else if (url.hash) location.hash = url.hash;
});
// While this page is open, Papers knows it (papers/presence.py): closing the last Papers window stops Papers.
// Only the window itself says so, not the papers in its frames (split.js): each would hold a connection open for good,
// and a browser opens only six at once to one server, so the next files (a PDF, its library) would wait forever.
if (!inFrame) { try { new EventSource("/api/app/presence"); } catch { /* an old browser: Papers just keeps running */ } }
window.addEventListener("popstate", render);
window.addEventListener("route", render);
// A paper read beside another (reader/beside.js) is this app in a frame: just the reader, no sidebar, no tabs.
// In a split (split.js) the app runs in frames: a side's reader (?beside=1) or the shared panel (?beside=1&panel=1).
{
  const q = new URLSearchParams(location.search);
  if (q.has("beside")) document.body.classList.add("is-beside", q.has("panel") ? "split-panel-frame" : "split-reader");
}
frameHooks();
initShell();
initAskBar();
render();

// ---------- Capture from anywhere ----------
const typing = (el) => el?.closest?.("input, textarea, select, [contenteditable]");

// Paste a paper link (or a copied PDF file) anywhere outside a text box to add it.
document.addEventListener("paste", async (e) => {
  if (typing(e.target)) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type === "application/pdf");
  const text = e.clipboardData?.getData("text") || "";
  if (!files.length && !looksLikePaperLink(text)) return;
  e.preventDefault();
  toast(files.length ? "Adding the pasted PDF…" : "Adding the paper from that link…");
  try {
    const paper = files.length ? (await uploadPdfs(files, currentGoal())).added[0] : await addFromLink(text, currentGoal());
    if (paper) go(`/papers/${paper.id}`);
  } catch (err) { toast(err.message); }
});

// "/" searches the library from anywhere; "?" lists shortcuts; Escape closes the list.
addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.getElementById("shortcuts")?.remove();
    document.querySelectorAll("details.menu[open], details.add-paper[open]").forEach((d) => (d.open = false));
  }
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    const focusSearch = () => document.getElementById("q")?.focus();
    if (document.getElementById("q")) focusSearch();
    else { go("/"); setTimeout(focusSearch, 400); }
  } else if (e.key === "?" && !document.body.classList.contains("reading")) {
    showShortcuts();
  }
});

// Drop PDFs anywhere on the window.
const dropZone = document.getElementById("drop-zone");
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
addEventListener("dragenter", (e) => { if (hasFiles(e)) { dragDepth++; dropZone.hidden = false; } });
addEventListener("dragleave", (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; dropZone.hidden = true; } });
addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener("drop", async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropZone.hidden = true;
  const pdfs = [...e.dataTransfer.files].filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  if (!pdfs.length) return toast("Only PDF files can be added.");
  const { added, errors } = await uploadPdfs(pdfs, currentGoal(), toast);
  if (errors.length) toast(errors.join(" "));
  else if (added.length === 1) go(`/papers/${added[0].id}`);
  else { toast(`Added ${added.length} papers.`); render(); }
});

// Menus close when you click anywhere outside them.
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.menu[open], details.add-paper[open]").forEach((d) => {
    if (!d.contains(e.target)) d.open = false;
  });
});
