// A paper's notes page, like a Notion page: a clean page you write on freely. Select some text and a small bar floats
// above it (text style, bold, italic, underline, strikethrough, highlight, link, lists, code, quote); undo and redo
// are Ctrl+Z and Ctrl+Y.
// Saved as you type (a moment after you stop); its text is searched by Recall and Ask too (papers/routes/notes.py).
//
//   notesDoc(box, paperId)   draws it in box; returns { destroy }
import { api, esc } from "../core.js";
import { icon } from "../icons.js";

// What a notes page may contain: the formatting the bar makes, nothing that runs or loads.
const KEEP = new Set(["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "H2", "H3", "UL", "OL", "LI", "A", "CODE", "PRE",
  "BLOCKQUOTE", "MARK", "SPAN"]);
export function clean(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const walk = (node) => {
    for (const el of [...node.children]) {
      if (!KEEP.has(el.tagName)) { el.replaceWith(...(["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(el.tagName) ? [] : el.childNodes)); continue; }
      const href = el.tagName === "A" ? el.getAttribute("href") || "" : "";
      for (const a of [...el.attributes]) el.removeAttribute(a.name);
      if (/^https?:\/\//i.test(href)) { el.setAttribute("href", href); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener"); }
      walk(el);
    }
  };
  const root = doc.body.firstElementChild;
  walk(root);
  return root.innerHTML;
}

const TOOLS = [
  ["bold", "Bold (Ctrl+B)", () => document.execCommand("bold")],
  ["italic", "Italic (Ctrl+I)", () => document.execCommand("italic")],
  ["underline", "Underline (Ctrl+U)", () => document.execCommand("underline")],
  ["strike", "Strikethrough", () => document.execCommand("strikeThrough")],
  ["highlighter", "Highlight", () => document.execCommand("hiliteColor", false, "rgba(255, 208, 0, .42)")],
  null,
  ["link", "Link", () => {
    const url = prompt("Link to (https://…)");
    if (url && /^https?:\/\//i.test(url.trim())) document.execCommand("createLink", false, url.trim());
  }],
  ["list", "Bulleted list", () => document.execCommand("insertUnorderedList")],
  ["listol", "Numbered list", () => document.execCommand("insertOrderedList")],
  ["code", "Code", () => document.execCommand("formatBlock", false, "PRE")],
  ["quote", "Quote", () => document.execCommand("formatBlock", false, "BLOCKQUOTE")],
];

// docked: the bar stays at the bottom of the notes (their own pane, like Anara's); otherwise it floats over a selection.
export function notesDoc(box, paperId, { docked = false } = {}) {
  box.innerHTML = `<div class="nd">
    <div class="nd-page guide-doc" contenteditable="true" spellcheck="true" aria-label="Your notes on this paper"
      data-placeholder="Write your notes… Select text to format it."></div>
    <span class="nd-saved faint" role="status"></span>
  </div>`;
  const page = box.querySelector(".nd-page"), saved = box.querySelector(".nd-saved");
  // The floating bar, kept on <body> so the panel's edges don't cut it off.
  const bar = document.createElement("div");
  bar.className = "nd-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Formatting");
  bar.hidden = !docked;
  if (docked) bar.classList.add("is-docked");
  bar.innerHTML = `<select class="nd-style" aria-label="Text style" title="Text style">
      <option value="P">Text</option><option value="H2">Heading</option><option value="H3">Subheading</option></select>
    <span class="nd-sep" aria-hidden="true"></span>
    ${docked ? `<button type="button" class="nd-tool" data-cmd="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${icon("undo", 15)}</button>
      <button type="button" class="nd-tool" data-cmd="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${icon("redo", 15)}</button>
      <span class="nd-sep" aria-hidden="true"></span>` : ""}
    ${TOOLS.map((t, i) => (t ? `<button type="button" class="nd-tool" data-tool="${i}" title="${esc(t[1])}" aria-label="${esc(t[1])}">${icon(t[0], 15)}</button>`
      : `<span class="nd-sep" aria-hidden="true"></span>`)).join("")}`;
  (docked ? box.querySelector(".nd") : document.body).append(bar);
  const style = bar.querySelector(".nd-style");
  document.execCommand("defaultParagraphSeparator", false, "p");
  let timer = 0, last = "";
  api(`/papers/${paperId}/notes-doc`).then(({ html }) => { last = html; page.innerHTML = clean(html); }).catch(() => {});
  const save = async () => {
    const html = clean(page.innerHTML);
    if (html === last) return;
    saved.textContent = "Saving…";
    try { await api(`/papers/${paperId}/notes-doc`, { method: "PUT", json: { html } }); last = html; saved.textContent = "Saved"; }
    catch { saved.textContent = "Not saved: is Papers still running?"; }
  };
  page.addEventListener("input", () => { clearTimeout(timer); saved.textContent = ""; timer = setTimeout(save, 800); });
  page.addEventListener("blur", save);
  bar.addEventListener("mousedown", (e) => { if (!e.target.closest("select")) e.preventDefault(); }); // keep the selection
  bar.addEventListener("click", (e) => {
    const cmd = e.target.closest("[data-cmd]");
    if (cmd) { page.focus(); document.execCommand(cmd.dataset.cmd); page.dispatchEvent(new Event("input")); return; }
    const b = e.target.closest("[data-tool]");
    if (!b) return;
    if (docked) page.focus();
    TOOLS[b.dataset.tool][2]();
    page.dispatchEvent(new Event("input"));
    place();
  });
  let kept = null; // the selection, while the style box has the focus
  style.addEventListener("focus", () => { const sel = document.getSelection(); kept = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null; });
  style.addEventListener("change", () => {
    page.focus();
    if (kept) { const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(kept); }
    document.execCommand("formatBlock", false, style.value);
    page.dispatchEvent(new Event("input"));
  });
  // Show the bar above the selected text, while some is selected in the page.
  const place = () => {
    if (!page.isConnected) return api_.destroy(); // the page went away (another tab, another page): tidy up
    const sel = document.getSelection();
    if (document.activeElement === style) return;
    if (docked) { // it stays put: only the style box follows where you are
      if (sel.rangeCount && page.contains(sel.anchorNode)) {
        const v = (document.queryCommandValue("formatBlock") || "p").toUpperCase();
        style.value = ["H2", "H3"].includes(v) ? v : "P";
      }
      return;
    }
    if (!sel.rangeCount || sel.isCollapsed || !page.contains(sel.anchorNode)) { bar.hidden = true; return; }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) { bar.hidden = true; return; }
    bar.hidden = false;
    const w = bar.offsetWidth, h = bar.offsetHeight;
    bar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    bar.style.top = `${r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8}px`;
    const v = (document.queryCommandValue("formatBlock") || "p").toUpperCase();
    style.value = ["H2", "H3"].includes(v) ? v : "P";
  };
  document.addEventListener("selectionchange", place);
  const hide = () => { if (!docked) bar.hidden = true; };
  addEventListener("scroll", hide, true);
  const api_ = {
    destroy() {
      clearTimeout(timer); save();
      document.removeEventListener("selectionchange", place);
      removeEventListener("scroll", hide, true);
      bar.remove();
    },
  };
  return api_;
}
