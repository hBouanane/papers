// The app's frame, around every page but the reader: a sidebar on the left (the sections, your goals, Settings and
// the theme at the bottom), and a top bar over the page with where you are (core.js setBar); in the reader, a tab for each
// paper you have open. The ask panel docks on the right (components/library-ask.js). The sidebar can be hidden; on a narrow
// screen it slides over the page.
//
//   initShell()            once, when the app starts
//   drawTabs()             the reader, once its bar is drawn
//   shellFor(path)         on each page: the current section, goal and tab
//   openTab(id, title)     a paper page says it's open (paper/overview.js, paper/reader.js)
import { api, esc, go } from "./core.js";
import { icon } from "./icons.js";
import { libraryChats, openLibraryChat } from "./components/library-ask.js";
import { openPaperFinder } from "./components/paper-finder.js";

const TABS = "papers.tabs", HIDDEN = "papers.sidebar";
const SECTIONS = [["library", "/", "library", "Library"], ["goals", "/goals", "goal", "Goals"], ["recall", "/recall", "recall", "Recall"],
  ["map", "/map", "map", "Map"]];
let goals = [], tabs = [], here = "/";

const load = () => { try { return JSON.parse(localStorage.getItem(TABS) || "[]"); } catch { return []; } };
const keep = () => { try { localStorage.setItem(TABS, JSON.stringify(tabs)); } catch { /* this visit */ } };

export function initShell() {
  tabs = load();
  const side = document.getElementById("sidebar");
  side.innerHTML = `<div class="side-top"><button type="button" class="side-btn side-toggle" data-side-toggle aria-label="Shrink the sidebar to icons">${icon("panel-left", 18)}</button>
      <a href="/" class="wordmark">Papers</a></div>
    <nav class="side-nav" aria-label="Sections">${SECTIONS.map(([key, href, ico, label]) =>
      `<a href="${href}" data-nav="${key}" title="${label}">${icon(ico, 18)}<span>${label}</span></a>`).join("")}</nav>
    <div class="side-group"><div class="side-label"><span>Your goals</span>
      <a href="/goals" class="side-btn small" title="New goal" aria-label="New goal">${icon("plus", 15)}</a></div>
      <div class="side-goals" id="side-goals"></div></div>
    <div class="side-group side-chats"><div class="side-label"><span id="side-chats-label">Conversations</span></div><div class="side-goals" id="side-chats"></div></div>
    <div class="side-bottom"><a href="/settings" data-nav="settings" title="Settings">${icon("settings", 18)}<span>Settings</span></a></div>`;
  const theme = document.querySelector(".theme-switch");
  if (theme) side.querySelector(".side-bottom").append(theme);
  const top = document.getElementById("topbar");
  top.insertAdjacentHTML("afterbegin", `<button type="button" class="side-btn side-show" data-side-show title="Show the sidebar"
    aria-label="Show the sidebar">${icon("panel-left", 18)}</button>`);
  let mode = "full";
  try { mode = localStorage.getItem(HIDDEN) === "full" || !localStorage.getItem(HIDDEN) ? "full" : "rail"; } catch { /* the whole sidebar */ }
  setMode(mode, false);
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-side-toggle]")) {
      if (innerWidth < 900) document.body.classList.add("side-hidden");
      else setMode(document.body.classList.contains("side-rail") ? "full" : "rail");
    } else if (e.target.closest("[data-side-show]")) document.body.classList.remove("side-hidden"); // narrow screens
    else if (innerWidth < 900 && e.target.closest(".sidebar a")) document.body.classList.add("side-hidden"); // narrow: close after a pick
    const add = e.target.closest(".reader-tab-add"); // + after the tabs: find a paper to open beside them
    if (add) openPaperFinder(add, { openIds: tabs.map((t) => t.id) });
    const x = e.target.closest("[data-tab-close]");
    if (x) { e.preventDefault(); closeTab(Number(x.dataset.tabClose)); }
  });
  if (innerWidth < 900) document.body.classList.add("side-hidden");
  // Icons only: pointing at the sidebar opens it wide for a moment (after a short pause, so passing over it doesn't).
  // Just shrunk with the mouse still on it: it stays shrunk until the mouse leaves and comes back.
  let peekTimer = 0;
  side.addEventListener("mouseenter", () => {
    if (!document.body.classList.contains("side-rail") || settling) return;
    peekTimer = setTimeout(() => document.body.classList.add("side-peek"), 140);
  });
  side.addEventListener("mouseleave", () => { clearTimeout(peekTimer); settling = false; document.body.classList.remove("side-peek"); });
  drawTabs();
}

