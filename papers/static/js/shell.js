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

const TABS = "papers.tabs", HIDDEN = "papers.sidebar";
const SECTIONS = [["library", "/", "library", "Library"], ["goals", "/goals", "goal", "Goals"], ["recall", "/recall", "recall", "Recall"],
  ["map", "/map", "map", "Map"]];
let goals = [], tabs = [], here = "/";

const load = () => { try { return JSON.parse(localStorage.getItem(TABS) || "[]"); } catch { return []; } };
const keep = () => { try { localStorage.setItem(TABS, JSON.stringify(tabs)); } catch { /* this visit */ } };

export function initShell() {
  tabs = load();
  const side = document.getElementById("sidebar");
  side.innerHTML = `<div class="side-top"><a href="/" class="wordmark">Papers</a>
      <button type="button" class="side-btn" data-side-hide title="Hide the sidebar" aria-label="Hide the sidebar">${icon("panel-left", 18)}</button></div>
    <nav class="side-nav" aria-label="Sections">${SECTIONS.map(([key, href, ico, label]) =>
      `<a href="${href}" data-nav="${key}">${icon(ico, 18)}<span>${label}</span></a>`).join("")}</nav>
    <div class="side-group"><div class="side-label"><span>Your goals</span>
      <a href="/goals" class="side-btn small" title="New goal" aria-label="New goal">${icon("plus", 15)}</a></div>
      <div class="side-goals" id="side-goals"></div></div>
    <div class="side-bottom"><a href="/settings" data-nav="settings">${icon("settings", 18)}<span>Settings</span></a></div>`;
  const theme = document.querySelector(".theme-switch");
  if (theme) side.querySelector(".side-bottom").append(theme);
  const top = document.getElementById("topbar");
  top.insertAdjacentHTML("afterbegin", `<button type="button" class="side-btn side-show" data-side-show title="Show the sidebar"
    aria-label="Show the sidebar">${icon("panel-left", 18)}</button>`);
  let hidden = false;
  try { hidden = localStorage.getItem(HIDDEN) === "hidden"; } catch { /* shown */ }
  document.body.classList.toggle("side-hidden", hidden);
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-side-hide]")) setHidden(true);
    else if (e.target.closest("[data-side-show]")) setHidden(false);
    else if (innerWidth < 900 && e.target.closest(".sidebar a")) document.body.classList.add("side-hidden"); // narrow: close after a pick
    const x = e.target.closest("[data-tab-close]");
    if (x) { e.preventDefault(); closeTab(Number(x.dataset.tabClose)); }
  });
  if (innerWidth < 900) document.body.classList.add("side-hidden");
  drawTabs();
}

function setHidden(on) {
  document.body.classList.toggle("side-hidden", on);
  if (innerWidth >= 900) try { localStorage.setItem(HIDDEN, on ? "hidden" : "shown"); } catch { /* this visit */ }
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
}
