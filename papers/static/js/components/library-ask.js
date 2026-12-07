// Ask your whole library, from anywhere it makes sense (the Library, Recall): a box floating at the bottom of the page;
// asking opens a view over the page that reads like the guide: each question a title on the right, its answer in the
// guide's type with numbered citations, the passages it used as small chips (one opens the paper at that page), a rail
// of questions, and the same box to ask a follow-up. Closing keeps the conversation for this visit; + starts a new one.
//
//   mountLibraryAsk(app, { placeholder })   adds the box to the page (it goes when the page is drawn again)
import { esc, go } from "../core.js";
import { icon } from "../icons.js";
import { renderAnswer } from "../chat/render.js";
import { streamEvents } from "../chat/stream.js";
import { createRail } from "../rail.js";
import { askLine } from "./ask-line.js";

const KEY = "papers.libraryAsk";
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch { return []; } };
const store = (turns) => { try { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-20))); } catch { /* fine */ } };

export function mountLibraryAsk(root, { placeholder = "Ask your whole library…" } = {}) {
  let turns = load(); // [{ q, text, sources, error }]
  let running = null, rail = null;

  const pill = document.createElement("form");
  pill.className = "lib-ask";
  pill.setAttribute("role", "search");
  const view = document.createElement("div");
  view.className = "lib-ask-view";
  view.hidden = true;
  view.innerHTML = `<div class="lib-ask-scroll"><div class="lib-ask-wrap">
      <div class="lib-ask-head"><span class="lib-ask-kicker">${icon("library", 15)} Your library</span>
        <button type="button" class="lib-ask-close" data-close title="Close (Esc)" aria-label="Close">${icon("close", 18)}</button></div>
      <div class="lib-ask-thread"></div></div></div><nav class="lib-ask-rail" aria-label="Your questions"></nav>`;
  root.append(view, pill);
  const scroller = view.querySelector(".lib-ask-scroll"), thread = view.querySelector(".lib-ask-thread");

  // The box's parts are made once and updated in place (what you're typing, and the line it folds into, stay).
  pill.innerHTML = `<span class="lib-ask-lead"></span>
    <input name="q" autocomplete="off" aria-label="Ask your library">
    <span class="lib-ask-extra"></span>
    <button class="lib-ask-send" title="Ask (Enter)" aria-label="Ask">${icon("send", 17)}</button>`;
  const line = askLine(pill, { input: pill.querySelector("input"), label: "Ask your library", key: "k" });
  const drawPill = () => {
    const open = !view.hidden;
    pill.classList.toggle("is-over", open);
    pill.querySelector(".lib-ask-lead").innerHTML = open && turns.length
      ? `<button type="button" class="lib-ask-new" data-new title="New conversation" aria-label="New conversation">+</button>`
      : `<span class="lib-ask-icon">${icon("search", 17)}</span>`;
    pill.querySelector("input").placeholder = open && turns.length ? "Ask a follow-up…" : placeholder;
    pill.querySelector(".lib-ask-extra").innerHTML = !open && turns.length
      ? `<button type="button" class="lib-ask-resume" data-open>${turns.length} question${turns.length === 1 ? "" : "s"}</button>` : "";
  };

  const cite = (t) => (all, n) => t.sources?.[n - 1]
    ? `<button type="button" class="src-cite" data-n="${n}" title="${esc(t.sources[n - 1].title)}${t.sources[n - 1].page ? `, page ${t.sources[n - 1].page}` : ""}">${n}</button>` : all;
  const sourceChips = (t) => t.sources?.length ? `<div class="lib-srcs"><span class="lib-srcs-label">From your papers</span>
      ${t.sources.map((s) => `<button type="button" class="lib-src" data-n="${s.n}" data-paper="${s.paper_id}" data-page="${s.page || ""}" title="${esc(s.text.slice(0, 300))}">
        <span class="src-n">${s.n}</span><span class="lib-src-title">${esc(s.title.length > 38 ? s.title.slice(0, 36) + "…" : s.title)}</span>${s.page ? `<span class="lib-src-page">p. ${s.page}</span>` : ""}</button>`).join("")}</div>
      <div class="lib-src-open" hidden></div>` : "";
  const turnHtml = (t, i) => `<section class="lib-turn" data-i="${i}">
      <h2 class="lib-q${t.q.length > 140 ? " is-wordy" : ""}">${esc(t.q)}</h2>
      <div class="lib-a guide-doc answer answer-body">${t.error ? `<p class="error">${esc(t.error)}</p>`
        : t.text ? renderAnswer(t.text, { streaming: t.streaming }).replace(/\[(\d{1,2})\]/g, cite(t))
        : `<p class="faint lib-wait">${t.sources ? `Writing the answer from ${t.sources.length} passage${t.sources.length === 1 ? "" : "s"}…` : "Finding the passages in your papers…"}</p>`}</div>
      ${t.note ? `<p class="hint">${esc(t.note)}</p>` : ""}${sourceChips(t)}</section>`;

  const drawThread = () => {
    thread.innerHTML = turns.map(turnHtml).join("");
    const items = [...thread.querySelectorAll(".lib-q")].map((el) => ({ el, label: el.textContent, kind: "question" }));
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
    pill.querySelector("input").focus();
  };
  const close = () => {
    running?.abort();
    view.hidden = true;
    document.body.classList.remove("lib-ask-open");
    drawPill();
  };

  const ask = async (q) => {
    running?.abort();
    running = new AbortController();
    const history = turns.filter((t) => t.text).slice(-3).map((t) => ({ q: t.q, a: t.text.slice(0, 1500) }));
    const t = { q, text: "", sources: null, streaming: true };
    turns.push(t);
    const i = turns.length - 1;
    if (view.hidden) open(); else { thread.insertAdjacentHTML("beforeend", turnHtml(t, i)); drawThread(); }
    thread.querySelector(`.lib-turn[data-i="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    let frame = 0;
    try {
      await streamEvents("/library/ask", { question: q, history }, (type, msg) => {
        if (type === "sources") { t.sources = msg.sources; t.note = msg.note; drawTurn(i); }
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
    const q = pill.querySelector("input").value.trim();
    if (!q) return;
    pill.querySelector("input").value = "";
    ask(q);
  });
  pill.addEventListener("click", (e) => {
    if (e.target.closest("[data-open]")) open();
    if (e.target.closest("[data-new]")) { running?.abort(); turns = []; store(turns); drawThread(); drawPill(); pill.querySelector("input").focus(); }
  });
  view.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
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
  view.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    try { if (b.dataset.page) sessionStorage.setItem(`papers.page.${b.dataset.go}`, b.dataset.page); } catch { /* opens where you were */ }
    close();
    go(`/papers/${b.dataset.go}/read`);
  });
  const onKey = (e) => { if (e.key === "Escape" && !view.hidden) close(); };
  addEventListener("keydown", onKey);
  const leave = () => { document.body.classList.remove("lib-ask-open"); removeEventListener("keydown", onKey); removeEventListener("route", leave); line.stop(); };
  addEventListener("route", leave);
  drawPill();
}
