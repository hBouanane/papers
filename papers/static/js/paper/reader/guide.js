// The in-depth guide as a third way to read, next to Original and Text: the full lesson on the paper
// (llm.TASKS["guide"]) with the Ask / Words / Notes panel beside it. No contents column: a thin rail on the right
// shows the guide's sections as marks, where you are, and the section's name while you move; click or drag it to go
// anywhere. ← / → move between sections. A new guide is written while you watch.
import { api, esc, toast } from "../../core.js";
import { streamEvents } from "../../chat/stream.js";
import { createRail } from "../../rail.js";
import { showFigure } from "../figures.js";

const minutesOf = (text) => Math.max(1, Math.round(text.split(/\s+/).length / 220));

export function setupGuide(r, { cite, toPaper, onShown, onChange }) {
  const { id, paper: p, $ } = r;
  const box = $("#guide-scroll"), doc = $("#guide-doc"), head = $("#guide-head"), rail = $("#guide-rail");
  let loaded = null; // the guide shown: { id, content }
  let heads = [];
  let writing = null; // AbortController while one is written
  let render = null;
  const figures = () => api(`/papers/${id}/figures`).catch(() => []);
  const ctx = {
    figures,
    onCite: async (kind, ref, c) => {
      const n = Number((ref.match(/\d+/) || [])[0]);
      if (kind === "figure" || kind === "table") {
        const f = (await figures()).find((x) => x.kind === kind && x.number === n);
        return f ? showFigure(p, f) : toast(`${kind === "table" ? "Table" : "Figure"} ${n} wasn't found in the PDF.`);
      }
      await toPaper();
      cite(kind, ref, c);
    },
  };

  // ----- The rail (rail.js): the sections as marks; hover it and their names float out beside them -----
  const railer = createRail(rail, box, { items: () => heads.map((h) => ({ el: h, label: h.textContent })) });
  railer.observe(doc);
  const placeMarks = () => railer.refresh();
  const paintRail = () => railer.paint();
  const go = (i) => railer.go(i);

  // ----- Showing a guide -----
  const sectionize = () => {
    heads = [...doc.querySelectorAll(":scope > h2")];
    heads.forEach((h, i) => { h.id = `guide-s${i + 1}`; h.dataset.n = i + 1; });
    placeMarks();
  };
  const show = async (text, done) => {
    render ??= await import("../../chat/render.js");
    doc.innerHTML = render.renderAnswer(text, { streaming: !done });
    // A guide starts at its first section: before it there's only the model narrating its steps, or a title.
    const first = doc.querySelector(":scope > h2");
    while (first && doc.firstElementChild !== first) doc.firstElementChild.remove();
    sectionize();
    if (!done) return;
    doc.insertAdjacentHTML("beforeend", `<footer class="guide-end"><p>That's the whole guide.</p>
      <button class="button secondary small" data-guide="paper">Read the paper</button>
      ${p.text ? `<button class="button quiet small" data-guide="new">Write a new guide</button>` : ""}</footer>`);
    await render.drawVisuals(doc, ctx);
    placeMarks();
    onShown?.();
  };
  const header = (text, when) => {
    head.innerHTML = `<p class="guide-kicker">In-depth guide</p><h1 class="guide-title">${esc(p.title)}</h1>
      <p class="guide-meta">${text ? `${minutesOf(text)} min read` : ""}${when ? ` · ${esc(when)}` : ""}</p>`;
  };
  const empty = () => {
    header("", "");
    heads = [];
    doc.innerHTML = p.text ? `<div class="guide-empty">
        <p>The guide teaches the whole paper: the problem, what you need to know first, the key idea, each part of the
          method with formulas and diagrams, the results, and what they do and don't show. It takes a few minutes to write
          and is kept with the paper.</p>
        <button class="button" data-guide="new">Write the guide</button></div>`
      : `<p class="guide-empty">This paper has no text the AI can read, so there's no guide for it.</p>`;
    paintRail();
  };
  // The guide is written on the server (chat/jobs.py); this page only follows it. Leaving the page doesn't stop it,
  // and coming back, or opening the guide while it's being written, picks it up where it is.
  const failed = (message) => {
    header("", "");
    heads = [];
    doc.innerHTML = `<div class="guide-empty"><p><strong>The guide couldn't be written.</strong> ${esc(message)}</p>
      <button class="button" data-guide="new">Try again</button></div>`;
    paintRail();
  };
  const follow = async (start) => {
    if (writing) return;
    header("", "being written…");
    heads = [];
    doc.innerHTML = `<div class="guide-writing"><span class="dot-pulse" aria-hidden="true"></span>
      <p>Writing the guide: reading the paper, looking at its figures, working through the method. This takes a few
        minutes; the sections appear here as they're written.</p>
      <p class="hint">You can leave this page or read the paper meanwhile: the guide goes on being written, and it's
        here when you come back.</p>
      <p class="hint" id="guide-step"></p></div>`;
    writing = new AbortController();
    // A reload must follow this guide, not start another: the address is the paper's guide, whatever it becomes.
    if (r.guideOn) history.replaceState(history.state, "", `/papers/${id}/guide`);
    let text = "", last = 0;
    try {
      const done = await streamEvents(start ? `/papers/${id}/guide` : `/papers/${id}/guide/live`, start ? {} : null,
        (type, msg) => {
          if (type === "tool" && msg.tool?.label) {
            const step = doc.querySelector("#guide-step");
            if (step) step.textContent = msg.tool.summary || msg.tool.label;
          }
          if (type !== "text") return;
          text += msg.text;
          if (Date.now() - last > 500 && doc.querySelector(":scope > h2, .guide-writing")) {
            last = Date.now();
            if (/^## /m.test(text)) show(text, false);
          }
        }, { signal: writing.signal });
      loaded = { id: done.message.id, content: done.message.content, conversation: done.message.conversation_id };
      onChange?.();
      header(loaded.content, "just written");
      await show(loaded.content, true);
      if (r.guideOn) history.replaceState(history.state, "", `/papers/${id}/guide/${loaded.id}`);
      toast("The guide is ready. It's kept with the paper.");
    } catch (err) {
      if (writing?.signal.aborted) return;
      writing = null;
      // It finished between looking and following: show what it left.
      if (!start && /No guide is being written/.test(err.message)) return load(null);
      failed(err.message);
    } finally { writing = null; }
  };
  const writeNew = () => follow(true);
  // The newest guide, unless a given message was asked for exactly (a long answer opened from the chat). With none:
  // what went wrong the last time, if it failed, or the way to write one.
  const load = async (mid, exact = false, lastJob = null) => {
    try {
      const guides = exact ? [] : await api(`/papers/${id}/guides`);
      const want = exact ? mid : guides[0]?.id || mid;
      if (!want) return lastJob?.error && !lastJob.message_id ? failed(lastJob.error) : empty();
      const m = await api(`/papers/${id}/messages/${want}`);
      if (m.status !== "done") return failed(m.meta?.error || "It wasn't finished.");
      loaded = { id: m.id, content: m.content, conversation: m.conversation_id };
      header(m.content, m.created_at ? `written ${new Date(m.created_at).toLocaleDateString()}` : "");
      await show(m.content, true);
    } catch (e) { doc.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  };

  doc.addEventListener("click", (e) => {
    const b = e.target.closest("[data-guide]");
    if (!b) return;
    if (b.dataset.guide === "paper") toPaper();
    if (b.dataset.guide === "new") writeNew();
  });

  return {
    // Open the guide view (a given guide, "new" to write one, or the latest).
    async open(mid = null, { exact = false } = {}) {
      r.guideOn = true;
      box.hidden = false;
      $("#scroller").classList.add("is-covered"); // kept laid out: the PDF viewer measures it
      document.body.classList.add("guide-view");
      // Writing is followed, not waited for: the view (and its switch) shows the guide at once.
      if (mid === "new") follow(true);
      else if (exact) { if (loaded?.id !== mid) await load(mid, true); }
      else if (!writing) {
        const status = await api(`/papers/${id}/guide/status`).catch(() => ({}));
        if (status.writing) follow(false); // being written (maybe started from another page): follow it
        else { // the newest guide: loaded again only when there's a newer one than the one shown ("latest" too)
          const newest = (await api(`/papers/${id}/guides`).catch(() => []))[0]?.id;
          if (newest ? newest !== loaded?.id : !loaded) await load(newest || null, !!newest, status.last);
        }
      }
      railer.refresh();
      if (loaded) history.replaceState(history.state, "", `/papers/${id}/guide/${loaded.id}`);
      onChange?.();
    },
    close() {
      r.guideOn = false;
      box.hidden = true;
      rail.hidden = true;
      $("#scroller").classList.remove("is-covered");
      document.body.classList.remove("guide-view");
      onChange?.();
    },
    sections: () => heads.map((h, i) => ({ label: h.textContent, go: () => go(i) })),
    step: (d) => railer.step(d),
    // The guide on screen ({ id, conversation }), or null over the paper.
    shown: () => (r.guideOn ? loaded : null),
    cleanup() { writing?.abort(); railer.destroy(); },
  };
}
