// Papers in the notes: asked to write something, or to change a part (improve, shorten, explain, make a table or a
// chart, fill a table from the paper, draw a diagram). It writes in front of you: a placeholder says what's coming
// where it will land, fills as the answer comes, then becomes ordinary blocks, marked with a thin ink line and a
// Keep / Undo bar until you choose (Undo puts back what was there).
//
//   notesAI({ paperId, page, markdown, changed, prepare, currentBlock, status })
//     → { write(instruction, after), onSelection(action, range), onBlocks(action, blocks), fillTable(table),
//         diagram(what, at, { replace }), ask(action, instruction, selection) → text, destroy }
import { esc, toast } from "../core.js";
import { icon } from "../icons.js";
import { streamEvents } from "../chat/stream.js";
import { fromMarkdown, toMarkdown } from "./notes-blocks.js";

const DOING = {
  write: "Writing", improve: "Improving the writing", shorten: "Making it shorter", explain: "Explaining it",
  table: "Making a table", chart: "Making a chart", diagram: "Drawing a diagram", fill: "Filling the table from the paper",
  change: "Changing it as you asked",
};

export function notesAI({ paperId, page, markdown, changed, prepare }) {
  let group = 0;
  const live = new Set(); // the answers being followed (each can be stopped on its own)

  // Ask and follow the answer. Returns the whole text (or throws). `stop` (an AbortController) stops it.
  const ask = async (action, instruction = "", selection = "", onText = () => {}, stop = new AbortController()) => {
    live.add(stop);
    let text = "";
    try {
      await streamEvents(`/papers/${paperId}/notes-ai`, { action, instruction, selection, notes: markdown().slice(0, 60000) },
        (type, msg) => { if (type === "text") { text += msg.text; onText(text); } }, { signal: stop.signal });
    } finally { live.delete(stop); }
    return text;
  };

  // A placeholder where the new part will land: what's coming, then the answer as it's written.
  const placeholder = (label, after, before = null, stop) => {
    const el = document.createElement("div");
    el.dataset.ai = "pending";
    el.className = "nd-pending";
    el.setAttribute("contenteditable", "false");
    el.innerHTML = `<p class="nd-pending-label">${icon("sparkle", 14)}<span>${esc(label)}…</span><button type="button" class="nd-pending-stop">Stop</button></p><div class="nd-pending-body"></div>`;
    if (before) before.before(el); else if (after && after.parentNode === page) after.after(el); else page.append(el);
    el.querySelector(".nd-pending-stop").onclick = () => stop.abort();
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return el;
  };
  let render = null;
  const preview = async (el, text) => {
    render ??= (await import("../chat/render.js")).renderAnswer;
    el.querySelector(".nd-pending-body").innerHTML = render(text, { streaming: true });
  };

  // The answer becomes blocks, marked until you Keep or Undo it (Undo puts `originals` back).
  // Returns { keep(), undo(), settled: Promise<"kept" | "undone"> }, so a request beside the page can offer the same.
  const land = async (el, text, originals = []) => {
    const html = await fromMarkdown(text.trim());
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const nodes = [...tpl.content.childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
    if (!nodes.length) { el.remove(); toast("Papers didn't write anything. Try asking another way."); return null; }
    const id = `g${++group}`;
    nodes.forEach((n) => { if (n.nodeType === 1) n.dataset.aiNew = id; });
    const review = document.createElement("div");
    review.className = "nd-review";
    review.dataset.ai = "pending";
    review.setAttribute("contenteditable", "false");
    review.innerHTML = `<span>${icon("sparkle", 13)} Written by Papers</span><button type="button" data-keep>Keep</button><button type="button" data-undo>Undo</button>`;
    el.replaceWith(...nodes, review);
    const kept = originals.map((o) => o.cloneNode(true));
    let settle;
    const settled = new Promise((res) => { settle = res; });
    const keep = () => { if (!review.isConnected) return; page.querySelectorAll(`[data-ai-new="${id}"]`).forEach((n) => delete n.dataset.aiNew); review.remove(); changed(); settle("kept"); };
    const undo = () => {
      if (!review.isConnected) return;
      page.querySelectorAll(`[data-ai-new="${id}"]`).forEach((n) => n.remove());
      kept.forEach((o) => review.before(o));
      review.remove();
      prepare(); changed(); settle("undone");
    };
    review.querySelector("[data-keep]").onclick = keep;
    review.querySelector("[data-undo]").onclick = undo;
    prepare(); changed();
    nodes.find((n) => n.nodeType === 1)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return { keep, undo, settled };
  };

  // Run one change: a placeholder, the answer streaming into it, then the result landing (or the old part back).
  // Resolves to the Keep / Undo handle, or null when nothing landed. `stop` stops it.
  const run = async (action, { instruction = "", selection = "", after = null, replace = [], stop = new AbortController() }) => {
    const label = action === "write" ? `Writing: ${instruction.length > 60 ? instruction.slice(0, 58) + "…" : instruction}` : DOING[action] || "Writing";
    const first = replace[0];
    const el = placeholder(label, after, first, stop);
    // While it writes, the part being changed is shown faded under the placeholder (it comes back on Undo or failure).
    replace.forEach((b) => b.classList.add("is-replacing"));
    try {
      const text = await ask(action, instruction, selection, (t) => preview(el, t), stop);
      const originals = replace.map((b) => { b.classList.remove("is-replacing"); return b; });
      if (!text.trim()) { el.remove(); toast("Papers didn't write anything. Try asking another way."); return null; }
      const keepOld = ["explain", "chart"].includes(action); // these go under the part, which stays
      if (!keepOld) originals.forEach((b) => b.remove());
      return await land(el, text, keepOld ? [] : originals);
    } catch (err) {
      replace.forEach((b) => b.classList.remove("is-replacing"));
      el.remove();
      if (err.name !== "AbortError") toast(err.message);
      return null;
    }
  };

  const blocksOf = (range) => {
    const top = (n) => { let el = n.nodeType === 3 ? n.parentNode : n; while (el && el.parentNode !== page) el = el.parentNode; return el; };
    const a = top(range.startContainer), b = top(range.endContainer);
    if (!a || !b) return [];
    const out = [];
    for (let el = a; el; el = el.nextElementSibling) { out.push(el); if (el === b) break; }
    return out;
  };
  const asMarkdown = (blocks) => { const div = document.createElement("div"); blocks.forEach((b) => div.append(b.cloneNode(true))); return toMarkdown(div); };

  return {
    ask,
    write: (instruction, after, stop) => run("write", { instruction, after, stop }),
    onBlocks: (action, blocks) => {
      if (!blocks.length) return;
      const selection = asMarkdown(blocks);
      if (["explain", "chart"].includes(action)) return run(action, { selection, after: blocks[blocks.length - 1] });
      run(action, { selection, replace: blocks });
    },
    onSelection(action, range) {
      const blocks = blocksOf(range);
      if (!blocks.length) return;
      // Explain and chart answer about exactly what's selected; the others rewrite the whole blocks it touches.
      if (["explain", "chart"].includes(action)) return run(action, { selection: range.toString() || asMarkdown(blocks), after: blocks[blocks.length - 1] });
      run(action, { selection: asMarkdown(blocks), replace: blocks });
    },
    fillTable: (table) => run("fill", { selection: asMarkdown([table]), replace: [table] }),
    diagram: (what, at, { replace = false } = {}) => run("diagram", { instruction: what, ...(replace ? { replace: [at] } : { after: at }) }),
    // A request beside the page (components/notes-comments.js): `action` on the blocks its words are in (`instruction`
    // says how), or on exactly those words for explain and chart, which go under them.
    request(action, blocks, { instruction = "", words = "", stop } = {}) {
      if (!blocks.length) return Promise.resolve(null);
      if (["explain", "chart"].includes(action)) return run(action, { instruction, selection: words || asMarkdown(blocks), after: blocks[blocks.length - 1], stop });
      return run(action, { instruction, selection: asMarkdown(blocks), replace: blocks, stop });
    },
    destroy() { live.forEach((c) => c.abort()); },
  };
}
