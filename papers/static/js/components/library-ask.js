// Ask, from anywhere in the app: one bar floating at the bottom of every page (the reader has its own), resting as a
// short line until you come near it (components/ask-line.js). It knows where you are: on a paper it asks about that
// paper, on a goal about that goal's papers, elsewhere about your whole library; the context shows as a chip in the
// bar, and taking it off asks the whole library.
//
// Asking opens the conversation in a panel docked at the right, beside the page, which stays usable (you can go on
// browsing, and the bar's context follows the page). Its top bar: the conversation's title, which lists your other
// conversations; a new one; and closing it. Drag its left edge to make it wider. In
// the panel each answer starts with how much your papers cover it, then the answer with numbered citations; the
// search that found its passages is one folded line ("Searched your papers · 10 passages"). A citation shows its
// passage; the passage's title opens the paper with that passage marked (passage.js).
//
// Conversations are kept in this browser (the last 30).
//
//   initAskBar()                                      once, when the app starts
//   askContext({ label, paper_ids, kind })            a page says what it's about (main.js clears it on each page)
//   askBarFor(path)                                   shown on this page or not (main.js, on each page)
import { esc, go } from "../core.js";
import { icon } from "../icons.js";
import { renderAnswer } from "../chat/render.js";
import { streamEvents } from "../chat/stream.js";
import { createRail } from "../rail.js";
import { askLine } from "./ask-line.js";
import { openAtPassage } from "../passage.js";

const KEY = "papers.libraryChats", WIDE = "papers.libraryAskWidth", MAX = 30;
const newChat = () => ({ id: Date.now().toString(36), at: Date.now(), turns: [] });
const loadChats = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved?.list?.length) return saved;
    const older = JSON.parse(sessionStorage.getItem("papers.libraryAsk") || "[]"); // before conversations were kept
    const first = { ...newChat(), turns: older };
    return { current: first.id, list: [first] };
  } catch { const c = newChat(); return { current: c.id, list: [c] }; }
};
const titleOf = (chat) => chat.turns[0]?.q || "New conversation";
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
let bar = null;

export function askContext(ctx) { bar?.setContext(ctx); }
// For the sidebar: your library conversations (newest first), and opening one in the panel.
export function libraryChats() { return bar?.list() || []; }
export function openLibraryChat(id) { bar?.openChat(id); }
export function askBarFor(path) { bar?.show(!/^\/papers\/\d+\/(read|guide)/.test(path)); }

