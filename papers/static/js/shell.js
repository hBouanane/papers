// The app's frame: a sidebar on the left, a top bar over the page with where you are (core.js setBar), and in the
// reader a tab for each paper you have open. The ask panel docks on the right (components/library-ask.js).
//
// The sidebar is a map of what you're reading, not a list of chats:
//   - search ("Find a paper or ask…", Ctrl K / ⌘K): one box for papers, goals, Recall and actions (components/command-search.js)
//   - Home, Recall, Map
//   - Reading now: the papers you're in the middle of, each with its progress ring
//   - Goals: each goal opens to its papers in reading order (read, reading, and the next one marked)
//   - at the foot: today's reading against your daily goal, Settings and the theme
// Conversations live with what they're about: a paper's in its Ask panel, the library's in the ask panel's history.
// The sidebar shrinks to icons (pointing at it opens it wide for a moment); on a narrow screen it slides over the page.
//
//   initShell()            once, when the app starts
//   drawTabs()             the reader, once its bar is drawn
//   shellFor(path)         on each page: the current section, goal, paper and tab
//   openTab(id, title)     a paper page says it's open (paper/overview.js, paper/reader.js)
import { api, esc, go } from "./core.js";
import { icon } from "./icons.js";
import { openCommandSearch } from "./components/command-search.js";
import { openPaperFinder } from "./components/paper-finder.js";
import { THEMES, currentTheme, setTheme } from "./theme.js";

const TABS = "papers.tabs", HIDDEN = "papers.sidebar", OPEN_GOALS = "papers.sidebar.goals";
const SECTIONS = [["library", "/", "home", "Home"], ["recall", "/recall", "recall", "Recall"], ["map", "/map", "map", "Map"]];
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
let goals = [], papers = [], tabs = [], here = "/";
const order = new Map(); // goal id -> its papers' ids in reading order (asked when the goal is opened)
let openGoals = new Set();

const load = () => { try { return JSON.parse(localStorage.getItem(TABS) || "[]"); } catch { return []; } };
const keep = () => { try { localStorage.setItem(TABS, JSON.stringify(tabs)); } catch { /* this visit */ } };
const keepOpenGoals = () => { try { localStorage.setItem(OPEN_GOALS, JSON.stringify([...openGoals])); } catch { /* this visit */ } };

