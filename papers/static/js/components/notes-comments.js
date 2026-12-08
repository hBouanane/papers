// Comments on your notes: select words, Comment, write. Each comment is a thread beside the page (on the notes page a
// column at the right; in the reader's notes pane a list you open from the top bar, or by clicking marked words).
// In a thread you can reply, ask Papers (it answers in the thread), or have Papers make the change the comment asks
// for (the words' blocks rewritten, with Keep / Undo). Resolve removes the comment and its mark.
// Kept with the paper (papers/routes/notes.py, /notes-comments); the marks live in the page as span[data-c].
//
//   notesComments({ paperId, page, root, mode, changed, ai }) → { add(range), refresh(), toggle(), destroy() }
import { api, esc, toast } from "../core.js";
import { icon } from "../icons.js";

export function notesComments({ paperId, page, root, mode, changed, ai }) {
  const box = root.querySelector(".nd-comments"), count = root.querySelector(".nd-count");
  let comments = [], open = mode === "page", active = null, timer = 0, loaded = false;
  const keep = () => { if (!loaded) return; clearTimeout(timer); timer = setTimeout(() => api(`/papers/${paperId}/notes-comments`, { method: "PUT", json: { comments } }).catch(() => {}), 500); };
  api(`/papers/${paperId}/notes-comments`).then((d) => { comments = d.comments || []; loaded = true; draw(); }).catch(() => {});

  const anchors = (id) => [...page.querySelectorAll(`span[data-c="${CSS.escape(id)}"]`)];
  const when = (t) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const draw = () => {
    count.textContent = comments.length ? String(comments.length) : "";
    box.hidden = !open || (mode === "page" && !comments.length);
    root.classList.toggle("has-comments", !box.hidden);
    if (box.hidden) return;
    box.innerHTML = `<div class="nd-c-head"><span>Comments</span>${mode === "pane" ? `<button type="button" class="icon-button small" data-cx title="Close" aria-label="Close the comments">${icon("close", 13)}</button>` : ""}</div>`
      + (comments.length ? comments.map((c) => `<article class="nd-c${c.id === active ? " is-active" : ""}${anchors(c.id).length ? "" : " is-elsewhere"}" data-id="${esc(c.id)}">
        <blockquote class="nd-c-quote">${esc(c.quote.length > 140 ? c.quote.slice(0, 138) + "…" : c.quote)}</blockquote>
        ${c.items.map((it) => `<div class="nd-c-item is-${it.who}"><span class="nd-c-who">${it.who === "papers" ? `${icon("sparkle", 12)} Papers` : "You"}
          <time>${when(it.at)}</time></span><p>${esc(it.text)}</p></div>`).join("")}
        <form class="nd-c-reply"><textarea rows="1" placeholder="${c.items.length ? "Reply, or ask Papers…" : "Your comment…"}" aria-label="Reply"></textarea>
          <div class="nd-c-actions"><button type="submit" class="button small">${c.items.length ? "Reply" : "Comment"}</button>
            <button type="button" class="button quiet small" data-ask title="Papers answers here">${icon("sparkle", 13)} Ask Papers</button>
            <button type="button" class="button quiet small" data-change title="Papers changes the notes as this comment says">Make the change</button>
            <button type="button" class="icon-button small" data-resolve title="Resolve: remove the comment and its mark" aria-label="Resolve">${icon("check", 14)}</button></div></form>
      </article>`).join("") : `<p class="nd-c-none">Select words in your notes, then Comment.</p>`);
  };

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

  const add = (range) => {
    const quote = range.toString().trim();
    if (!quote) return;
    const id = `c${Date.now().toString(36)}`;
    wrap(range, id);
    getSelection().removeAllRanges();
    comments.push({ id, quote: quote.slice(0, 600), at: Date.now(), items: [] });
    open = true; active = id;
    draw(); changed(); keep();
    box.querySelector(`.nd-c[data-id="${id}"] textarea`)?.focus();
  };
  const remove = (id) => {
    anchors(id).forEach((s) => s.replaceWith(...s.childNodes));
    comments = comments.filter((c) => c.id !== id);
    draw(); changed(); keep();
  };
  const blocksOf = (id) => {
    const set = new Set();
    anchors(id).forEach((s) => { let el = s; while (el && el.parentNode !== page) el = el.parentNode; if (el) set.add(el); });
    return [...set];
  };

  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const card = e.target.closest(".nd-c"), c = comments.find((x) => x.id === card.dataset.id);
    const text = card.querySelector("textarea").value.trim();
    if (!c || !text) return;
    c.items.push({ who: "you", text, at: Date.now() });
    draw(); keep();
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && e.target.matches("textarea")) { e.preventDefault(); e.target.form.requestSubmit(); } });
  box.addEventListener("click", async (e) => {
    if (e.target.closest("[data-cx]")) { open = false; draw(); return; }
    const card = e.target.closest(".nd-c");
    if (!card) return;
    const c = comments.find((x) => x.id === card.dataset.id);
    if (!c) return;
    if (e.target.closest("[data-resolve]")) return remove(c.id);
    const typed = card.querySelector("textarea").value.trim();
    const lastYours = typed || [...c.items].reverse().find((it) => it.who === "you")?.text || "";
    if (e.target.closest("[data-ask]")) {
      if (typed) c.items.push({ who: "you", text: typed, at: Date.now() });
      if (!lastYours) return toast("Write your question first.");
      draw();
      const pending = { who: "papers", text: "Thinking…", at: Date.now() };
      c.items.push(pending); draw();
      try {
        const around = blocksOf(c.id).map((b) => b.textContent).join("\n").slice(0, 4000);
        pending.text = (await ai.ask("comment", lastYours, `${c.quote}\n\n(In: ${around})`)).trim() || "No answer came back.";
      } catch (err) { pending.text = `Couldn't answer: ${err.message}`; }
      pending.at = Date.now();
      draw(); keep();
      return;
    }
    if (e.target.closest("[data-change]")) {
      if (!lastYours) return toast("Write in the comment what should change.");
      const blocks = blocksOf(c.id);
      if (!blocks.length) return toast("The words of this comment are on another page of your notes.");
      if (typed) c.items.push({ who: "you", text: typed, at: Date.now() });
      c.items.push({ who: "papers", text: "Changing the notes as asked (keep or undo it in the page).", at: Date.now() });
      draw(); keep();
      ai.change(blocks, lastYours);
      return;
    }
    if (!e.target.closest("textarea, button")) { active = c.id; draw(); anchors(c.id)[0]?.scrollIntoView({ block: "center", behavior: "smooth" }); }
  });
  // Clicking marked words opens their thread.
  page.addEventListener("click", (e) => {
    const s = e.target.closest?.("span[data-c]");
    if (!s) return;
    active = s.dataset.c; open = true;
    draw();
    box.querySelector(`.nd-c[data-id="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  return {
    add,
    refresh: draw,
    toggle() { open = !open || mode === "page"; if (mode === "page" && !comments.length) toast("Select words in your notes, then Comment."); draw(); },
    destroy() { clearTimeout(timer); if (loaded) api(`/papers/${paperId}/notes-comments`, { method: "PUT", json: { comments } }).catch(() => {}); },
  };
}
