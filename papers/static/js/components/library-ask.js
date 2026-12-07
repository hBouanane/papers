// Ask, from anywhere in the app: one bar floating at the bottom of every page (the reader has its own), resting as a
// short line until you come near it (components/ask-line.js). It knows where you are: on a paper it asks about that
// paper, on a goal about that goal's papers, elsewhere about your whole library; the context shows as a chip in the
// bar, and taking it off asks the whole library. Asking opens a view over the page that reads like the guide: each
// question a title on the right (with what it was about), its answer in the guide's type with numbered citations, the
// passages as chips (one opens the paper at that page), a rail of questions, and the bar for a follow-up. Closing keeps
// the conversation for this visit; the new-conversation button starts again.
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

const KEY = "papers.libraryAsk";
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch { return []; } };
const store = (turns) => { try { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-20))); } catch { /* fine */ } };
let bar = null;

export function askContext(ctx) { bar?.setContext(ctx); }
export function askBarFor(path) { bar?.show(!/^\/papers\/\d+\/(read|guide)/.test(path)); }

export function initAskBar() {
  if (bar) return bar;
  let turns = load(); // [{ q, about, text, sources, note, error }]
  let running = null, rail = null, context = null, useContext = true;

  const pill = document.createElement("form");
  pill.className = "lib-ask";
  pill.setAttribute("role", "search");
  const view = document.createElement("div");
  view.className = "lib-ask-view";
  view.hidden = true;
  view.innerHTML = `<div class="lib-ask-scroll"><div class="lib-ask-wrap">
      <div class="lib-ask-head"><span class="lib-ask-kicker">${icon("library", 15)} Asking your papers</span>
        <button type="button" class="lib-ask-close" data-close title="Close (Esc)" aria-label="Close">${icon("close", 18)}</button></div>
      <div class="lib-ask-thread"></div></div></div><nav class="lib-ask-rail" aria-label="Your questions"></nav>`;
  document.body.append(view, pill);
  const scroller = view.querySelector(".lib-ask-scroll"), thread = view.querySelector(".lib-ask-thread");
  pill.innerHTML = `<span class="lib-ask-lead"></span><span class="lib-ask-ctx"></span>
    <input name="q" autocomplete="off" aria-label="Ask">
    <span class="lib-ask-extra"></span>
    <button class="lib-ask-send" title="Ask (Enter)" aria-label="Ask">${icon("send", 17)}</button>`;
  const input = pill.querySelector("input");
  const line = askLine(pill, { input, label: "Ask your library", key: "a" });

  const scoped = () => (useContext && context ? context : null);
  const drawPill = () => {
    const open = !view.hidden, ctx = scoped();
    pill.classList.toggle("is-over", open);
    pill.querySelector(".lib-ask-lead").innerHTML = open && turns.length
      ? `<button type="button" class="lib-ask-new" data-new title="New conversation" aria-label="New conversation">${icon("compose", 17)}</button>`
      : `<span class="lib-ask-icon">${icon("search", 17)}</span>`;
    pill.querySelector(".lib-ask-ctx").innerHTML = ctx
      ? `<span class="ask-ctx" title="Asking about ${esc(ctx.label)}">${esc(ctx.label.length > 28 ? ctx.label.slice(0, 26) + "…" : ctx.label)}
          <button type="button" data-ctx-off title="Ask the whole library instead" aria-label="Ask the whole library instead">${icon("close", 12)}</button></span>`
      : context ? `<button type="button" class="ask-ctx is-off" data-ctx-on title="Ask about ${esc(context.label)} only">+ ${esc(context.kind === "goal" ? "this goal" : "this paper")}</button>` : "";
    input.placeholder = open && turns.length ? "Ask a follow-up…"
      : ctx?.kind === "paper" ? "Ask about this paper…" : ctx?.kind === "goal" ? "Ask about this goal's papers…" : "Ask your whole library…";
    line.label(ctx?.kind === "paper" ? "Ask about this paper" : ctx?.kind === "goal" ? "Ask about this goal" : "Ask your library");
    pill.querySelector(".lib-ask-extra").innerHTML = !open && turns.length
      ? `<button type="button" class="lib-ask-resume" data-open>${turns.length} question${turns.length === 1 ? "" : "s"}</button>` : "";
  };

  // How much of the question the passages answer (the model says so first): said before the answer, not buried in it.
  const COVERAGE = {
    partial: "Your papers answer only part of this. What's missing is said below.",
    none: "Your papers don't answer this. Nothing below is filled in from elsewhere.",
  };
  const cite = (t) => (all, n) => t.sources?.[n - 1]
    ? `<button type="button" class="src-cite" data-n="${n}" title="${esc(t.sources[n - 1].title)}${t.sources[n - 1].page ? `, page ${t.sources[n - 1].page}` : ""}">${n}</button>` : all;
  const sourceChips = (t) => t.sources?.length ? `<div class="lib-srcs"><span class="lib-srcs-label">From your papers</span>
      ${t.sources.map((s) => `<button type="button" class="lib-src" data-n="${s.n}" title="${esc(s.text.slice(0, 300))}">
        <span class="src-n">${s.n}</span><span class="lib-src-title">${esc(s.title.length > 38 ? s.title.slice(0, 36) + "…" : s.title)}</span>${s.page ? `<span class="lib-src-page">p. ${s.page}</span>` : ""}</button>`).join("")}</div>
      <div class="lib-src-open" hidden></div>` : "";
  const turnHtml = (t, i) => `<section class="lib-turn" data-i="${i}">
      <h2 class="lib-q${t.q.length > 140 ? " is-wordy" : ""}">${esc(t.q)}${t.about ? `<span class="lib-q-about">${esc(t.about)}</span>` : ""}</h2>
      ${COVERAGE[t.coverage] && !t.error ? `<p class="lib-coverage is-${t.coverage}">${COVERAGE[t.coverage]}</p>` : ""}
      <div class="lib-a guide-doc answer answer-body">${t.error ? `<p class="error">${esc(t.error)}</p>`
        : t.text ? renderAnswer(t.text, { streaming: t.streaming }).replace(/\[(\d{1,2})\]/g, cite(t))
        : `<p class="faint lib-wait">${t.sources ? `Writing the answer from ${t.sources.length} passage${t.sources.length === 1 ? "" : "s"}…` : "Finding the passages…"}</p>`}</div>
      ${t.note ? `<p class="hint">${esc(t.note)}</p>` : ""}${sourceChips(t)}</section>`;

  const drawThread = () => {
    thread.innerHTML = turns.map(turnHtml).join("");
    const items = [...thread.querySelectorAll(".lib-q")].map((el) => ({ el, label: el.firstChild.textContent, kind: "question" }));
    rail?.destroy?.();
    rail = items.length > 1 ? createRail(view.querySelector(".lib-ask-rail"), scroller, { items }) : null;
  };
  const drawTurn = (i) => {
    const el = thread.querySelector(`.lib-turn[data-i="${i}"]`);
    if (el) el.outerHTML = turnHtml(turns[i], i);
  };

  const open = () => {
    view.hidden = false;
    document.body.classList.add("lib-ask-open");
    drawThread();
    drawPill();
    requestAnimationFrame(() => thread.lastElementChild?.scrollIntoView({ block: "start" }));
    line.pin(true);
    input.focus();
  };
  const close = () => {
    running?.abort();
    view.hidden = true;
    document.body.classList.remove("lib-ask-open");
    line.pin(false);
    drawPill();
  };

  const ask = async (q) => {
    running?.abort();
    running = new AbortController();
    const ctx = scoped();
    const history = turns.filter((t) => t.text).slice(-3).map((t) => ({ q: t.q, a: t.text.slice(0, 1500) }));
    const t = { q, about: ctx ? ctx.label : "", text: "", sources: null, streaming: true };
    turns.push(t);
    const i = turns.length - 1;
    if (view.hidden) open(); else { thread.insertAdjacentHTML("beforeend", turnHtml(t, i)); drawThread(); }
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
    store(turns);
    drawTurn(i);
    drawPill();
  };

  pill.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    ask(q);
  });
  pill.addEventListener("click", (e) => {
    if (e.target.closest("[data-open]")) open();
    if (e.target.closest("[data-ctx-off]")) { useContext = false; drawPill(); input.focus(); }
    if (e.target.closest("[data-ctx-on]")) { useContext = true; drawPill(); input.focus(); }
    if (e.target.closest("[data-new]")) { running?.abort(); turns = []; store(turns); drawThread(); drawPill(); input.focus(); }
  });
  view.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    const goTo = e.target.closest("[data-go]");
    if (goTo) {
      const turn = goTo.closest(".lib-turn"), src = turn && turns[turn.dataset.i]?.sources?.[goTo.closest(".lib-src-open")?.dataset.n - 1];
      close();
      return openAtPassage(go, goTo.dataset.go, goTo.dataset.page, src?.text);
    }
    const n = e.target.closest(".src-cite, .lib-src")?.dataset.n;
    if (!n) return;
    const turn = e.target.closest(".lib-turn"), t = turns[turn.dataset.i], s = t.sources[n - 1];
    const box = turn.querySelector(".lib-src-open");
    // A citation or a chip shows its passage under the answer; the passage's title opens the paper at that page.
    if (box.dataset.n === n && !box.hidden && e.target.closest(".lib-src")) { box.hidden = true; return; }
    turn.querySelectorAll(".lib-src").forEach((c) => c.classList.toggle("is-on", c.dataset.n === n));
    box.dataset.n = n;
    box.hidden = false;
    box.innerHTML = `<p class="lib-src-quote">“${esc(s.text)}”</p>
      <button type="button" class="link-button" data-go="${s.paper_id}" data-page="${s.page || ""}">${esc(s.title)}${s.page ? `, page ${s.page}` : ""} →</button>`;
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !view.hidden) close(); });

  bar = {
    setContext(ctx) { context = ctx || null; useContext = true; drawPill(); },
    show(on) {
      pill.hidden = !on;
      if (!on && !view.hidden) close();
    },
  };
  drawPill();
  return bar;
}
