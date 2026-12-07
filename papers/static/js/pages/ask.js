// Ask your whole library (papers/rag/): one question, an answer written from your papers' own passages, each claim
// with its source ([2] → the paper and the page, which opens the reader there).
import { app, esc, go } from "../core.js";
import { icon } from "../icons.js";
import { renderAnswer } from "../chat/render.js";
import { streamEvents } from "../chat/stream.js";

const RECENT = "papers.ask.recent";
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || "[]"); } catch { return []; } };
const remember = (q) => { try { localStorage.setItem(RECENT, JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 5))); } catch { /* fine */ } };

export async function askPage(stale) {
  const status = await fetch("/api/library/index").then((r) => r.json()).catch(() => null);
  if (stale()) return;
  const how = !status ? "" : status.meaning
    ? `${status.indexed} of ${status.papers} papers · by meaning and keywords`
    : `${status.indexed} of ${status.papers} papers · by keywords · <a href="/settings#library-search">search by meaning too</a>`;
  app.innerHTML = `<div class="container page ask-page">
    <div class="ask-hero">
      <h1 class="page-title">Ask your library</h1>
      <p class="lede">An answer from your own papers, with the page each part comes from.</p>
      <form class="ask-box" id="ask-form">
        ${icon("search", 18)}
        <input id="ask-q" autocomplete="off" placeholder="What do my papers say about…" aria-label="Your question" required>
        <button class="ask-send" title="Ask (Enter)" aria-label="Ask">${icon("send", 18)}</button>
      </form>
      <p class="ask-how hint">${how}${status?.working ? ` · <span class="ask-indexing">reading your papers…</span>` : ""}</p>
      ${recent().length ? `<div class="ask-recent">${recent().map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>` : ""}
    </div>
    <section class="ask-result" id="ask-result" hidden></section>
  </div>`;

  const form = app.querySelector("#ask-form"), input = app.querySelector("#ask-q"), out = app.querySelector("#ask-result");
  let running = null;
  const ask = async (q) => {
    running?.abort();
    running = new AbortController();
    remember(q);
    let text = "", sources = [];
    out.hidden = false;
    out.innerHTML = `<h2 class="ask-question">${esc(q)}</h2><div class="ask-answer answer-body"><p class="faint ask-wait">Finding the passages in your papers…</p></div>
      <div class="ask-sources"></div>`;
    const body = out.querySelector(".ask-answer");
    const draw = (streaming) => {
      body.innerHTML = renderAnswer(text, { streaming }).replace(/\[(\d{1,2})\]/g, (all, n) =>
        sources[n - 1] ? `<button type="button" class="src-cite" data-n="${n}" title="${esc(sources[n - 1].title)}${sources[n - 1].page ? `, page ${sources[n - 1].page}` : ""}">${n}</button>` : all);
    };
    try {
      await streamEvents("/library/ask", { question: q }, (type, msg) => {
        if (type === "sources") {
          sources = msg.sources;
          out.querySelector(".ask-sources").innerHTML = sources.length ? `<h3>From your papers</h3><ol class="src-list">${sources.map((s) => `
            <li id="src-${s.n}"><button type="button" class="src" data-paper="${s.paper_id}" data-page="${s.page || ""}">
              <span class="src-n">${s.n}</span>
              <span class="src-text"><span class="src-title">${esc(s.title)}</span>
                <span class="src-where">${[s.year, s.page ? `page ${s.page}` : ""].filter(Boolean).join(" · ")}${s.how === "meaning" ? " · found by meaning" : ""}</span>
                <span class="src-quote">${esc(s.text.length > 260 ? s.text.slice(0, 260) + "…" : s.text)}</span></span></button></li>`).join("")}</ol>` : "";
          if (msg.note) out.querySelector(".ask-sources").insertAdjacentHTML("afterbegin", `<p class="hint">${esc(msg.note)}</p>`);
          body.innerHTML = `<p class="faint ask-wait">Writing the answer from ${sources.length} passage${sources.length === 1 ? "" : "s"}…</p>`;
        }
        if (type === "text") { text += msg.text; draw(true); }
      }, { signal: running.signal });
      draw(false);
    } catch (err) {
      if (err.name !== "AbortError") body.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    }
  };

  form.onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (q) ask(q); };
  app.querySelector(".ask-recent")?.addEventListener("click", (e) => {
    const q = e.target.closest("[data-q]")?.dataset.q;
    if (q) { input.value = q; ask(q); }
  });
  // A source opens the paper at its page; a citation in the answer points at its source.
  out.addEventListener("click", (e) => {
    const cite = e.target.closest(".src-cite");
    if (cite) {
      const card = out.querySelector(`#src-${cite.dataset.n}`);
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
      card?.classList.remove("is-lit"); void card?.offsetWidth; card?.classList.add("is-lit");
      return;
    }
    const src = e.target.closest(".src");
    if (src) {
      try { if (src.dataset.page) sessionStorage.setItem(`papers.page.${src.dataset.paper}`, src.dataset.page); } catch { /* opens where you were */ }
      go(`/papers/${src.dataset.paper}/read`);
    }
  });
  input.focus();
  return () => running?.abort();
}
