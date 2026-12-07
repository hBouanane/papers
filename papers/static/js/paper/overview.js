// A paper's page: key points, figures, words, notes and references, with its details and chain.
import { openTab } from "../shell.js";
import { drawReadiness, stillComing } from "./ready.js";
import { api, app, busy, cameFrom, cite, esc, go, loading, pct, progressBar, renderVocab, setBar, statusTag, toast } from "../core.js";
import { cover, drawCovers, forgetCover } from "../covers.js";
import { bindNotesList, noteStore } from "../notes.js";
import { linkFigures, renderFigures, showFigure } from "./figures.js";
import { askContext } from "../components/library-ask.js";
import { icon } from "../icons.js";
import { celebrate, minutes } from "./shared.js";
import { confirmAction } from "../components/confirm.js";

// ---------- Overview ----------
const TABS = [["overview", "Overview"], ["figures", "Figures & tables"], ["words", "Words"], ["notes", "Notes"], ["refs", "References"]];
const prepared = (p) => p.skim && p.glossary && p.quiz && p.refs;

export async function paperPage(id, stale, tab = "overview") {
  app.innerHTML = `<div class="container page">${loading()}</div>`;
  const [p, goals, chain, settings] = await Promise.all([api(`/papers/${id}`), api("/topics"), api(`/papers/${id}/chain`), api("/settings")]);
  if (stale()) return;
  openTab(id, p.title);
  // A part set to Hidden in Settings (papers/parts.py): no tab, no button.
  const hidden = (part) => settings.parts?.find((x) => x.id === part)?.mode === "hidden";
  if (!["overview", "figures", "notes"].includes(tab) && hidden(tab === "words" ? "glossary" : tab)) tab = "overview";
  const goal = goals.find((g) => g.id === p.topic_id);
  const readLabel = { new: "Start reading", skimmed: "Start reading", reading: `Continue reading`, read: "Read again" }[p.status];
  const ancestors = chain.path.slice(0, -1);
  const readable = p.text || p.has_pdf;
  // Back goes where you came from: a goal, Recall, the Map, another paper; the Library otherwise.
  const from = cameFrom(`/papers/${id}`) || "/";
  const fromGoal = goals.find((g) => from === `/goals/${g.id}`);
  const SECTIONS = { "/goals": "Goals", "/recall": "Recall", "/map": "Map", "/settings": "Settings" };
  const back = fromGoal ? { href: from, label: fromGoal.goal }
    : SECTIONS[from] ? { href: from, label: SECTIONS[from] }
    : /^\/papers\/\d+$/.test(from) ? { href: from, label: "the previous paper" }
    : { href: "/", label: "Library" };
  setBar({ back, title: p.title });
  askContext({ label: p.title, paper_ids: [p.id], kind: "paper" }); // the ask bar asks about this paper

  app.innerHTML = `<div class="container page">
    <header class="paper-header" id="header">
      ${readable ? `<a class="cover-link" href="/papers/${id}/read" tabindex="-1" aria-hidden="true">${cover(p, "large")}</a>` : cover(p, "large")}
      <div class="paper-header-text">
      <h1 class="paper-name paper-h1">${esc(p.title)}</h1>
      ${p.authors || p.year ? `<p class="paper-cite">${esc(p.authors)}${p.year ? ` (${p.year})` : ""}</p>` : ""}
      <div class="paper-goals" id="paper-goals">${goalChips(p, goals)}</div>
      <div class="actions">
        ${readable ? `<a class="button" href="/papers/${id}/read">${readLabel}</a>`
          : `<label class="button"><span>Upload the PDF</span><input type="file" class="pdf-input" accept="application/pdf,.pdf" hidden></label>`}
        ${p.quiz?.length && p.status === "read" && !hidden("quiz") ? `<a class="button secondary" href="/papers/${id}/quiz">${p.understanding == null ? "Test yourself" : "Review"}</a>` : ""}
        ${p.url ? `<a class="button quiet" href="${esc(p.url)}" target="_blank" rel="noopener">Source</a>` : ""}
        <details class="menu">
          <summary class="button quiet">More</summary>
          <div class="menu-list sheet" role="menu">
            <button role="menuitem" id="edit">Edit details</button>
            ${readable ? `<label role="menuitem"><span>${p.has_pdf ? "Replace PDF" : "Upload the PDF"}</span><input type="file" class="pdf-input" accept="application/pdf,.pdf" hidden></label>` : ""}
            <button role="menuitem" id="copy-bib">Copy BibTeX</button>
            ${p.status !== "read" ? `<button role="menuitem" id="mark-read">Mark as read</button>` : ""}
            <button role="menuitem" id="archive">${p.archived ? "Restore from archive" : "Archive (not relevant)"}</button>
            <button role="menuitem" id="delete" class="danger">Delete paper</button>
          </div>
        </details>
      </div>
      <p class="hint" id="archived-note" ${p.archived ? "" : "hidden"}>This paper is archived: it's hidden from your lists but still searchable.</p>
      ${!readable ? `<p class="hint">The full text wasn't available online. Upload the PDF to read it here.</p>` : ""}
      ${p.has_pdf && !p.text ? `<p class="hint">This PDF has no selectable text, so it's probably a scan. You can read it,
        but key points, explanations and questions need text.</p>` : ""}
      </div>
    </header>

    <div class="paper-layout">
      <div class="paper-main">
        <div class="tabs" role="tablist">${TABS.filter(([key]) => !(key === "words" && hidden("glossary")) && !(key === "refs" && hidden("refs"))).map(([key, label]) =>
          `<button role="tab" data-tab="${key}" aria-selected="${key === tab}">${label}</button>`).join("")}</div>
        <section class="sheet pad-lg tab-panel" id="panel" role="tabpanel"></section>
      </div>
      <aside class="paper-side">
        <div class="ready" id="ready" hidden></div>
        <div class="sheet facts">
          <div><span>Status</span>${statusTag(p)}</div>
          <div><span>Read</span><span class="fact-bar">${progressBar(p)}<span class="num">${pct(p.progress)}</span></span></div>
          <div class="fact-understood"><span>Understood</span><span class="num">${p.understanding == null ? `<span class="faint">Not tested</span>` : pct(p.understanding)}</span>
            <p class="fact-note">${p.understanding == null ? "Your score on this paper's questions, once you test yourself."
    : "Your score the last time you answered this paper's questions."}
              ${(p.quiz?.length || p.text) && !hidden("quiz") ? `<a href="/papers/${id}/quiz">${p.understanding == null ? "Test yourself" : "Test again"}</a>` : ""}</p></div>
          ${p.text ? `<div><span>Length</span><span>${minutes(p.text)} min</span></div>` : ""}
        </div>
        ${ancestors.length ? `<div class="sheet trail"><h3>Found through</h3>
          ${ancestors.map((a) => `<a href="/papers/${a.id}">${esc(a.title)}</a>`).join("")}</div>` : ""}
        ${chain.children.length ? `<div class="sheet trail"><h3>Led you to</h3>
          ${chain.children.map((c) => `<a href="/papers/${c.id}">${esc(c.title)}</a>`).join("")}</div>` : ""}
      </aside>
    </div></div>`;

  drawCovers(app.querySelector("#header"));
  const panel = app.querySelector("#panel");
  // Each time a tab opens it gets a fresh box in the panel. Switching tabs removes the old box, so something that
  // was still loading for it (figures being cut out, references) finds it gone and doesn't land in the new tab.
  const showTab = (key) => {
    tab = key;
    app.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === key));
    const box = document.createElement("div");
    box.className = "tab-body";
    panel.replaceChildren(box);
    if (key === "overview") renderOverview(box, p, settings, regenerate);
    else if (key === "figures") renderFigures(box, p);
    else if (key === "words") {
      if (!p.glossary && p.preparing) box.innerHTML = preparingNote("the hard words");
      else if (!p.glossary && p.prepare_errors?.glossary) box.innerHTML = prepareError(p, "glossary", "the hard words");
      else renderVocab(box, p);
    } else if (key === "notes") {
      box.innerHTML = `<div id="overview-doc"></div><h2 class="notes-list-head">Highlights and notes on the page</h2><div id="overview-notes"></div>`;
      import("../components/notes-doc.js").then(({ notesDoc }) => notesDoc(box.querySelector("#overview-doc"), id));
      const store = noteStore(id);
      bindNotesList(box.querySelector("#overview-notes"), store, {
        here: () => ({ position: p.position || 0 }),
        jump: (note) => {
          try { sessionStorage.setItem(`papers.jump.${id}`, note.id); } catch { /* opens at the last place instead */ }
          go(`/papers/${id}/read`);
        },
      });
      store.load().catch((e) => toast(e.message));
    } else loadRefs(box, p);
  };
  app.querySelector(".tabs").onclick = (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) showTab(b.dataset.tab);
  };
  showTab(tab);

  // Getting the paper ready: what can be used now, and what's still on its way (paper/ready.js). The page watches
  // for as long as anything is: the details looked up, the figures found, the AI's reading; each part fills in
  // as it arrives, and a part that failed says why, with Try again.
  const readyBox = app.querySelector("#ready");
  const drawReady = () => drawReadiness(readyBox, p, settings);
  let watching = null, watchStarted = 0;
  const watch = () => {
    drawReady();
    if (watching || !stillComing(p, settings)) return;
    watchStarted = Date.now();
    watching = setInterval(async () => {
      if (stale()) { clearInterval(watching); watching = null; return; }
      if (Date.now() - watchStarted > 3 * 60 * 1000) app.querySelectorAll(".preparing").forEach((el) => el.classList.add("is-slow"));
      const fresh = await api(`/papers/${id}`).catch(() => null);
      if (!fresh) return;
      const parts = ["skim", "glossary", "quiz", "refs"];
      const changed = parts.some((k) => !p[k] && fresh[k]) || fresh.preparing !== p.preparing
        || (fresh.figures_state === "done" && p.figures_state !== "done" && tab === "figures");
      if (fresh.title !== p.title || fresh.authors !== p.authors) { // the details came in: the real title, the authors
        app.querySelector(".paper-h1").textContent = fresh.title;
        setBar({ back, title: fresh.title });
      }
      Object.assign(p, fresh);
      drawReady();
      if (changed) showTab(tab);
      if (!stillComing(p, settings)) { clearInterval(watching); watching = null; }
    }, 3000);
  };
  readyBox.addEventListener("click", (e) => {
    const part = e.target.closest("[data-ready-tab]");
    if (part) showTab(part.dataset.readyTab);
    const retry = e.target.closest("[data-retry-prepare]");
    if (retry) busy(retry, "Starting…", () => prepareAndWatch([retry.dataset.retryPrepare]));
  });
  // The AI reads the paper ahead of time; while it does, the tabs fill in as results arrive.
  async function prepareAndWatch(redo = []) {
    if (!p.preparing || redo.length) await api(`/papers/${id}/prepare`, { method: "POST", json: { redo } });
    redo.forEach((k) => { p[k] = null; if (p.prepare_errors) delete p.prepare_errors[k]; });
    p.preparing = true;
    showTab(tab);
    watch();
  }
  // A part the AI couldn't write: try it again.
  panel.addEventListener("click", (e) => {
    const b = e.target.closest("[data-retry-prepare]");
    if (b) busy(b, "Starting…", () => prepareAndWatch([b.dataset.retryPrepare]));
  });
  // Write the key points, words and questions again with the model chosen now.
  async function regenerate(button) {
    await busy(button, "Starting…", () => prepareAndWatch(["skim", "glossary", "quiz"]));
  }
  if (settings.ai_ready && p.text && !prepared(p) && !p.describing) await prepareAndWatch().catch(() => {});
  else watch();

  // The goals it's in: open one, take it out of one, or add it to another (it's the same paper in each).
  app.querySelector("#paper-goals").addEventListener("click", (e) => {
    const t = e.target.closest("[data-add-goal], [data-out-goal]");
    if (!t) return;
    e.preventDefault();
    busy(t, "…", async () => {
      if (t.dataset.addGoal) await api(`/topics/${t.dataset.addGoal}/papers`, { method: "POST", json: { paper_ids: [p.id] } });
      else await api(`/topics/${t.dataset.outGoal}/papers/${p.id}`, { method: "DELETE" });
      Object.assign(p, await api(`/papers/${p.id}`));
      app.querySelector("#paper-goals").innerHTML = goalChips(p, goals);
      const g = goals.find((x) => String(x.id) === (t.dataset.addGoal || t.dataset.outGoal));
      toast(t.dataset.addGoal ? `Added to "${g.goal}".` : `Taken out of "${g.goal}". It's still in your library.`);
    });
  });
  // A new goal, right here: made, and this paper put in it, without leaving the page.
  app.querySelector("#paper-goals").addEventListener("submit", async (e) => {
    const form = e.target.closest(".new-goal-inline");
    if (!form) return;
    e.preventDefault();
    const text = form.goal.value.trim();
    if (!text) return form.goal.focus();
    form.querySelector("button").disabled = true;
    try {
      const g = await api("/topics", { method: "POST", json: { goal: text } });
      await api(`/topics/${g.id}/papers`, { method: "POST", json: { paper_ids: [p.id] } });
      goals.unshift(g);
      Object.assign(p, await api(`/papers/${p.id}`));
      app.querySelector("#paper-goals").innerHTML = goalChips(p, goals);
      toast(`Made the goal "${g.goal}" with this paper in it.`, { label: "Open it", run: () => go(`/goals/${g.id}`) });
    } catch (err) { toast(err.message); form.querySelector("button").disabled = false; }
  });
  const menu = app.querySelector(".menu");
  app.querySelector("#edit").onclick = () => { menu.open = false; editDetails(p, goals); };
  app.querySelector("#mark-read")?.addEventListener("click", (e) => busy(e.currentTarget, "Marking…", async () => {
    await api(`/papers/${id}/finish`, { method: "POST" });
    celebrate();
    paperPage(id, stale, tab);
  }));
  app.querySelector("#copy-bib").onclick = async () => {
    menu.open = false;
    const bib = await (await fetch(`/api/papers/${id}/bibtex`)).text();
    try { await navigator.clipboard.writeText(bib); toast("BibTeX copied."); }
    catch { toast("Couldn't reach the clipboard. Use Export BibTeX on the Library page instead."); }
  };
  // Archive or restore in place: the page stays as it is (drawing it again made it flash), the menu closes.
  app.querySelector("#archive").onclick = async (e) => {
    const b = e.currentTarget;
    b.closest("details")?.removeAttribute("open");
    b.blur();
    try {
      await api(`/papers/${id}`, { method: "PATCH", json: { archived: !p.archived } });
      p.archived = !p.archived;
      b.textContent = p.archived ? "Restore from archive" : "Archive (not relevant)";
      app.querySelector("#archived-note").hidden = !p.archived;
      toast(p.archived ? "Archived. Find it under Archived in the Library." : "Restored to your library.");
    } catch (err) { toast(err.message); }
  };
  app.querySelector("#delete").onclick = async (e) => {
    const button = e.currentTarget;
    if (!(await confirmAction({ title: `Delete "${p.title}"?`, body: "Its PDF, notes and explanations are removed too. This can't be undone.", action: "Delete", danger: true }))) return;
    busy(button, "Deleting…", async () => {
      await fetch(`/api/papers/${id}`, { method: "DELETE" });
      toast("Paper deleted.");
      go(goal ? `/goals/${goal.id}` : "/");
    });
  };
  app.querySelectorAll(".pdf-input").forEach((input) => input.addEventListener("change", (e) => uploadPdf(id, e.target.files[0])));
}