// A small ring for how far along something is (a paper read, today's minutes against the goal).
const ring = (part, size = 16) => {
  const r = (size - 3) / 2, c = 2 * Math.PI * r;
  return `<svg class="side-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="side-ring-track"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="side-ring-fill" stroke-dasharray="${c}"
      stroke-dashoffset="${c * (1 - Math.max(0, Math.min(1, part || 0)))}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
};

export function initShell() {
  tabs = load();
  try { openGoals = new Set(JSON.parse(localStorage.getItem(OPEN_GOALS) || "[]")); } catch { /* none open */ }
  const side = document.getElementById("sidebar");
  side.innerHTML = `<div class="side-top">
      <button type="button" class="side-btn side-toggle" data-side-toggle aria-label="Shrink the sidebar to icons">${icon("panel-left", 18)}</button>
      <a href="/" class="wordmark">Papers</a></div>
    <button type="button" class="side-search" data-side-search title="Find a paper or ask (${MAC ? "⌘K" : "Ctrl K"})">
      ${icon("search", 16)}<span>Search</span><kbd>${MAC ? "⌘K" : "Ctrl K"}</kbd></button>
    <nav class="side-nav" aria-label="Sections">${SECTIONS.map(([key, href, ico, label]) =>
      `<a href="${href}" data-nav="${key}" title="${label}">${icon(ico, 18)}<span>${label}</span></a>`).join("")}</nav>
    <section class="side-group" id="side-reading-group" hidden><h2 class="side-label"><span>Reading now</span></h2>
      <div class="side-list" id="side-reading"></div></section>
    <section class="side-group side-goals-group">
      <div class="side-goals-head"><a href="/goals" data-nav="goals" title="Goals">${icon("goal", 18)}<span>Goals</span></a>
        <a href="/goals" class="side-btn small side-goals-add" title="New goal" aria-label="New goal">${icon("plus", 15)}</a></div>
      <div class="side-list" id="side-goals"></div></section>
    <div class="side-bottom">
      <a href="/" class="side-item side-today" id="side-today" hidden></a>
      <div class="side-bottom-row">
        <a href="/settings" data-nav="settings" class="side-item" title="Settings">${icon("settings", 18)}<span>Settings</span></a>
        <span class="side-bottom-tools"></span></div>
      <button type="button" class="side-item side-theme-step" data-theme-step title="Theme: light, dim or dark (click for the next)"></button></div>`;
  const theme = document.querySelector(".theme-switch");
  if (theme) side.querySelector(".side-bottom-tools").append(theme);
  // In the icons-only sidebar the switch has no room: one button there steps through the themes.
  const step = side.querySelector("[data-theme-step]");
  const drawStep = () => {
    const t = currentTheme();
    step.innerHTML = `${icon(t === "light" ? "sun" : "moon", 18)}<span>${t[0].toUpperCase()}${t.slice(1)}</span>`;
    step.setAttribute("aria-label", `Theme: ${t}. Click for the next one`);
  };
  drawStep();
  document.addEventListener("theme-changed", drawStep);
  step.addEventListener("click", (e) => setTheme(THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length], [e.clientX, e.clientY]));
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
    if (e.target.closest("[data-side-search]")) openCommandSearch({ papers, goals });
    const fold = e.target.closest("[data-fold]");
    if (fold) { e.preventDefault(); toggleGoal(fold.dataset.fold === "loose" ? 0 : Number(fold.dataset.fold)); }
    const add = e.target.closest(".reader-tabs .reader-tab-add"); // + after the reader's tabs (a split's sides have their own)
    if (add) openPaperFinder(add, { openIds: tabs.map((t) => t.id) });
    const x = e.target.closest("[data-tab-close]");
    if (x) { e.preventDefault(); closeTab(Number(x.dataset.tabClose)); }

  });
  // Ctrl K (⌘K on a Mac), anywhere, even while typing: the search.
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openCommandSearch({ papers, goals });
    }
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

// The paper or goal on screen, from the address.
const paperHere = () => Number((here.match(/^\/papers\/(\d+)/) || [])[1]) || null;
const goalHere = () => Number((here.match(/^\/goals\/(\d+)/) || [])[1]) || null;

// Everything the sidebar shows, asked again on each page (it's all on this computer, so it's quick).
async function drawSidebar() {
  try { [goals, papers] = await Promise.all([api("/topics"), api("/papers")]); } catch { /* keep the last lists */ }
  // The goal you're in (or the one the open paper belongs to) is opened, so you can see where you are.
  const inGoal = goalHere() || papers.find((p) => p.id === paperHere())?.topic_ids?.[0];
  if (inGoal && !openGoals.has(inGoal)) { openGoals.add(inGoal); keepOpenGoals(); }
  await Promise.all([...openGoals].filter((g) => goals.some((x) => x.id === g)).map(fetchOrder));
  drawReading();
  drawGoals();
  drawToday();
}
addEventListener("goal-changed", () => drawToday()); // the goal changed, or a paper was finished

const fetchOrder = async (goalId) => {
  try { order.set(goalId, (await api(`/papers?topic_id=${goalId}`)).map((p) => p.id)); } catch { /* the order we have */ }
};

// Reading now: the papers you're in the middle of, the last touched first (three at most).
function drawReading() {
  const box = document.getElementById("side-reading");
  if (!box) return;
  const now = papers.filter((p) => !p.archived && p.status === "reading")
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 3);
  box.closest("section").hidden = !now.length;
  box.innerHTML = now.map((p) => `<a href="/papers/${p.id}/read" class="side-item${p.id === paperHere() ? " active" : ""}" title="${esc(p.title)}">
      ${ring(p.progress)}<span>${esc(p.title)}</span></a>`).join("");
}

// Goals, each opening to its papers in reading order. A dot says where each paper stands: read, reading, or next up.
function drawGoals() {
  const box = document.getElementById("side-goals");
  if (!box) return;
  const byId = new Map(papers.map((p) => [p.id, p]));
  const inGoal = (g) => papers.filter((p) => !p.archived && (p.topic_ids || []).includes(g.id));
  const loose = papers.filter((p) => !p.archived && !(p.topic_ids || []).length);
  box.innerHTML = goals.map((g) => {
    const mine = inGoal(g), read = mine.filter((p) => p.status === "read").length, open = openGoals.has(g.id);
    const ids = (order.get(g.id) || mine.map((p) => p.id)).filter((id) => byId.has(id) && !byId.get(id).archived);
    const next = ids.find((id) => byId.get(id).status !== "read");
    const rows = ids.map((id) => {
      const p = byId.get(id), state = p.status === "read" ? "read" : id === next ? "next" : p.status === "reading" ? "reading" : "new";
      return `<a href="/papers/${id}/read" class="side-item side-paper${id === paperHere() ? " active" : ""}" title="${esc(p.title)}">
        <i class="side-dot is-${state}" aria-label="${{ read: "Read", next: "Next up", reading: "Reading", new: "To read" }[state]}"></i><span>${esc(p.title)}</span></a>`;
    }).join("");
    return `<div class="side-goal${open ? " is-open" : ""}">
        <div class="side-goal-row">
          <button type="button" class="side-fold" data-fold="${g.id}" aria-expanded="${open}" aria-label="${open ? "Close" : "Open"} ${esc(g.goal)}">${icon("right", 14)}</button>
          <a href="/goals/${g.id}" class="side-item${goalHere() === g.id ? " active" : ""}" title="${esc(g.goal)}: ${read} of ${mine.length} read">
            ${ring(mine.length ? read / mine.length : 0)}<span>${esc(g.goal)}</span><small class="side-count num">${read}/${mine.length}</small></a></div>
        ${open ? `<div class="side-papers">${rows || `<p class="side-none">No papers yet.</p>`}</div>` : ""}</div>`;
  }).join("") + (loose.length ? looseGroup(loose) : "")
    + (goals.length ? "" : `<p class="side-none">Say what you want to understand, and Papers finds the papers.</p>`);
}

// The papers in no goal, as a group like a goal's: it opens to them, right here (0 stands for it among the open goals).
function looseGroup(loose) {
  const open = openGoals.has(0);
  const rows = loose.map((p) => `<a href="/papers/${p.id}/read" class="side-item side-paper${p.id === paperHere() ? " active" : ""}" title="${esc(p.title)}">
      <i class="side-dot is-${p.status === "read" ? "read" : p.status === "reading" ? "reading" : "new"}" aria-hidden="true"></i><span>${esc(p.title)}</span></a>`).join("");
  return `<div class="side-goal side-loose${open ? " is-open" : ""}">
      <div class="side-goal-row">
        <button type="button" class="side-fold" data-fold="loose" aria-expanded="${open}" aria-label="${open ? "Close" : "Open"} the papers in no goal">${icon("right", 14)}</button>
        <button type="button" class="side-item" data-fold="loose" title="Papers you haven't put in a goal">${icon("document", 16)}<span>Not in a goal</span><small class="side-count num">${loose.length}</small></button></div>
      ${open ? `<div class="side-papers">${rows}</div>` : ""}</div>`;
}

async function toggleGoal(id) {
  if (openGoals.has(id)) openGoals.delete(id);
  else { openGoals.add(id); if (id && !order.has(id)) await fetchOrder(id); }
  keepOpenGoals();
  drawGoals();
}

// At the foot: today's reading against your daily goal, and the days in a row (a click opens the Library, where you
// can change the goal).
async function drawToday() {
  const box = document.getElementById("side-today");
  if (!box) return;
  const s = await api("/streak").catch(() => null);
  box.hidden = !s?.goal;
  if (!s?.goal) return;
  box.classList.toggle("is-met", !!s.met_today);
  const unit = s.unit === "papers" ? (s.goal === 1 ? "paper" : "papers") : "min";
  box.title = `${s.met_today ? "Today's goal reached" : `${Math.max(0, s.goal - s.today)} ${unit} to go today`}${s.streak ? ` · ${s.streak} day${s.streak === 1 ? "" : "s"} in a row` : ""}`;
  box.innerHTML = `${ring(s.today / s.goal)}<span><span class="num">${s.today}/${s.goal}</span> ${unit} today</span>`;
}

// The open papers, as tabs in the reader's top row ([data-open-tabs]); a page with the reader calls this after drawing.
export function drawTabs() {
  const on = (here.match(/^\/papers\/(\d+)/) || [])[1];
  document.querySelectorAll("[data-open-tabs]").forEach((box) => { box.innerHTML = tabs.map((t) => `<a class="tab${String(t.id) === on ? " active" : ""}" href="/papers/${t.id}/read" title="${esc(t.title)}" draggable="false">
      ${icon("document", 14)}<span>${esc(t.title)}</span>
      <button type="button" class="tab-x" data-tab-close="${t.id}" title="Close" aria-label="Close ${esc(t.title)}">${icon("close", 13)}</button></a>`).join(""); });
}

// The reader's tabs (split.js moves them between the two sides of a split).
export const tabsList = () => tabs.map((t) => ({ ...t }));
export function setTabs(list) { tabs = list.slice(-8); keep(); drawTabs(); }

export function openTab(id, title) {
  // a reader in a side of a split (split.js) has its tabs over there
  if (document.body.classList.contains("is-beside") && parent !== window) { parent.__splitOpened?.(window, id, title); return; }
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
  drawSidebar();
}
