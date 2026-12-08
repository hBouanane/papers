// Asking Papers about your notes. Select words and choose Ask Papers (or type / and "Ask Papers to write…"): a card
// opens beside the page with what you picked. Pick a quick change (Improve, Shorten, Explain, Table, Chart) or say what
// you want. Papers then either changes the notes (the new part lands in the page, with Keep / Undo there and on the
// card) or, when you asked a question, answers on the card (Add to notes puts the answer under the words).
// There are no comments between people: each card is a request to Papers. Kept with the paper
// (papers/routes/notes.py, /notes-comments); the words a card is about are marked in the page as span[data-c].
//
//   notesComments({ paperId, page, root, mode, changed, ai, insert }) → { add(range), write(after), refresh(), toggle(), destroy() }
//   insert(markdown, afterBlock): puts Markdown into the notes as blocks
import { api, esc, toast } from "../core.js";
import { icon } from "../icons.js";

const QUICK = [["improve", "Improve"], ["shorten", "Shorten"], ["explain", "Explain"], ["table", "Table"], ["chart", "Chart"]];
const QUICK_NAME = Object.fromEntries(QUICK.map(([k, v]) => [k, v === "Table" ? "Make a table" : v === "Chart" ? "Make a chart" : v]));
// A question gets an answer on the card; anything else changes the notes. (You can switch before sending.)
const isQuestion = (t) => /\?\s*$/.test(t) || /^(why|what|how|is|are|does|do|did|can|could|should|would|which|who|when|where|explain why)\b/i.test(t.trim());