export function initAskBar() {
  if (bar) return bar;
  const chats = loadChats();
  let chat = chats.list.find((c) => c.id === chats.current) || chats.list[0];
  let turns = chat.turns; // [{ q, about, text, sources, note, coverage, error }]
  let running = null, rail = null, context = null, useContext = true, reopen = false;
  const wide = false; // the panel is always beside the page; its width is yours to drag
  try { const w = Number(localStorage.getItem(WIDE)); if (w > 300) document.documentElement.style.setProperty("--lib-ask-w", `${w}px`); } catch { /* the usual width */ }

  const save = () => {
    chat.turns = turns.slice(-20);
    chat.at = Date.now();
    chats.current = chat.id;
    chats.list = chats.list.filter((c) => c.turns.length || c === chat).slice(0, MAX);
    try { localStorage.setItem(KEY, JSON.stringify(chats)); } catch { /* kept for this visit */ }
  };

  const pill = document.createElement("form");
  pill.className = "lib-ask";
  pill.setAttribute("role", "search");
  const view = document.createElement("aside");
  view.className = "lib-ask-view";
  view.hidden = true;
  view.setAttribute("aria-label", "Asking your papers");
  view.innerHTML = `<div class="lib-ask-resize" title="Drag to resize" aria-hidden="true"></div><header class="lib-ask-bar">
      <div class="lib-ask-title-wrap">
        <button type="button" class="lib-ask-title" data-list aria-haspopup="true" aria-expanded="false">
          <span class="lib-ask-title-text"></span>${icon("down", 16)}</button>
        <div class="lib-ask-chats" role="menu" hidden></div>
      </div>
      <button type="button" class="lib-ask-tool" data-new title="New conversation" aria-label="New conversation">${icon("compose", 17)}</button>
      <button type="button" class="lib-ask-tool" data-close title="Close the panel (Esc)" aria-label="Close the panel">${icon("panel", 17)}</button>
    </header>
    <div class="lib-ask-scroll"><div class="lib-ask-wrap"><div class="lib-ask-thread"></div></div></div>
    <nav class="lib-ask-rail" aria-label="Your questions"></nav>`;
  document.body.append(view, pill);
  const scroller = view.querySelector(".lib-ask-scroll"), thread = view.querySelector(".lib-ask-thread");
  const menu = view.querySelector(".lib-ask-chats");
  // The bar's own buttons: the panel (open it any time, even before asking), and your conversations (switch here).
  pill.innerHTML = `<span class="lib-ask-lead"><button type="button" class="lib-ask-tool lib-ask-panel" data-panel
      title="Open the conversation panel" aria-label="Open the conversation panel">${icon("panel", 18)}</button></span><span class="lib-ask-ctx"></span>
    <input name="q" autocomplete="off" aria-label="Ask">
    <span class="lib-ask-extra"><button type="button" class="lib-ask-tool" data-pill-list title="Your conversations"
      aria-label="Your conversations" aria-haspopup="true">${icon("history", 18)}</button></span>
    <div class="lib-ask-chats is-up" role="menu" hidden></div>
    <button class="lib-ask-send" title="Ask (Enter)" aria-label="Ask">${icon("send", 17)}</button>`;
  const input = pill.querySelector("input");
  const pillMenu = pill.querySelector(".lib-ask-chats");
  const line = askLine(pill, { input, label: "Ask your library", key: "a" });

  const scoped = () => (useContext && context ? context : null);
  const drawPill = () => {
    const open = !view.hidden, ctx = scoped();
    pill.classList.toggle("is-over", open);
    pill.querySelector(".lib-ask-ctx").innerHTML = ctx
      ? `<span class="ask-ctx" title="Asking about ${esc(ctx.label)}">${esc(ctx.label.length > 28 ? ctx.label.slice(0, 26) + "…" : ctx.label)}
          <button type="button" data-ctx-off title="Ask the whole library instead" aria-label="Ask the whole library instead">${icon("close", 12)}</button></span>`
      : context ? `<button type="button" class="ask-ctx is-off" data-ctx-on title="Ask about ${esc(context.label)} only">+ ${esc(context.kind === "goal" ? "this goal" : context.kind === "papers" ? "both papers" : "this paper")}</button>` : "";
    input.placeholder = open && turns.length ? "Ask a follow-up…"
      : ctx?.kind === "paper" ? "Ask about this paper…" : ctx?.kind === "goal" ? "Ask about this goal's papers…"
        : ctx?.kind === "papers" ? "Ask about both papers…" : "Ask your whole library…";
    line.label(ctx?.kind === "paper" ? "Ask about this paper" : ctx?.kind === "goal" ? "Ask about this goal"
      : ctx?.kind === "papers" ? "Ask about both papers" : "Ask your library");
    const p = pill.querySelector("[data-panel]");
    p.classList.toggle("is-on", open);
    p.title = open ? "Close the conversation panel" : "Open the conversation panel";
  };
  const drawBar = () => {
    view.querySelector(".lib-ask-title-text").textContent = titleOf(chat);
    view.classList.toggle("is-wide", wide);
    document.body.classList.toggle("lib-ask-docked", !view.hidden && !wide);
    document.body.classList.toggle("lib-ask-open", !view.hidden && wide);
  };
  const drawMenu = (box = menu) => {
    box.innerHTML = `<p class="lib-ask-chats-head">Your conversations</p>${chats.list.filter((c) => c.turns.length).map((c) => `
      <div class="lib-ask-chat${c === chat ? " is-on" : ""}" role="menuitem">
        <button type="button" data-chat="${c.id}"><span>${esc(titleOf(c))}</span><small>${c.turns.length} question${c.turns.length === 1 ? "" : "s"} · ${ago(c.at)}</small></button>
        <button type="button" class="lib-ask-chat-x" data-forget="${c.id}" title="Delete this conversation" aria-label="Delete this conversation">${icon("trash", 14)}</button>
      </div>`).join("") || `<p class="faint lib-ask-chats-none">Nothing asked yet.</p>`}`;
  };
  const toggleMenu = (on = menu.hidden) => {
    if (on) drawMenu();
    menu.hidden = !on;
    view.querySelector("[data-list]").setAttribute("aria-expanded", String(on));
  };
  const togglePillMenu = (on = pillMenu.hidden) => {
    if (on) drawMenu(pillMenu);
    pillMenu.hidden = !on;
  };

  // How much of the question the passages answer (the model says so first): said before the answer, not buried in it.
  const COVERAGE = {
    partial: "Your papers answer only part of this. What's missing is said below.",
    none: "Your papers don't answer this. Nothing below is filled in from elsewhere.",
  };
  const cite = (t) => (all, n) => t.sources?.[n - 1]
    ? `<button type="button" class="src-cite" data-n="${n}" title="${esc(t.sources[n - 1].title)}${t.sources[n - 1].page ? `, page ${t.sources[n - 1].page}` : ""}">${n}</button>` : all;
  // The search, as one folded line; open, its passages as chips.
  const searched = (t) => {
    if (!t.sources?.length) return "";
    const papers = new Set(t.sources.map((s) => s.paper_id)).size;
    return `<details class="lib-step"${t.showSteps ? " open" : ""}>
      <summary>${icon("search", 14)} Searched your papers <span class="faint">· ${t.sources.length} passage${t.sources.length === 1 ? "" : "s"} from ${papers} paper${papers === 1 ? "" : "s"}</span>${icon("down", 14)}</summary>
      <div class="lib-srcs">${t.sources.map((s) => `<button type="button" class="lib-src" data-n="${s.n}" title="${esc(s.text.slice(0, 300))}">
        <span class="src-n">${s.n}</span><span class="lib-src-title">${esc(s.title.length > 38 ? s.title.slice(0, 36) + "…" : s.title)}</span>${s.page ? `<span class="lib-src-page">p. ${s.page}</span>` : ""}</button>`).join("")}</div>
    </details>`;
  };
  const turnHtml = (t, i) => `<section class="lib-turn" data-i="${i}">
      <h2 class="lib-q${t.q.length > 140 ? " is-wordy" : ""}">${esc(t.q)}${t.about ? `<span class="lib-q-about">${esc(t.about)}</span>` : ""}</h2>
      ${searched(t)}
      ${COVERAGE[t.coverage] && !t.error ? `<p class="lib-coverage is-${t.coverage}">${COVERAGE[t.coverage]}</p>` : ""}
      <div class="lib-a guide-doc answer answer-body">${t.error ? `<p class="error">${esc(t.error)}</p>`
        : t.text ? renderAnswer(t.text, { streaming: t.streaming }).replace(/\[(\d{1,2})\]/g, cite(t))
        : `<p class="faint lib-wait">${t.sources ? `Writing the answer from ${t.sources.length} passage${t.sources.length === 1 ? "" : "s"}…` : "Searching your papers…"}</p>`}</div>
      ${t.note ? `<p class="hint">${esc(t.note)}</p>` : ""}<div class="lib-src-open" hidden></div></section>`;

  const drawThread = () => {
    thread.innerHTML = turns.length ? turns.map(turnHtml).join("")
      : `<div class="lib-ask-empty"><p class="lib-ask-empty-title">Ask your library</p><p>Every answer cites the passages it comes from; one click opens the paper with the passage marked.</p></div>`;
    // The rail beside the answers, as in the reader's chat: a circle for each question, a line for each part of an answer.
    const items = () => [...thread.querySelectorAll(".lib-q, .lib-a h2, .lib-a h3")].map((el) => el.classList.contains("lib-q")
      ? { el, label: el.firstChild.textContent, kind: "question" } : { el, label: el.textContent.trim(), kind: "section" });
    rail?.destroy?.();
    view.querySelector(".lib-ask-rail").hidden = !turns.length;
    rail = turns.length ? createRail(view.querySelector(".lib-ask-rail"), scroller, { items }) : null;
    rail?.refresh();
  };
  const drawTurn = (i) => {
    const el = thread.querySelector(`.lib-turn[data-i="${i}"]`);
    if (el) el.outerHTML = turnHtml(turns[i], i);
    rail?.refresh();
  };

  // The box glides between the bottom of the page and the panel's foot (it's moved by CSS; this animates the move).
  const glide = (change) => {
    const from = pill.getBoundingClientRect();
    change();
    if (pill.hidden || !from.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = pill.getBoundingClientRect(), base = getComputedStyle(pill).transform;
    const end = base === "none" ? "" : base;
    pill.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) ${end}` }, { transform: end || "none" }],
      { duration: 420, easing: "cubic-bezier(.2, .8, .2, 1)" });
  };
  const open = () => glide(openNow);
  const openNow = () => {
    view.hidden = false;
    drawBar();
    drawThread();
    drawPill();
    requestAnimationFrame(() => thread.lastElementChild?.scrollIntoView({ block: "start" }));
    line.pin(true);
    input.focus();
  };
  const close = () => glide(closeNow);
  const closeNow = () => {
    running?.abort();
    toggleMenu(false);
    view.hidden = true;
    drawBar();
    line.pin(false);
    drawPill();
  };
  const forgetChat = (id) => {
    chats.list = chats.list.filter((c) => c.id !== id);
    if (chat.id === id) { chat = chats.list[0] || newChat(); if (!chats.list.length) chats.list.push(chat); turns = chat.turns; drawThread(); drawPill(); }
    save();
    drawBar();
  };
  const switchTo = (next) => {
    running?.abort();
    chat = next;
    turns = chat.turns;
    save();
    toggleMenu(false);
    drawBar();
    drawThread();
    drawPill();
    input.focus();
  };

  const ask = async (q) => {
    running?.abort();
    running = new AbortController();
    const ctx = scoped();
    const history = turns.filter((t) => t.text).slice(-3).map((t) => ({ q: t.q, a: t.text.slice(0, 1500) }));
    const t = { q, about: ctx ? ctx.label : "", text: "", sources: null, streaming: true };
    turns.push(t);
    const i = turns.length - 1;
    if (view.hidden) open(); else { drawThread(); drawBar(); }
    thread.querySelector(`.lib-turn[data-i="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    let frame = 0;
    try {
      await streamEvents("/library/ask", { question: q, history, paper_ids: ctx?.paper_ids?.length ? ctx.paper_ids : null }, (type, msg) => {
        if (type === "sources") { t.sources = msg.sources; t.note = msg.note; drawTurn(i); }
        if (type === "coverage") { t.coverage = msg.coverage; drawTurn(i); }
        if (type === "text") {
          t.text += msg.text;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => drawTurn(i));
        }
      }, { signal: running.signal });
    } catch (err) {
      if (err.name === "AbortError") return;
      t.error = err.message;
    }
    t.streaming = false;
    save();
    drawTurn(i);
    drawPill();
    dispatchEvent(new Event("chats-changed")); // the sidebar lists it
  };

  pill.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    ask(q);
  });
  pill.addEventListener("click", (e) => {
    if (!e.target.closest("[data-pill-list], .lib-ask-chats")) togglePillMenu(false);
    if (e.target.closest("[data-panel]")) return view.hidden ? open() : close();
    if (e.target.closest("[data-pill-list]")) return togglePillMenu();
    const pick = e.target.closest("[data-chat]");
    if (pick) { switchTo(chats.list.find((c) => c.id === pick.dataset.chat) || chat); togglePillMenu(false); if (view.hidden) open(); return; }
    const forget = e.target.closest("[data-forget]");
    if (forget) { forgetChat(forget.dataset.forget); return togglePillMenu(true); }
    if (e.target.closest("[data-ctx-off]")) { useContext = false; drawPill(); input.focus(); }
    if (e.target.closest("[data-ctx-on]")) { useContext = true; drawPill(); input.focus(); }
  });
  view.addEventListener("click", (e) => {
    if (!e.target.closest(".lib-ask-title-wrap")) toggleMenu(false);
    if (e.target.closest("[data-close]")) return close();
    if (e.target.closest("[data-list]")) return toggleMenu();
    if (e.target.closest("[data-new]")) return switchTo(chat.turns.length ? (chats.list.unshift(newChat()), chats.list[0]) : chat);

    const pick = e.target.closest("[data-chat]");
    if (pick) return switchTo(chats.list.find((c) => c.id === pick.dataset.chat) || chat);
    const forget = e.target.closest("[data-forget]");
    if (forget) { forgetChat(forget.dataset.forget); return toggleMenu(true); }
    const goTo = e.target.closest("[data-go]");
    if (goTo) {
      const turn = goTo.closest(".lib-turn"), src = turn && turns[turn.dataset.i]?.sources?.[goTo.closest(".lib-src-open")?.dataset.n - 1];
      return openAtPassage(go, goTo.dataset.go, goTo.dataset.page, src?.text);
    }
    const n = e.target.closest(".src-cite, .lib-src")?.dataset.n;
    if (!n) return;
    const turn = e.target.closest(".lib-turn"), t = turns[turn.dataset.i], s = t.sources[n - 1];
    const box = turn.querySelector(".lib-src-open");
    // A citation or a chip shows its passage under the answer; the passage's title opens the paper with it marked.
    if (box.dataset.n === n && !box.hidden) {
      box.hidden = true;
      turn.querySelectorAll(".lib-src, .src-cite").forEach((c) => c.classList.remove("is-on"));
      return;
    }
    turn.querySelectorAll(".lib-src, .src-cite").forEach((c) => c.classList.toggle("is-on", c.dataset.n === n));
    box.dataset.n = n;
    box.hidden = false;
    box.innerHTML = `<p class="lib-src-quote">“${esc(s.text)}”</p>
      <button type="button" class="link-button" data-go="${s.paper_id}" data-page="${s.page || ""}">Open ${esc(s.title)}${s.page ? `, page ${s.page}` : ""}, with this marked →</button>`;
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  // Drag the panel's left edge to make it wider or narrower (remembered).
  const grip = view.querySelector(".lib-ask-resize");
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add("lib-ask-resizing");
    const move = (m) => {
      const w = Math.min(Math.max(320, innerWidth - m.clientX), Math.round(innerWidth * 0.7));
      document.documentElement.style.setProperty("--lib-ask-w", `${w}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      document.body.classList.remove("lib-ask-resizing");
      try { localStorage.setItem(WIDE, String(view.offsetWidth)); } catch { /* this visit */ }
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up, { once: true });
  });
  view.addEventListener("toggle", (e) => { // remember an opened search line across redraws while streaming
    const d = e.target.closest?.(".lib-step");
    const turn = d?.closest(".lib-turn");
    if (turn) turns[turn.dataset.i].showSteps = d.open;
  }, true);
  // Words from your notes, to ask about (notes-doc.js "Ask in chat", on the notes page): they start the question.
  addEventListener("notes-ask-chat", (e) => {
    if (pill.hidden) return;
    const words = e.detail.text.replace(/\s+/g, " ").trim();
    input.value = `About "${words.length > 220 ? words.slice(0, 218) + "…" : words}" in my notes: `;
    line.open(true);
    input.setSelectionRange(input.value.length, input.value.length);
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pillMenu.hidden) return togglePillMenu(false);
    if (e.key !== "Escape" || view.hidden) return;
    if (!menu.hidden) return toggleMenu(false);
    close();
  });

  bar = {
    list: () => chats.list.filter((c) => c.turns.length).map((c) => ({ id: c.id, title: titleOf(c), sub: ago(c.at), on: c === chat && !view.hidden })),
    openChat(id) { const c = chats.list.find((x) => x.id === id); if (c) { switchTo(c); if (view.hidden) open(); } },
    setContext(ctx) { context = ctx || null; useContext = true; drawPill(); },
    // Hidden where the reader has its own Ask; open again when you come back, if it was open when you left.
    show(on) {
      pill.hidden = !on;
      if (!on && !view.hidden) { reopen = true; close(); }
      else if (on && reopen) { reopen = false; open(); }
    },
  };
  drawPill();
  return bar;
}