const preparingNote = (what) => `<div class="preparing"><span class="dot-pulse" aria-hidden="true"></span>
  <p>The AI is reading this paper and preparing ${what}. This takes a minute or two, once; you can start reading meanwhile.</p>
  <p class="hint preparing-slow">It's taking longer than usual: the AI hasn't answered yet. This page fills in when it does, or says what went wrong.</p></div>`;
// What went wrong preparing a part of the paper (ingest.prepare_paper), in plain words, with a way to try again.
const prepareError = (p, field, what) => p.prepare_errors?.[field]
  ? `<div class="callout callout-warn"><p><strong>The AI couldn't write ${what}.</strong> ${esc(p.prepare_errors[field])}</p>
      <button class="button secondary small" data-retry-prepare="${field}">Try again</button></div>` : "";

// The overview: a great teacher's first two minutes, short and enjoyable (llm.skim). The full lesson is the in-depth
// guide, read in its own reader (paper/guide.js). Older key points, written before this, keep the older layout.
function renderStory(box, p, settings, s, redo, abstractFold) {
  const guideCard = `<section class="ov-guide" id="ov-guide">
      <div><h3>The full lesson</h3>
        <p>The problem, the background you need, every step of the method with its formulas explained and worked
          through with real numbers, the experiments, and what they do and don't show. In a reader of its own.</p></div>
      <div class="ov-guide-actions" id="ov-guide-actions">${loading()}</div></section>`;
  box.innerHTML = `<article class="ov">
    ${abstractFold}
    ${s.tldr ? `<p class="ov-hook">${esc(s.tldr)}</p>` : ""}
    <div class="ov-verdict">
      <span class="ov-chip">${esc(s.verdict)}</span>
      ${s.relevance ? `<p><strong>For your goal:</strong> ${esc(s.relevance)}</p>` : ""}
    </div>
    ${s.problem ? `<section class="ov-block"><h3>The problem</h3><p>${linkFigures(esc(s.problem))}</p></section>` : ""}
    ${s.key_idea ? `<section class="ov-block ov-idea"><h3>The idea</h3><p class="ov-idea-text">${linkFigures(esc(s.key_idea))}</p>
      ${s.picture ? `<div class="ov-picture" id="ov-picture"></div>` : ""}</section>` : ""}
    ${s.ideas?.length ? `<section class="ov-block"><h3>Key ideas</h3><ol class="ov-ideas">${s.ideas.map((i, n) =>
      `<li style="--i:${n}"><span class="ov-n num" aria-hidden="true">${n + 1}</span><div><strong>${esc(i.title)}</strong>
        <p>${linkFigures(esc(i.text))}</p></div></li>`).join("")}</ol></section>` : ""}
    ${s.numbers?.length ? `<section class="ov-block"><h3>What it showed</h3><div class="ov-numbers">${s.numbers.map((n) =>
      `<div class="ov-number"><span class="ov-value">${esc(n.value)}</span><span>${esc(n.what)}</span></div>`).join("")}</div></section>` : ""}
    ${s.figure?.number ? `<section class="ov-block ov-figure" id="ov-figure" data-n="${s.figure.number}"><h3>The big picture, in one figure</h3>
      <div class="ov-figure-body"><span class="ov-figure-img">${loading()}</span>
        <p><strong>Figure ${s.figure.number}.</strong> ${esc(s.figure.why)}</p></div></section>` : ""}
    ${s.caveats?.length ? `<section class="ov-block ov-caveats"><h3>Keep in mind</h3><ul>${s.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></section>` : ""}
    ${p.text ? guideCard : ""}
    ${redo}
  </article>`;
  box.querySelector("#regenerate")?.addEventListener("click", (e) => box.dispatchEvent(new CustomEvent("regenerate", { detail: e.currentTarget })));
  // The picture: how it works, step by step. A plain chain of steps (the usual case) is drawn as cards with arrows that
  // wrap on a narrow page, so the words stay readable; anything with branches as a diagram, like the ones in answers.
  const spot = box.querySelector("#ov-picture");
  const code = s.picture || "";
  const steps = [...code.matchAll(/\w+\s*\[\s*"([^"]+)"\s*\]/g)].map((m) => m[1].trim()).filter(Boolean);
  const arrows = (code.match(/-->/g) || []).length;
  if (spot && steps.length >= 2 && steps.length <= 8 && arrows === steps.length - 1 && !/subgraph/.test(code)) {
    spot.classList.add("ov-steps");
    spot.innerHTML = steps.map((t, i) => `<span class="ov-step" style="--i:${i}"><span class="num">${i + 1}</span>${esc(t)}</span>`)
      .join(`<span class="ov-arrow" aria-hidden="true">→</span>`);
  } else if (spot) import("../chat/render.js").then(async ({ renderAnswer, drawVisuals }) => {
    spot.innerHTML = renderAnswer("```diagram\n" + code + "\n```");
    await drawVisuals(spot).catch(() => {});
    if (spot.querySelector(".visual-failed")) spot.remove(); // a diagram the model got wrong: the words are enough
  });
  // The figure to look at first: its picture, opening large on a click.
  const figBox = box.querySelector("#ov-figure");
  if (figBox) api(`/papers/${p.id}/figures`).then((list) => {
    const f = list.find((x) => x.kind === "figure" && x.number === Number(figBox.dataset.n));
    const img = figBox.querySelector(".ov-figure-img");
    if (!f) { figBox.remove(); return; }
    img.innerHTML = `<button type="button" class="ov-figure-open" title="Open it large"><img src="${f.url}" alt="${esc(f.caption)}"></button>`;
    img.querySelector("button").onclick = () => showFigure(p, f);
  }).catch(() => figBox.remove());
  // The in-depth guide: open the last one, or write one.
  const actions = box.querySelector("#ov-guide-actions");
  if (actions) Promise.all([api(`/papers/${p.id}/guides`), api(`/papers/${p.id}/guide/status`).catch(() => ({}))]).then(([guides, status]) => {
    const last = guides[0];
    const canWrite = settings.ai_ready;
    actions.innerHTML = status.writing
      ? `<a class="button" href="/papers/${p.id}/guide">Being written: watch it</a>
         <span class="hint">It goes on while you read or browse.</span>`
      : last
      ? `<a class="button" href="/papers/${p.id}/guide/${last.id}">Open the guide</a>
         <span class="hint">${Math.max(1, Math.round(last.words / 220))} min read${canWrite ? ` · <a href="/papers/${p.id}/guide/new">Write a new one</a>` : ""}</span>`
      : canWrite ? `<a class="button" href="/papers/${p.id}/guide/new">Explain it in depth</a>
         <span class="hint">Written by ${esc(settings.ai_name)}; takes a few minutes.</span>`
      : `<span class="hint">Choose an AI model in <a href="/settings">Settings</a> to get it.</span>`;
  }).catch(() => actions.remove());
}

function renderOverview(box, p, settings, regenerate) {
  const s = p.skim;
  const abstractFirst = p.paper_abstract ? `<section class="abstract-first">
      <h2>Abstract <span class="faint abstract-source">${p.abstract_from_paper ? "From the paper" : "From the paper's listing"}</span></h2>
      <p class="fold-text">${esc(p.paper_abstract)}</p></section>` : "";
  const made = p.made_by?.skim;
  const now = settings.ai_name;
  const writtenBy = made
    ? `Written by <strong>${esc(made.model)}</strong> (${esc(made.provider)}).${made.model !== now ? ` You're using <strong>${esc(now)}</strong> now; Regenerate to write them again with it.` : " A stronger model can do better."}`
    : `Written by an AI model. A stronger one can do better: you're using <strong>${esc(now)}</strong>.`;
  const redo = settings.ai_ready && p.text ? `<div class="regenerate">
      <p class="hint">${writtenBy}</p>
      <button class="button secondary small" id="regenerate" title="Writes the key points, vocabulary and review questions again. Your notes and highlights stay.">Regenerate with ${esc(settings.ai_name)}</button></div>`
    : p.text ? `<div class="regenerate"><p class="hint">Written by an AI model. To write them again with another one, choose it in
      <a href="/settings">Settings</a>; a Regenerate button then appears here.</p></div>` : "";
  const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  const fold = (title, body, open = false) => body ? `<details class="fold"${open ? " open" : ""}><summary>${title}</summary>${body}</details>` : "";
  const abstract = "";
  if (!s && settings.parts?.find((x) => x.id === "skim")?.mode === "hidden") {
    box.innerHTML = abstractFirst || `<p class="faint">No abstract found.</p>`;
    return;
  }
  if (!s) {
    box.innerHTML = p.preparing ? `${abstractFirst}${preparingNote("its key points")}`
      : settings.ai_ready && p.text ? `${abstractFirst}${prepareError(p, "skim", "the overview")}<h2>Overview</h2><p class="hint">The paper in two minutes: the problem, the idea, the
          key ideas and what it showed, in plain English, before you read it.</p>
          <button class="button" id="skim-btn">Get the overview</button>${abstract}`
      : `<p class="hint">${p.text ? `Choose an AI model in <a href="/settings">Settings</a> to get key points, words and questions.`
          : "Upload the PDF to get key points."}</p>${abstractFirst}`;
    box.querySelector("#skim-btn")?.addEventListener("click", (e) => busy(e.currentTarget, "Reading the paper…", async () => {
      p.skim = await api(`/papers/${p.id}/skim`, { method: "POST" });
      renderOverview(box, p, settings);
    }));
    return;
  }
  if (s.ideas) { // the overview as it's written now
    const abstractFold = p.paper_abstract ? `<details class="fold ov-abstract"><summary>The paper's abstract</summary>
      <p class="fold-text">${esc(p.paper_abstract)}</p></details>` : "";
    renderStory(box, p, settings, s, redo, abstractFold);
    box.addEventListener("regenerate", (e) => regenerate(e.detail));
    box.addEventListener("click", async (e) => {
      const link = e.target.closest(".fig-link");
      if (!link) return;
      const items = await busy(link, "", () => api(`/papers/${p.id}/figures`));
      const item = items?.find((f) => f.kind === link.dataset.kind && f.number === Number(link.dataset.n));
      if (item) showFigure(p, item);
      else toast(`${link.textContent} couldn't be cut out of the PDF; it's in the paper itself.`);
    });
    return;
  }
  // Older key points have fewer fields; show what's there, and say how to get the new overview.
  box.innerHTML = `${abstractFirst}<h2 class="key-points-head">Key points</h2>
    ${settings.ai_ready && p.text ? `<p class="hint">Written before the new overview. <strong>Regenerate</strong> below for the
      short version with its key ideas, and the in-depth guide.</p>` : ""}
    ${s.tldr ? `<p class="tldr">${esc(s.tldr)}</p>` : ""}
    <div class="callouts">
      <div class="callout"><span class="callout-label">Verdict</span><p>${esc(s.verdict)}</p></div>
      ${s.relevance ? `<div class="callout"><span class="callout-label">For your goal</span><p>${esc(s.relevance)}</p></div>` : ""}
    </div>
    ${s.key_idea ? `<p class="key-idea"><span class="callout-label">Key idea</span>${esc(s.key_idea)}</p>` : ""}
    ${fold("Reading plan", s.reading_plan?.length ? list(s.reading_plan) : "", true)}
    ${fold("Questions to keep in mind", s.questions?.length ? list(s.questions) : "")}
    ${fold("Problem and method", `${s.problem ? `<p class="fold-text">${esc(s.problem)}</p>` : ""}${s.method ? `<p class="fold-text">${esc(s.method)}</p>` : ""}`)}
    ${fold("What's new", s.contributions?.length ? list(s.contributions) : "")}
    ${fold("Results", s.results?.length ? list(s.results) : "")}
    ${fold("Limitations", s.limitations?.length ? list(s.limitations) : "")}
    ${fold("Figures to look at", s.figures?.length ? `<ul>${s.figures.map((f) => `<li>${linkFigures(esc(f))}</li>`).join("")}</ul>` : "", true)}
    ${fold("Read closely", s.read_closely?.length ? list(s.read_closely) : "")}
    ${redo}`;
  box.querySelector("#regenerate")?.addEventListener("click", (e) => regenerate(e.currentTarget));
  box.addEventListener("click", async (e) => {
    const link = e.target.closest(".fig-link");
    if (!link) return;
    const items = await busy(link, "", () => api(`/papers/${p.id}/figures`));
    const item = items?.find((f) => f.kind === link.dataset.kind && f.number === Number(link.dataset.n));
    if (item) showFigure(p, item);
    else toast(`${link.textContent} couldn't be cut out of the PDF; it's in the paper itself.`);
  });
}

// A paper's goals as chips, each a link to the goal with an × to take it out of it, and + Add to a goal.
function goalChips(p, goals) {
  const mine = goals.filter((g) => (p.topic_ids || []).includes(g.id));
  const others = goals.filter((g) => !mine.includes(g));
  return `${mine.length ? `<span class="paper-goals-label">In</span>` : ""}
    ${mine.map((g) => `<span class="goal-chip"><a href="/goals/${g.id}">${esc(g.goal)}</a>
      <button type="button" data-out-goal="${g.id}" title="Take it out of this goal (it stays in your library)" aria-label="Take it out of ${esc(g.goal)}">×</button></span>`).join("")}
    <details class="menu add-goal-menu"><summary class="link-button">${icon("goal", 14)} ${mine.length ? "Add to another goal" : goals.length ? "Add to a goal" : "Make a goal for it"}</summary>
      <div class="menu-list sheet" role="menu">${others.map((g) => `<button role="menuitem" data-add-goal="${g.id}">${esc(g.goal)}</button>`).join("")}
        <form class="new-goal-inline"${others.length ? ` style="border-top:1px solid var(--line-soft)"` : ""}>
          <input name="goal" placeholder="${goals.length ? "Or a new goal…" : "What do you want to understand?"}" aria-label="A new goal" maxlength="300">
          <button class="button small" title="Make the goal and put this paper in it">Add</button></form></div></details>`;
}

function editDetails(p, goals) {
  const header = app.querySelector("#header");
  header.innerHTML = `<form class="sheet form edit-form" id="edit-form">
    <label for="f-title">Title</label><input id="f-title" required value="${esc(p.title)}">
    <label for="f-authors">Authors</label><input id="f-authors" value="${esc(p.authors)}" placeholder="Comma-separated">
    <div class="edit-row">
      <div><label for="f-year">Year</label><input id="f-year" type="number" min="1600" max="2100" value="${p.year ?? ""}"></div>
    </div>
    ${goals.length ? `<fieldset class="goal-checks"><legend>Goals <span class="hint">a paper can be in several, kept once</span></legend>
      ${goals.map((g) => `<label class="goal-check"><input type="checkbox" name="goal" value="${g.id}" ${(p.topic_ids || []).includes(g.id) ? "checked" : ""}>
        <span>${esc(g.goal)}</span></label>`).join("")}</fieldset>` : ""}
    <div class="form-foot"><button type="button" class="button quiet" id="f-cancel">Cancel</button><button class="button">Save</button></div>
  </form>`;
  header.querySelector("#f-cancel").onclick = () => paperPage(p.id, () => false);
  header.querySelector("#edit-form").onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, "Saving…", async () => {
      const year = header.querySelector("#f-year").value;
      const chosen = [...header.querySelectorAll("input[name=goal]:checked")].map((c) => Number(c.value));
      await api(`/papers/${p.id}`, { method: "PATCH", json: {
        title: header.querySelector("#f-title").value,
        authors: header.querySelector("#f-authors").value,
        year: year ? Number(year) : null,
        topic_ids: chosen,
      } });
      paperPage(p.id, () => false);
    });
  };
}