export function notesComments({ paperId, page, root, mode, changed, ai, insert }) {
  const box = root.querySelector(".nd-comments"), count = root.querySelector(".nd-count");
  // [{ id, quote, at, turns: [{ ask, mode: "change" | "answer" | "write", action?, answer?, state }] }]
  // state: "working" | "review" (waiting for Keep / Undo) | "kept" | "undone" | "answered" | "failed"
  let cards = [], open = mode === "page", active = null, timer = 0, loaded = false;
  const runs = new Map(); // card id → { stop, ctrl } while it works or waits for Keep / Undo (not kept)
  const writeAt = new Map(); // card id → the block a "write" card writes under (this visit only)
  let render = null;
  const md = async (text) => { render ??= (await import("../chat/render.js")).renderAnswer; return render(text); };

  // Older comments (a thread of items) become cards: your last words are the request, Papers' last words the answer.
  const upgrade = (c) => {
    if (c.turns) {
      return { ...c, turns: c.turns.filter((t) => t.mode !== "answer" || t.answer)
        .map((t) => (["working", "review"].includes(t.state) ? { ...t, state: "kept" } : t)) };
    }
    const turns = [];
    (c.items || []).forEach((it) => {
      if (it.who === "you") turns.push({ ask: it.text, mode: "answer", state: "answered" });
      else if (turns.length && !/^Changing the notes/.test(it.text)) turns[turns.length - 1].answer = it.text;
    });
    // what Papers answered stays; words left for nobody (a comment with no answer) don't
    return { id: c.id, quote: c.quote, at: c.at, turns: turns.filter((t) => t.answer) };
  };
  const saved = () => cards.filter((c) => !writeAt.has(c.id)); // "write" cards are only for this visit
  const keep = () => {
    if (!loaded) return;
    clearTimeout(timer);
    timer = setTimeout(() => api(`/papers/${paperId}/notes-comments`, { method: "PUT", json: { comments: saved() } }).catch(() => {}), 500);
  };
  api(`/papers/${paperId}/notes-comments`).then((d) => { cards = (d.comments || []).map(upgrade); loaded = true; draw(); }).catch(() => { loaded = true; });

  const anchors = (id) => [...page.querySelectorAll(`span[data-c="${CSS.escape(id)}"]`)];
  const blocksOf = (id) => {
    const set = new Set();
    anchors(id).forEach((s) => { let el = s; while (el && el.parentNode !== page) el = el.parentNode; if (el) set.add(el); });
    return [...set];
  };
  const unmark = (id) => anchors(id).forEach((s) => s.replaceWith(...s.childNodes));
  const busy = (c) => c.turns.some((t) => ["working", "review"].includes(t.state));

  // ---------- Drawing ----------
  const composer = (c) => {
    const first = !c.turns.length, write = writeAt.has(c.id);
    const last = c.turns[c.turns.length - 1];
    const again = last?.state === "undone" ? last.ask : "";
    const guess = write ? "write" : c.draftMode || (again && last.mode) || "change";
    return `<form class="nd-r-ask">
      ${first && !write ? `<div class="nd-r-quick" role="group" aria-label="Quick changes">${QUICK.map(([k, v]) => `<button type="button" data-quick="${k}">${esc(v)}</button>`).join("")}</div>` : ""}
      <textarea rows="2" aria-label="Your request to Papers" placeholder="${write ? "What should Papers write here?" : first ? "Or say what to change, or ask about it…" : "Ask more, or ask for a change…"}">${esc(again)}</textarea>
      <div class="nd-r-foot">
        ${write ? `<span class="nd-r-hint">Papers writes it into your notes</span>` : `<div class="segmented small nd-r-mode" role="group" aria-label="What Papers does">
          <button type="button" data-mode="change" aria-pressed="${guess === "change"}">Change the notes</button>
          <button type="button" data-mode="answer" aria-pressed="${guess === "answer"}">Answer me</button></div>`}
        <button class="nd-r-send" title="Send (Enter)" aria-label="Send">${icon("send", 14)}</button>
      </div></form>`;
  };
  const turnHtml = (c, t, i) => {
    const what = t.mode === "answer" ? icon("question", 13) : icon("sparkle", 13);
    let after = "";
    if (t.state === "working") after = `<p class="nd-r-state is-working"><span class="nd-r-dots" aria-hidden="true"><i></i><i></i><i></i></span>${t.mode === "answer" ? "Thinking" : t.mode === "write" ? "Writing in your notes" : "Changing your notes"}<button type="button" class="nd-r-link" data-stop>Stop</button></p>`;
    else if (t.state === "review") after = `<div class="nd-r-state is-review"><span>${t.mode === "write" ? "Written in your notes." : "Changed in your notes."}</span>
      <button type="button" class="button small" data-keep>Keep</button><button type="button" class="button quiet small" data-undo>Undo</button></div>`;
    else if (t.state === "undone") after = `<p class="nd-r-state">Undone. Ask again another way below.</p>`;
    else if (t.state === "failed") after = `<p class="nd-r-state is-failed">${esc(t.error || "That didn't work.")}</p>`;
    const answer = t.answer != null ? `<div class="nd-r-answer answer-body" data-turn="${i}"></div>` : "";
    return `<div class="nd-r-turn"><p class="nd-r-you">${what}<span>${esc(t.ask)}</span></p>${answer}${after}</div>`;
  };
  const cardHtml = (c) => {
    const write = writeAt.has(c.id);
    const quote = write ? `<p class="nd-r-where">${icon("plus", 13)} New writing${c.quote ? `, under "${esc(c.quote.length > 50 ? c.quote.slice(0, 48) + "…" : c.quote)}"` : ""}</p>`
      : `<blockquote class="nd-r-quote" title="Show in your notes">${esc(c.quote.length > 160 ? c.quote.slice(0, 158) + "…" : c.quote)}</blockquote>`;
    const last = c.turns[c.turns.length - 1];
    const answered = c.turns.some((t) => t.answer);
    const canAsk = !busy(c) && !(last && last.state === "kept" && !answered);
    return `<article class="nd-r${c.id === active ? " is-active" : ""}${write || anchors(c.id).length ? "" : " is-elsewhere"}" data-id="${esc(c.id)}">
      <div class="nd-r-head">${quote}<button type="button" class="icon-button small nd-r-x" data-done title="${c.turns.length ? "Done: remove this card" : "Cancel"}" aria-label="Remove this card">${icon(c.turns.length ? "check" : "close", 14)}</button></div>
      ${c.turns.map((t, i) => turnHtml(c, t, i)).join("")}
      ${answered && !busy(c) ? `<div class="nd-r-tools"><button type="button" class="nd-r-link" data-add>${icon("plus", 13)} Add the answer to your notes</button></div>` : ""}
      ${canAsk && (c.id === active || !c.turns.length) ? composer(c) : canAsk ? `<div class="nd-r-tools"><button type="button" class="nd-r-link" data-more>${icon("sparkle", 13)} Ask more</button></div>` : ""}
    </article>`;
  };
  const draw = () => {
    count.textContent = cards.length ? String(cards.length) : "";
    box.hidden = !open || (mode === "page" && !cards.length);
    root.classList.toggle("has-comments", !box.hidden);
    if (box.hidden) return;
    const focused = document.activeElement?.closest?.(".nd-r")?.dataset.id;
    box.innerHTML = `<div class="nd-c-head">${icon("sparkle", 14)}<span>Ask Papers</span>${mode === "pane" ? `<button type="button" class="icon-button small" data-cx title="Close" aria-label="Close">${icon("close", 13)}</button>` : ""}</div>`
      + (cards.length ? cards.map(cardHtml).join("")
        : `<div class="nd-r-none"><p>Select words in your notes and choose <b>Ask Papers</b>: it can rewrite them, shorten them, make a table or a chart of them, or answer a question about them.</p></div>`);
    // answers are Markdown (math, lists): drawn after
    box.querySelectorAll(".nd-r-answer").forEach(async (el) => {
      const c = cards.find((x) => x.id === el.closest(".nd-r").dataset.id);
      el.innerHTML = await md(c.turns[Number(el.dataset.turn)].answer || "");
    });
    if (focused) box.querySelector(`.nd-r[data-id="${CSS.escape(focused)}"] textarea`)?.focus();
  };
  // Redraw only the answer streaming in (the rest of the card stays as it is).
  const drawAnswer = async (c, i) => {
    const el = box.querySelector(`.nd-r[data-id="${CSS.escape(c.id)}"] .nd-r-answer[data-turn="${i}"]`);
    if (el) el.innerHTML = await md(c.turns[i].answer || "");
  };

  // ---------- Marking the words ----------
  // Wrap the selected words in a mark (each piece of text on its own, so a selection across paragraphs works too).
  const wrap = (range, id) => {
    const walker = document.createTreeWalker(range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.currentNode; n; n = walker.nextNode()) if (n.nodeType === 3 && range.intersectsNode(n) && n.textContent.trim()) nodes.push(n);
    nodes.forEach((n) => {
      let start = 0, end = n.length;
      if (n === range.startContainer) start = range.startOffset;
      if (n === range.endContainer) end = range.endOffset;
      if (end <= start) return;
      const mid = n.splitText(start);
      mid.splitText(end - start);
      const span = document.createElement("span");
      span.dataset.c = id;
      mid.replaceWith(span);
      span.append(mid);
    });
  };
  const focusCard = (id) => {
    const card = box.querySelector(`.nd-r[data-id="${CSS.escape(id)}"]`);
    card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    card?.querySelector("textarea")?.focus({ preventScroll: true });
  };

  const add = (range) => {
    const quote = range.toString().trim();
    if (!quote) return;
    const id = `c${Date.now().toString(36)}`;
    wrap(range, id);
    getSelection().removeAllRanges();
    cards.push({ id, quote: quote.slice(0, 600), at: Date.now(), turns: [] });
    open = true; active = id;
    draw(); changed(); keep();
    focusCard(id);
  };
  const write = (after) => {
    const id = `w${Date.now().toString(36)}`;
    writeAt.set(id, after || null);
    cards.push({ id, quote: after?.textContent.trim().slice(0, 80) || "", at: Date.now(), turns: [] });
    open = true; active = id;
    draw();
    focusCard(id);
  };
  const remove = (id) => {
    runs.get(id)?.stop.abort();
    runs.delete(id);
    unmark(id);
    writeAt.delete(id);
    cards = cards.filter((c) => c.id !== id);
    draw(); changed(); keep();
  };

  // ---------- Doing what a card asks ----------
  const send = async (c, ask, how, action = "") => {
    const t = { ask, mode: how, action, state: "working" };
    if (how === "answer") t.answer = "";
    c.turns.push(t);
    delete c.draftMode;
    const i = c.turns.length - 1, stop = new AbortController();
    runs.set(c.id, { stop });
    draw(); keep();
    try {
      if (how === "answer") {
        const around = blocksOf(c.id).map((b) => b.textContent).join("\n").slice(0, 4000);
        const earlier = c.turns.slice(0, i).filter((x) => x.answer).map((x) => `Q: ${x.ask}\nA: ${x.answer}`).join("\n\n");
        let n = 0;
        await ai.ask("comment", earlier ? `${earlier}\n\nNow: ${ask}` : ask, `${c.quote}\n\n(In: ${around})`, (text) => {
          t.answer = text;
          if (++n % 3 === 0) drawAnswer(c, i);
        }, stop);
        t.answer = t.answer.trim() || "No answer came back. Try asking another way.";
        t.state = "answered";
      } else {
        const ctrl = how === "write" ? await ai.write(ask, writeAt.get(c.id), stop)
          : await ai.request(action || "change", blocksOf(c.id), { instruction: action ? "" : ask, words: c.quote, stop });
        if (!ctrl) { t.state = stop.signal.aborted ? "undone" : "failed"; if (!stop.signal.aborted) t.error = "Papers didn't change anything. Try asking another way."; }
        else {
          t.state = "review";
          runs.set(c.id, { stop, ctrl });
          ctrl.settled.then((how2) => {
            runs.delete(c.id);
            if (!cards.includes(c)) return;
            if (how2 === "kept" && !c.turns.some((x) => x.answer)) { // done: the card goes, the change stays
              t.state = "kept"; unmark(c.id); writeAt.delete(c.id);
              cards = cards.filter((x) => x !== c);
              toast("Kept in your notes.");
            } else t.state = how2;
            draw(); changed(); keep();
          });
        }
      }
    } catch (err) {
      if (err.name === "AbortError") { t.state = t.answer ? "answered" : "undone"; }
      else { t.state = "failed"; t.error = `Couldn't do it: ${err.message}`; }
    }
    if (t.state !== "review") runs.delete(c.id);
    draw(); keep();
  };

  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const card = e.target.closest(".nd-r"), c = cards.find((x) => x.id === card?.dataset.id);
    const text = card?.querySelector("textarea").value.trim();
    if (!c || !text) return card?.querySelector("textarea")?.focus();
    if (writeAt.has(c.id)) return send(c, text, "write");
    const how = card.querySelector(".nd-r-mode [aria-pressed=true]")?.dataset.mode || "change";
    if (how === "change" && !blocksOf(c.id).length) return toast("The words of this card are on another page of your notes.");
    send(c, text, how);
  });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && e.target.matches("textarea")) { e.preventDefault(); e.target.form.requestSubmit(); }
    if (e.key === "Escape" && e.target.matches("textarea")) {
      const c = cards.find((x) => x.id === e.target.closest(".nd-r").dataset.id);
      if (c && !c.turns.length && !e.target.value.trim()) remove(c.id);
    }
  });
  // As you type, the card guesses what you want: a question is answered, anything else changes the notes.
  box.addEventListener("input", (e) => {
    if (!e.target.matches("textarea")) return;
    const card = e.target.closest(".nd-r"), c = cards.find((x) => x.id === card.dataset.id);
    if (!c || c.modePicked) return;
    const how = isQuestion(e.target.value) ? "answer" : "change";
    card.querySelectorAll(".nd-r-mode [data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === how)));
    c.draftMode = how;
  });
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-cx]")) { open = false; draw(); return; }
    const card = e.target.closest(".nd-r");
    if (!card) return;
    const c = cards.find((x) => x.id === card.dataset.id);
    if (!c) return;
    const run = runs.get(c.id);
    if (e.target.closest("[data-done]")) {
      if (run?.ctrl) run.ctrl.keep(); // done while a change waits: it stays
      return remove(c.id);
    }
    if (e.target.closest("[data-stop]")) return run?.stop.abort();
    if (e.target.closest("[data-more]")) { active = c.id; draw(); return focusCard(c.id); }
    if (e.target.closest("[data-keep]")) return run?.ctrl?.keep();
    if (e.target.closest("[data-undo]")) return run?.ctrl?.undo();
    const m = e.target.closest("[data-mode]");
    if (m) {
      c.modePicked = true; c.draftMode = m.dataset.mode;
      card.querySelectorAll(".nd-r-mode [data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b === m)));
      return card.querySelector("textarea")?.focus();
    }
    const q = e.target.closest("[data-quick]")?.dataset.quick;
    if (q) {
      if (!blocksOf(c.id).length) return toast("The words of this card are on another page of your notes.");
      return send(c, QUICK_NAME[q], "change", q);
    }
    if (e.target.closest("[data-add]")) {
      const answers = c.turns.filter((t) => t.answer).map((t) => t.answer).join("\n\n");
      const blocks = blocksOf(c.id);
      insert(answers, blocks[blocks.length - 1] || null);
      toast("Added to your notes.");
      return;
    }
    if (e.target.closest(".nd-r-quote")) {
      active = c.id;
      box.querySelectorAll(".nd-r").forEach((x) => x.classList.toggle("is-active", x === card));
      const a = anchors(c.id)[0];
      a?.scrollIntoView({ block: "center", behavior: "smooth" });
      anchors(c.id).forEach((s) => { s.classList.remove("is-flash"); void s.offsetWidth; s.classList.add("is-flash"); });
    }
  });
  // Clicking marked words opens their card.
  page.addEventListener("click", (e) => {
    const s = e.target.closest?.("span[data-c]");
    if (!s || !cards.some((c) => c.id === s.dataset.c)) return;
    active = s.dataset.c; open = true;
    draw();
    box.querySelector(`.nd-r[data-id="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  return {
    add,
    write,
    refresh: draw,
    toggle() { open = !open || mode === "page"; if (mode === "page" && !cards.length) toast("Select words in your notes, then Ask Papers."); draw(); },
    destroy() {
      clearTimeout(timer);
      runs.forEach((r) => { r.stop.abort(); r.ctrl?.keep(); });
      if (loaded) api(`/papers/${paperId}/notes-comments`, { method: "PUT", json: { comments: saved() } }).catch(() => {});
    },
  };
}
