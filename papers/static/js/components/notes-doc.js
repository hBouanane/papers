// A paper's notes page: one document you write freely beside the paper, with a small formatting bar like a notes
// app (text style, undo and redo, bold, italic, underline, strikethrough, highlight, link, lists, code, quote).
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
  ["undo", "Undo (Ctrl+Z)", () => document.execCommand("undo")],
  ["redo", "Redo (Ctrl+Y)", () => document.execCommand("redo")],
  null,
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

export function notesDoc(box, paperId) {
  box.innerHTML = `<div class="nd">
    <div class="nd-bar" role="toolbar" aria-label="Formatting">
      <select class="nd-style" aria-label="Text style" title="Text style">
        <option value="P">Text</option><option value="H2">Heading</option><option value="H3">Subheading</option></select>
      ${TOOLS.map((t, i) => (t ? `<button type="button" class="nd-tool" data-tool="${i}" title="${esc(t[1])}" aria-label="${esc(t[1])}">${icon(t[0], 16)}</button>`
        : `<span class="nd-sep" aria-hidden="true"></span>`)).join("")}
      <span class="nd-saved faint" role="status"></span>
      <button type="button" class="nd-tool nd-pin" aria-pressed="false" title="Keep this bar shown" aria-label="Keep this bar shown">${icon("panel", 15)}</button>
    </div>
    <div class="nd-page guide-doc" contenteditable="true" spellcheck="true" aria-label="Your notes on this paper"
      data-placeholder="Your notes on this paper: what it says, what you think, what to check…"></div>
  </div>`;
  // The bar shows when you point at the notes (or type in them); pinned, it stays.
  const nd = box.querySelector(".nd"), pin = box.querySelector(".nd-pin");
  const setPinned = (on) => { nd.classList.toggle("is-pinned", on); pin.setAttribute("aria-pressed", String(on)); pin.title = on ? "Hide this bar until you point at the notes" : "Keep this bar shown"; };
  try { setPinned(localStorage.getItem("papers.notesBar") !== "auto"); } catch { setPinned(true); }
  pin.addEventListener("click", (e) => {
    e.stopPropagation();
    const on = !nd.classList.contains("is-pinned");
    setPinned(on);
    try { localStorage.setItem("papers.notesBar", on ? "pinned" : "auto"); } catch { /* this visit */ }
  });
  const page = box.querySelector(".nd-page"), saved = box.querySelector(".nd-saved"), style = box.querySelector(".nd-style");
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
  box.querySelector(".nd-bar").addEventListener("mousedown", (e) => { if (e.target.closest(".nd-tool")) e.preventDefault(); }); // keep the selection
  box.querySelector(".nd-bar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tool]");
    if (!b) return;
    page.focus();
    TOOLS[b.dataset.tool][2]();
    page.dispatchEvent(new Event("input"));
  });
  style.addEventListener("change", () => { page.focus(); document.execCommand("formatBlock", false, style.value); page.dispatchEvent(new Event("input")); });
  // The style box follows where you are (a heading shows "Heading")
  const follow = () => {
    if (!page.contains(document.getSelection()?.anchorNode)) return;
    const v = (document.queryCommandValue("formatBlock") || "p").toUpperCase();
    style.value = ["H2", "H3"].includes(v) ? v : "P";
  };
  document.addEventListener("selectionchange", follow);
  return { destroy() { clearTimeout(timer); save(); document.removeEventListener("selectionchange", follow); } };
}