async function uploadPdf(id, file) {
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  app.querySelectorAll(".pdf-input").forEach((input) => (input.closest("label").querySelector("span").textContent = "Uploading…"));
  try {
    await api(`/papers/${id}/pdf`, { method: "POST", body: form });
    forgetCover(id);
    go(`/papers/${id}/read`);
  } catch (e) { toast(e.message); }
}

async function loadRefs(box, p) {
  if (!p.external_id && !p.text) {
    box.innerHTML = `<p class="faint">Upload the PDF to see this paper's references.</p>`;
    return;
  }
  box.innerHTML = p.refs ? "" : (p.preparing ? preparingNote("its references") : loading("Loading references"));
  let refs;
  try { refs = await api(`/papers/${p.id}/references`); }
  catch (e) { if (box.isConnected) box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  if (!box.isConnected) return; // you went to another tab meanwhile
  box.innerHTML = refs.length ? `<p class="hint">Pick one to read next; the map remembers which paper led you where.</p>
    <div class="list">${refs.map((r, i) => `<div class="ref">
      <span><span class="ref-title">${esc(r.title)}</span><span class="result-cite">${cite(r)}</span></span>
      ${r.library_id ? `<a class="button quiet" href="/papers/${r.library_id}">Open</a>`
        : `<button class="button secondary" data-ref="${i}">Read this</button>`}</div>`).join("")}</div>`
    : `<p class="faint">No references found.</p>`;
  box.onclick = (e) => {
    const b = e.target.closest("[data-ref]");
    if (b) busy(b, "Adding…", async () => {
      const added = await api("/papers", { method: "POST", json: { ...refs[b.dataset.ref], topic_id: p.topic_id, source_paper_id: p.id } });
      go(`/papers/${added.id}`);
    });
  };
}