// The sidebar: "full", or "rail" (icons only; pointing at it opens it wide over the page for a moment). Its icon
// switches between them. On a narrow screen it slides over the page instead, and closes after a pick.
let settling = false; // shrunk with the mouse on it: no peeking until it leaves
function setMode(mode, remember = true) {
  if (mode === "rail" && remember) settling = true;
  document.body.classList.remove("side-peek");
  document.body.classList.toggle("side-rail", mode === "rail");
  const t = document.querySelector("[data-side-toggle]");
  if (t) t.title = mode === "rail" ? "Keep the sidebar open" : "Shrink the sidebar to icons";
  if (remember && innerWidth >= 900) try { localStorage.setItem(HIDDEN, mode); } catch { /* this visit */ }
}

// Your goals, under the sections; the one you're in is marked.
async function drawGoals() {
  try { goals = await api("/topics"); } catch { /* keep the last list */ }
  const box = document.getElementById("side-goals");
  if (!box) return;
  box.innerHTML = goals.length ? goals.map((g) => `<a href="/goals/${g.id}" class="side-goal${here.startsWith(`/goals/${g.id}`) ? " active" : ""}"
      title="${esc(g.goal)}">${icon("folder", 16)}<span>${esc(g.goal)}</span></a>`).join("")
    : `<p class="side-none">Say what you want to understand, and Papers finds the papers.</p>`;
}

// The open papers, as tabs in the reader's top row ([data-open-tabs]); a page with the reader calls this after drawing.
export function drawTabs() {
  const on = (here.match(/^\/papers\/(\d+)/) || [])[1];
  document.querySelectorAll("[data-open-tabs]").forEach((box) => { box.innerHTML = tabs.map((t) => `<a class="tab${String(t.id) === on ? " active" : ""}" href="/papers/${t.id}/read" title="${esc(t.title)}">
      ${icon("document", 14)}<span>${esc(t.title)}</span>
      <button type="button" class="tab-x" data-tab-close="${t.id}" title="Close" aria-label="Close ${esc(t.title)}">${icon("close", 13)}</button></a>`).join(""); });
}

export function openTab(id, title) {
  const at = tabs.findIndex((t) => t.id === id);
  if (at >= 0) tabs[at].title = title;
  else tabs = [...tabs, { id, title }].slice(-8);
  keep();
  drawTabs();
}

function closeTab(id) {
  tabs = tabs.filter((t) => t.id !== id);
  keep();
  drawTabs();
  if (here.startsWith(`/papers/${id}`)) go(tabs.length ? `/papers/${tabs[tabs.length - 1].id}/read` : "/");
}

export function shellFor(path) {
  here = path;
  drawTabs();
  drawGoals();
  if (!/^\/papers\/\d+\/(read|guide)/.test(path)) libraryChatsInSidebar();
}

// Conversations, under your goals: the paper's while you read it (paper/reader.js gives them), your library's elsewhere.
let pickChat = null;
export function sideChats(label, items, onPick) {
  pickChat = onPick;
  const box = document.getElementById("side-chats");
  if (!box) return;
  document.getElementById("side-chats-label").textContent = label;
  box.closest(".side-chats").hidden = !items.length;
  box.innerHTML = items.slice(0, 12).map((c) => `<a href="#" class="side-chat${c.on ? " active" : ""}" data-chat="${esc(String(c.id))}" title="${esc(c.title)}">
    ${icon("history", 15)}<span>${esc(c.title)}</span></a>`).join("");
}
function libraryChatsInSidebar() { sideChats("Conversations", libraryChats(), (id) => openLibraryChat(id)); }
addEventListener("chats-changed", () => { if (!/^\/papers\/\d+\/(read|guide)/.test(here)) libraryChatsInSidebar(); });
document.addEventListener("click", (e) => {
  const a = e.target.closest?.(".side-chat");
  if (!a) return;
  e.preventDefault();
  pickChat?.(/^\d+$/.test(a.dataset.chat) ? Number(a.dataset.chat) : a.dataset.chat);
});
