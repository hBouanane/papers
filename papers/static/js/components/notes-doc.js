// A paper's notes: a page you write on like a document, beside the paper (the reader's notes pane) or on its own
// (the notes page, /papers/:id/notes).
//
// Writing: select text and a small bar floats above it (style, bold, italic, underline, strikethrough, highlight, link,
// comment, and Ask Papers: improve, shorten, explain, make a table, make a chart). Type / for any block (headings,
// lists, a checklist, quote, callout, code, divider, table, chart, diagram, formula, a figure or a quote from the paper,
// a link to another paper, a word from the paper's vocabulary). Markdown works as you type (# , - , 1. , [] , > , ```).
// Point at a block for its grip: drag it to move it, click it for its menu, + to add a block under it.
// Tabs split the notes into pages (Summary, Method…). The box at the foot asks Papers to write or change the notes
// (components/notes-ai.js); comments sit beside the words they're about (components/notes-comments.js).
// Saved as you type; its text is searched by Recall and Ask too (papers/routes/notes.py).
//
//   notesDoc(box, paperId, { mode: "pane" | "page", onJump(page) })
//     → { destroy, addQuote(text, page), addMarkdown(md, label), ready }
import { api, esc, go, toast } from "../core.js";
import { icon } from "../icons.js";
import { clean, drawBlocks, joinTabs, splitTabs, tableToChart, TEMPLATES, toMarkdown } from "./notes-blocks.js";
import { notesAI } from "./notes-ai.js";
import { notesComments } from "./notes-comments.js";
import { createRail } from "../rail.js";

export { clean } from "./notes-blocks.js";

const STYLES = [["P", "Text"], ["H2", "Heading"], ["H3", "Subheading"]];
const exec = (cmd, value = null) => document.execCommand(cmd, false, value);
const TOP = (page, node) => { // the block (a child of the page) a node is in
  let el = node?.nodeType === 3 ? node.parentNode : node;
  while (el && el.parentNode !== page) el = el.parentNode;
  return el && el.parentNode === page ? el : null;
};

export function notesDoc(box, paperId, { mode = "pane", onJump = () => {}, onClose = null } = {}) {
  box.innerHTML = `<div class="nd is-${mode}">
    <div class="nd-top">
      <nav class="nd-tabs" role="tablist" aria-label="Pages of your notes"></nav>
      <span class="nd-status" role="status"></span>
      ${mode === "pane" ? `<button type="button" class="icon-button" data-more="page" title="Open as a full page" aria-label="Open as a full page">${icon("expand", 16)}</button>` : ""}
      <button type="button" class="icon-button nd-comments-btn" title="Comments" aria-label="Comments">${icon("compose", 16)}<span class="nd-count"></span></button>
      <details class="menu nd-more"><summary class="icon-button" title="More" aria-label="More">${icon("more", 16)}</summary>
        <div class="menu-list sheet nd-more-list">
          ${mode === "pane" ? `<button type="button" data-more="page">${icon("expand", 15)} Open as a page</button>` : `<button type="button" data-more="reader">${icon("document", 15)} Read beside the paper</button>`}
          <button type="button" data-more="md">${icon("download", 15)} Export as Markdown</button>
          <button type="button" data-more="print">${icon("download", 15)} Print or save as PDF</button>
        </div></details>
      ${onClose ? `<button type="button" class="icon-button nd-close" title="Close the notes" aria-label="Close the notes">${icon("close", 16)}</button>` : ""}
    </div>
    <div class="nd-body">
      <div class="nd-scroll">
        <div class="nd-start" hidden><p class="nd-start-title">Start with</p>
          <div class="nd-start-list">${Object.entries(TEMPLATES).map(([k, t]) => `<button type="button" data-template="${k}">${icon("document", 16)}<span>${esc(t.name)}</span></button>`).join("")}
            <button type="button" data-template="">${icon("edit", 16)}<span>A blank page</span></button></div></div>
        <div class="nd-page" contenteditable="true" spellcheck="true" aria-label="Your notes on this paper"
          data-placeholder="Write, or type / for headings, tables, charts, figures…"></div>
      </div>
      ${mode === "pane" ? `<nav class="nd-rail" aria-label="Your headings"></nav>` : ""}
      <aside class="nd-comments" aria-label="Comments" hidden></aside>
    </div>
    <form class="nd-ask composer-box">
      <button type="button" class="icon-button nd-ask-add" title="Add a block" aria-label="Add a block">${icon("plus", 17)}</button>
      <input class="nd-ask-input" autocomplete="off" placeholder="Ask Papers to write or change these notes…" aria-label="Ask Papers to write or change these notes">
      <button class="composer-send" title="Ask (Enter)" aria-label="Ask">${icon("send", 16)}</button>
    </form>
  </div>`;
  const root = box.querySelector(".nd"), page = root.querySelector(".nd-page"), status = root.querySelector(".nd-status");
  const tabsEl = root.querySelector(".nd-tabs"), start = root.querySelector(".nd-start"), scroll = root.querySelector(".nd-scroll");
  exec("defaultParagraphSeparator", "p");

  // ---------- Keeping it ----------
  let tabs = [{ name: "Notes", html: "" }], active = 0, last = null, timer = 0, loaded = false;
  const words = () => tabs.map((t, i) => (i === active ? page.innerText : new DOMParser().parseFromString(t.html, "text/html").body.innerText))
    .join(" ").split(/\s+/).filter(Boolean).length;
  const showStatus = (text) => { const n = words(); status.textContent = `${text ? `${text} · ` : ""}${n} word${n === 1 ? "" : "s"}`; };
  const snapshot = () => { tabs[active].html = clean(page.innerHTML); return joinTabs(tabs); };
  const save = async () => {
    if (!loaded) return;
    const html = snapshot();
    if (html === last) return;
    showStatus("Saving…");
    try { await api(`/papers/${paperId}/notes-doc`, { method: "PUT", json: { html } }); last = html; showStatus("Saved"); }
    catch { showStatus("Not saved: is Papers still running?"); }
  };
  // In the pane, a rail beside the page in place of its scrollbar (as beside the paper and the chat): your headings.
  let rail = null, railTimer = 0;
  const railEl = root.querySelector(".nd-rail");
  const drawRail = () => {
    if (!railEl) return;
    if (!rail) rail = createRail(railEl, root.querySelector(".nd-scroll"), { items: () => [...page.querySelectorAll(":scope > h2, :scope > h3")].map((el) => ({ el, label: el.textContent.trim() || "Untitled", kind: "section" })) });
    rail.refresh();
  };
  const changed = () => { clearTimeout(timer); showStatus(""); timer = setTimeout(save, 800); drawStart(); clearTimeout(railTimer); railTimer = setTimeout(drawRail, 300); };

  // ---------- Tabs ----------
  const drawTabs = () => {
    tabsEl.innerHTML = tabs.map((t, i) => `<button type="button" role="tab" class="nd-tab" data-tab="${i}" aria-selected="${i === active}"
        title="Double-click to rename">${esc(t.name)}${tabs.length > 1 && i === active ? `<span class="nd-tab-x" data-tab-x="${i}" title="Delete this page" aria-label="Delete this page">${icon("close", 12)}</span>` : ""}</button>`).join("")
      + `<button type="button" class="nd-tab-add" title="Add a page to your notes" aria-label="Add a page">${icon("plus", 14)}</button>`;
  };
  const showTab = (i) => {
    if (loaded) tabs[active].html = clean(page.innerHTML);
    active = i;
    page.innerHTML = clean(tabs[i].html);
    drawTabs();
    prepare();
    drawStart();
  };
  tabsEl.addEventListener("click", async (e) => {
    const x = e.target.closest("[data-tab-x]");
    if (x) {
      const i = Number(x.dataset.tabX);
      if (!confirm(`Delete the page "${tabs[i].name}" of your notes?`)) return;
      tabs.splice(i, 1);
      active = Math.min(active, tabs.length - 1);
      page.innerHTML = clean(tabs[active].html);
      drawTabs(); prepare(); changed(); return;
    }
    const t = e.target.closest("[data-tab]");
    if (t) return showTab(Number(t.dataset.tab));
    if (e.target.closest(".nd-tab-add")) {
      tabs[active].html = clean(page.innerHTML);
      tabs.push({ name: `Page ${tabs.length + 1}`, html: "" });
      if (tabs[0].name === "Notes" && tabs.length === 2) tabs[0].name = "Notes";
      showTab(tabs.length - 1);
      changed();
      renameTab(tabs.length - 1);
    }
  });
  const renameTab = (i) => {
    const b = tabsEl.querySelector(`[data-tab="${i}"]`);
    if (!b) return;
    const input = Object.assign(document.createElement("input"), { className: "nd-tab-name", value: tabs[i].name });
    b.replaceWith(input);
    input.select();
    const done = (keep) => { if (keep && input.value.trim()) tabs[i].name = input.value.trim().slice(0, 40); drawTabs(); changed(); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
    input.addEventListener("blur", () => done(true), { once: true });
  };
  tabsEl.addEventListener("dblclick", (e) => { const t = e.target.closest("[data-tab]"); if (t) renameTab(Number(t.dataset.tab)); });

  // ---------- Starting a page: a template or a blank page ----------
  const drawStart = () => { start.hidden = !(loaded && !page.textContent.trim() && !page.querySelector("figure, table, hr, li")); };
  start.addEventListener("click", (e) => {
    const b = e.target.closest("[data-template]");
    if (!b) return;
    const t = TEMPLATES[b.dataset.template];
    if (t) { page.innerHTML = t.html; if (tabs.length === 1 && tabs[0].name === "Notes") { /* one page: keep its name */ } }
    start.hidden = true;
    page.focus();
    placeCaret(page.querySelector("p, li") || page, 0);
    changed();
  });

  // ---------- Loading ----------
  let markReady;
  const ready = new Promise((resolve) => { markReady = resolve; });
  api(`/papers/${paperId}/notes-doc`).then(({ html }) => {
    last = html;
    tabs = splitTabs(html);
    active = 0;
    page.innerHTML = clean(tabs[0].html);
    loaded = true;
    drawTabs(); prepare(); drawStart(); showStatus("");
    markReady();
  }).catch(() => { loaded = true; drawTabs(); drawStart(); markReady(); });

  // The blocks drawn from a spec (charts, diagrams, formulas), and figures and quotes that lead to their page.
  const prepare = () => {
    drawBlocks(page, { onCite: () => {} });
    setTimeout(drawRail, 0);
    page.querySelectorAll("figure[data-kind=figure] img").forEach((img) => (img.title = "Go to this figure in the paper"));
    comments?.refresh();
  };

  // ---------- Small helpers ----------
  const placeCaret = (node, offset = 0) => {
    const r = document.createRange();
    try { r.setStart(node, Math.min(offset, node.nodeType === 3 ? node.length : node.childNodes.length)); } catch { return; }
    r.collapse(true);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  };
  const currentBlock = () => { const s = getSelection(); return s.rangeCount ? TOP(page, s.anchorNode) : null; };
  const insertBlocks = (html, after = currentBlock()) => {
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const nodes = [...tpl.content.childNodes];
    if (after && after.parentNode === page) {
      const empty = after.tagName === "P" && !after.textContent.trim() && !after.querySelector("img");
      after.after(...nodes);
      if (empty) after.remove();
    } else page.append(...nodes);
    if (!nodes.length) return [];
    if (!(nodes[nodes.length - 1].nextSibling)) page.append(Object.assign(document.createElement("p"), { innerHTML: "<br>" }));
    prepare();
    changed();
    return nodes;
  };
  const setBlock = (tag, block = currentBlock()) => {
    if (!block) { exec("formatBlock", tag); return; }
    if (["UL", "OL"].includes(tag) || tag === "TASKS") {
      const list = document.createElement(tag === "OL" ? "ol" : "ul");
      if (tag === "TASKS") list.dataset.kind = "tasks";
      const li = document.createElement("li");
      li.innerHTML = block.innerHTML || "<br>";
      list.append(li);
      block.replaceWith(list);
      placeCaret(li, li.childNodes.length);
    } else {
      const el = document.createElement(tag === "CALLOUT" ? "aside" : tag.toLowerCase());
      if (tag === "CALLOUT") el.dataset.kind = "callout";
      el.innerHTML = block.tagName === "UL" || block.tagName === "OL" ? [...block.children].map((li) => li.innerHTML).join("<br>") : block.innerHTML || "<br>";
      block.replaceWith(el);
      placeCaret(el, el.childNodes.length);
    }
    changed();
  };
  const markdownOf = () => toMarkdown(page);

  // ---------- The floating bar over a selection ----------
  const bar = document.createElement("div");
  bar.className = "nd-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Formatting");
  bar.hidden = true;
  bar.innerHTML = `<select class="nd-style" aria-label="Text style" title="Text style">${STYLES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
    <span class="nd-sep"></span>
    <button type="button" class="nd-tool" data-cmd="bold" title="Bold (Ctrl+B)" aria-label="Bold">${icon("bold", 15)}</button>
    <button type="button" class="nd-tool" data-cmd="italic" title="Italic (Ctrl+I)" aria-label="Italic">${icon("italic", 15)}</button>
    <button type="button" class="nd-tool" data-cmd="underline" title="Underline (Ctrl+U)" aria-label="Underline">${icon("underline", 15)}</button>
    <button type="button" class="nd-tool" data-cmd="strikeThrough" title="Strikethrough" aria-label="Strikethrough">${icon("strike", 15)}</button>
    <button type="button" class="nd-tool" data-cmd="mark" title="Highlight" aria-label="Highlight">${icon("highlighter", 15)}</button>
    <button type="button" class="nd-tool" data-cmd="link" title="Link" aria-label="Link">${icon("link", 15)}</button>
    <span class="nd-sep"></span>
    <button type="button" class="nd-tool nd-tool-text" data-cmd="comment" title="Comment on this">${icon("compose", 15)}<span>Comment</span></button>
    <button type="button" class="nd-tool nd-tool-text nd-tool-ai" data-cmd="ai" title="Ask Papers about this" aria-haspopup="true">${icon("sparkle", 15)}<span>Ask</span></button>
    <div class="nd-bar-ai" hidden>
      <button type="button" data-ai="improve">Improve the writing</button><button type="button" data-ai="shorten">Make it shorter</button>
      <button type="button" data-ai="explain">Explain it</button><button type="button" data-ai="table">Make a table</button>
      <button type="button" data-ai="chart">Make a chart</button></div>`;
  document.body.append(bar);
  const styleSel = bar.querySelector(".nd-style"), aiMenu = bar.querySelector(".nd-bar-ai");
  let kept = null; // the selection while a control of the bar has the focus
  const keepSel = () => { const s = getSelection(); kept = s.rangeCount ? s.getRangeAt(0).cloneRange() : kept; };
  const restoreSel = () => { if (!kept) return; page.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(kept); };
  bar.addEventListener("mousedown", (e) => { if (!e.target.closest("select")) e.preventDefault(); keepSel(); });
  styleSel.addEventListener("change", () => { restoreSel(); exec("formatBlock", styleSel.value); changed(); });
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cmd]");
    const a = e.target.closest("[data-ai]");
    if (a) { aiMenu.hidden = true; bar.hidden = true; restoreSel(); ai.onSelection(a.dataset.ai, getSelection().getRangeAt(0)); return; }
    if (!b) return;
    const cmd = b.dataset.cmd;
    if (cmd === "ai") { aiMenu.hidden = !aiMenu.hidden; return; }
    restoreSel();
    if (cmd === "mark") exec("hiliteColor", "rgba(255, 208, 0, .42)");
    else if (cmd === "link") {
      const url = prompt("Link to (https://…)");
      if (url && /^https?:\/\//i.test(url.trim())) exec("createLink", url.trim());
    } else if (cmd === "comment") { bar.hidden = true; comments.add(getSelection().getRangeAt(0)); return; }
    else exec(cmd);
    changed();
    placeBar();
  });
  const placeBar = () => {
    if (!page.isConnected) return api_.destroy();
    if (bar.contains(document.activeElement)) return;
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed || !page.contains(sel.anchorNode)) { bar.hidden = true; aiMenu.hidden = true; return; }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) { bar.hidden = true; return; }
    bar.hidden = false;
    const w = bar.offsetWidth, h = bar.offsetHeight;
    bar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    bar.style.top = `${r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8}px`;
    const v = (document.queryCommandValue("formatBlock") || "p").toUpperCase();
    styleSel.value = ["H2", "H3"].includes(v) ? v : "P";
  };
  document.addEventListener("selectionchange", placeBar);
  const hideFloating = () => { bar.hidden = true; aiMenu.hidden = true; grip.hidden = true; tableTools.hidden = true; figureTools.hidden = true; };
  addEventListener("scroll", hideFloating, true);

  // ---------- Pickers and the block menu (a floating list, like the app's menus) ----------
  const menu = document.createElement("div");
  menu.className = "nd-menu sheet";
  menu.hidden = true;
  document.body.append(menu);
  let menuItems = [], menuAt = 0, menuPick = null, menuFilter = null;
  const drawMenu = () => {
    const q = (menuFilter ?? "").toLowerCase();
    const shown = menuItems.filter((it) => it.heading || !q || `${it.label} ${it.keys || ""}`.toLowerCase().includes(q));
    const choosable = shown.filter((it) => !it.heading);
    menuAt = Math.min(menuAt, Math.max(0, choosable.length - 1));
    let i = -1;
    menu.innerHTML = choosable.length ? shown.map((it) => it.heading ? (shown.some((x) => !x.heading && x.group === it.heading) ? `<p class="nd-menu-head">${esc(it.heading)}</p>` : "")
      : `<button type="button" class="nd-menu-item${++i === menuAt ? " is-at" : ""}" data-i="${i}">
        ${it.img ? `<img src="${esc(it.img)}" alt="">` : icon(it.icon || "document", 16)}<span class="nd-menu-text"><span>${esc(it.label)}</span>${it.meta ? `<small>${esc(it.meta)}</small>` : ""}</span></button>`).join("")
      : `<p class="nd-menu-none">Nothing matches.</p>`;
    menu._choosable = choosable;
  };
  const openMenu = (rect, items, onPick, { filter = null } = {}) => {
    menuItems = items; menuPick = onPick; menuAt = 0; menuFilter = filter;
    drawMenu();
    menu.hidden = false;
    const h = Math.min(menu.scrollHeight, 360);
    const below = rect.bottom + 6 + h < innerHeight;
    menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, rect.left))}px`;
    menu.style.top = `${below ? rect.bottom + 6 : Math.max(8, rect.top - 6 - h)}px`;
  };
  const closeMenu = () => { menu.hidden = true; slash = null; };
  menu.addEventListener("mousedown", (e) => e.preventDefault());
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const it = menu._choosable[Number(b.dataset.i)];
    const pick = menuPick;
    closeMenu();
    pick?.(it);
  });
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
  const menuKeys = (e) => {
    if (menu.hidden) return false;
    const n = menu._choosable?.length || 0;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); menuAt = (menuAt + (e.key === "ArrowDown" ? 1 : -1) + n) % Math.max(1, n); drawMenu(); menu.querySelector(".is-at")?.scrollIntoView({ block: "nearest" }); return true; }
    if (e.key === "Enter" || e.key === "Tab") { if (!n) return false; e.preventDefault(); const it = menu._choosable[menuAt]; const pick = menuPick; if (slash) removeSlash(); closeMenu(); pick?.(it); return true; }
    if (e.key === "Escape") { e.preventDefault(); closeMenu(); return true; }
    return false;
  };
  const caretRect = () => {
    const s = getSelection();
    if (!s.rangeCount) return page.getBoundingClientRect();
    const r = s.getRangeAt(0).cloneRange();
    const rects = r.getClientRects();
    if (rects.length) return rects[0];
    const block = currentBlock();
    return (block || page).getBoundingClientRect();
  };

  // ---------- The blocks you can add (the / menu, the + of a block, the + of the ask box) ----------
  let paper = null; // the paper (figures, words), asked for when first needed
  const paperData = async () => (paper ??= await api(`/papers/${paperId}`).catch(() => ({})));
  const BLOCKS = [
    { heading: "Write" },
    { group: "Write", label: "Text", icon: "type", keys: "paragraph", run: () => setBlock("P") },
    { group: "Write", label: "Heading", icon: "heading", keys: "h2 title", run: () => setBlock("H2") },
    { group: "Write", label: "Subheading", icon: "heading", keys: "h3", run: () => setBlock("H3") },
    { group: "Write", label: "Bulleted list", icon: "list", keys: "ul bullets", run: () => setBlock("UL") },
    { group: "Write", label: "Numbered list", icon: "listol", keys: "ol numbers", run: () => setBlock("OL") },
    { group: "Write", label: "Checklist", icon: "check", keys: "todo tasks", run: () => setBlock("TASKS") },
    { group: "Write", label: "Quote", icon: "quote", keys: "blockquote", run: () => setBlock("BLOCKQUOTE") },
    { group: "Write", label: "Callout", icon: "info", keys: "note box", run: () => setBlock("CALLOUT") },
    { group: "Write", label: "Code", icon: "code", keys: "pre", run: () => setBlock("PRE") },
    { group: "Write", label: "Divider", icon: "fold", keys: "hr line", run: () => insertBlocks("<hr>") },
    { heading: "Show" },
    { group: "Show", label: "Table", icon: "table", keys: "grid", run: () => insertTable() },
    { group: "Show", label: "Chart", icon: "columns", keys: "graph plot bar line", run: () => insertChart() },
    { group: "Show", label: "Diagram", icon: "share", keys: "flow mermaid drawing", run: () => askDiagram() },
    { group: "Show", label: "Formula", icon: "sparkle", keys: "math latex equation", run: () => insertFormula() },
    { heading: "From the paper" },
    { group: "From the paper", label: "Figure from the paper", icon: "image", keys: "image picture", run: () => pickFigure() },
    { group: "From the paper", label: "Quote from the paper", icon: "highlighter", keys: "highlight", run: () => pickHighlight() },
    { group: "From the paper", label: "Word from the paper", icon: "words", keys: "vocabulary term glossary", run: () => pickWord() },
    { group: "From the paper", label: "Link to another paper", icon: "link", keys: "paper [[", run: () => pickPaper() },
    { heading: "Papers" },
    { group: "Papers", label: "Ask Papers to write…", icon: "sparkle", keys: "ai write summary", run: () => askInput.focus() },
  ];
  const openBlocks = (rect, filter = null) => openMenu(rect, BLOCKS, (it) => it.run(), { filter });

  // "/" at the start of a line (or after a space) opens the blocks; what you type next narrows them.
  let slash = null; // { node, offset } of the "/"
  const removeSlash = () => {
    if (!slash) return;
    const { node, offset } = slash;
    const s = getSelection();
    const end = s.rangeCount ? s.getRangeAt(0).endOffset : offset + 1;
    if (node.nodeType === 3 && node.isConnected) node.deleteData(offset, Math.max(1, end - offset));
    slash = null;
  };
  page.addEventListener("input", () => {
    if (!slash) return;
    const s = getSelection();
    if (!s.rangeCount || s.anchorNode !== slash.node) return closeMenu();
    const typed = slash.node.textContent.slice(slash.offset + 1, s.anchorOffset);
    if (/\s{2}|^\s/.test(typed) || typed.length > 24) return closeMenu();
    menuFilter = typed;
    drawMenu();
  });

  const insertTable = () => {
    const nodes = insertBlocks(`<table><tbody><tr><th>Item</th><th>Value</th><th>Note</th></tr>${"<tr><td><br></td><td><br></td><td><br></td></tr>".repeat(2)}</tbody></table>`);
    const cell = nodes[0]?.querySelector("th");
    if (cell) selectCell(cell);
  };
  // Going into a cell selects what's in it, so typing replaces it (a header's placeholder name, say).
  const selectCell = (cell) => {
    const r = document.createRange();
    r.selectNodeContents(cell);
    if (!cell.textContent.trim()) r.collapse(true);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  };
  const insertChart = (data) => {
    const spec = data || { type: "bar", title: "", x: "Item", labels: ["A", "B", "C"], series: [{ name: "Value", values: ["3", "5", "2"] }] };
    const nodes = insertBlocks(`<figure data-kind="chart" data-spec="${esc(JSON.stringify(spec))}"><figcaption></figcaption></figure>`);
    if (!data && nodes[0]) setTimeout(() => editChartData(nodes[0]), 50);
  };
  const insertFormula = () => {
    const tex = prompt("The formula, in LaTeX (for example: E = mc^2)");
    if (!tex?.trim()) return;
    insertBlocks(`<figure data-kind="math" data-spec="${esc(JSON.stringify({ tex: tex.trim() }))}"><figcaption></figcaption></figure>`);
  };
  const askDiagram = () => {
    const what = prompt("What should the diagram show?", "The paper's method, step by step");
    if (what?.trim()) ai.diagram(what.trim(), currentBlock());
  };
  const pickFigure = async () => {
    const rect = caretRect(), after = currentBlock();
    const list = await api(`/papers/${paperId}/figures`).catch(() => []);
    if (!list.length) return toast("No figures were found in this paper's PDF.");
    openMenu(rect, list.map((f) => ({ label: (f.caption || "").replace(/^(figure|fig\.|table)\s*\d+\s*[.:]\s*/i, "").slice(0, 90) || `${f.kind === "table" ? "Table" : "Figure"} ${f.number}`, meta: `${f.kind === "table" ? "Table" : "Figure"} ${f.number} · p. ${f.page}`, img: f.url, f })),
      ({ f }) => insertBlocks(`<figure data-kind="figure" data-page="${f.page}" data-fig="${esc(`${f.kind}-${f.number}`)}"><img src="${esc(f.url)}" alt="${esc(shortCaption(f.caption))}"><figcaption>${esc(shortCaption(f.caption))}</figcaption></figure>`, after));
  };
  // A caption as the PDF gave it can run on into the text after it: keep its first sentences (about 240 characters).
  const shortCaption = (text = "") => {
    const t = text.replace(/\s+/g, " ").trim();
    if (t.length <= 240) return t;
    const cut = t.slice(0, 260);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".)"));
    return end > 60 ? cut.slice(0, end + 1) : `${cut.slice(0, 240).trim()}…`;
  };
  const pickHighlight = async () => {
    const rect = caretRect(), after = currentBlock();
    const list = (await api(`/papers/${paperId}/notes`).catch(() => [])).filter((n) => n.quote);
    if (!list.length) return toast("Highlight text in the paper first; your highlights can then be quoted here.");
    openMenu(rect, list.map((n) => ({ label: n.quote, meta: n.page ? `p. ${n.page}` : "", icon: "highlighter", n })),
      ({ n }) => insertBlocks(quoteHtml(n.quote, n.page), after));
  };
  const pickWord = async () => {
    const rect = caretRect();
    const words = (await paperData()).glossary || [];
    if (!words.length) return toast("This paper's vocabulary isn't ready yet.");
    openMenu(rect, words.map((w) => ({ label: w.term, meta: w.meaning, icon: "words", w })), ({ w }) => {
      page.focus();
      exec("insertHTML", `<span data-term="${esc(w.term)}" title="${esc(w.meaning)}">${esc(w.term)}</span>&nbsp;`);
      changed();
    });
  };
  const pickPaper = async () => {
    const rect = caretRect();
    const list = (await api("/papers").catch(() => [])).filter((p) => !p.archived && p.id !== paperId);
    if (!list.length) return toast("There's no other paper in your library yet.");
    openMenu(rect, list.map((p) => ({ label: p.title, meta: [p.authors?.split(",")[0], p.year].filter(Boolean).join(" · "), icon: "document", p })), ({ p }) => {
      page.focus();
      exec("insertHTML", `<a href="/papers/${p.id}/read" data-paper="${p.id}">${esc(p.title)}</a>&nbsp;`);
      changed();
    }, { filter: "" });
  };
  const quoteHtml = (text, pageNo) => `<blockquote${pageNo ? ` data-page="${pageNo}"` : ""}>${esc(text)}</blockquote>`;

  // ---------- Typing: the / menu, Markdown as you type, tables, checklists ----------
  const SHORTCUTS = [[/^#$/, "H2"], [/^##$/, "H3"], [/^###$/, "H3"], [/^[-*]$/, "UL"], [/^1[.)]$/, "OL"], [/^\[\s?\]$/, "TASKS"], [/^>$/, "BLOCKQUOTE"]];
  page.addEventListener("keydown", (e) => {
    if (menuKeys(e)) return;
    const s = getSelection();
    const block = currentBlock();
    if (e.key === "Enter" && !e.shiftKey && block && ["P", "DIV"].includes(block.tagName)) {
      const t = block.textContent.trim();
      if (t === "```") { e.preventDefault(); block.textContent = ""; setBlock("PRE", block); return; }
      if (t === "---") { e.preventDefault(); const p = document.createElement("p"); p.innerHTML = "<br>"; block.replaceWith(document.createElement("hr"), p); placeCaret(p, 0); changed(); return; }
    }
    if (e.key === "Tab") {
      const cell = s.anchorNode && (s.anchorNode.nodeType === 3 ? s.anchorNode.parentNode : s.anchorNode).closest?.("td, th");
      if (cell && page.contains(cell)) {
        e.preventDefault();
        const cells = [...cell.closest("table").querySelectorAll("th, td")];
        let i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
        if (i >= cells.length) { addRow(cell.closest("table")); i = cells.length; }
        const next = cell.closest("table").querySelectorAll("th, td")[Math.max(0, i)];
        if (next) selectCell(next);
        return;
      }
      const li = s.anchorNode && (s.anchorNode.nodeType === 3 ? s.anchorNode.parentNode : s.anchorNode).closest?.("li");
      if (li && page.contains(li)) { e.preventDefault(); exec(e.shiftKey ? "outdent" : "indent"); changed(); }
    }
  });
  page.addEventListener("input", changed);
  // What you type, as it lands (whatever the keyboard): "/" opens the blocks, "[[" a link to another paper, and
  // Markdown at the start of a line ("# ", "- ", "1. ", "[] ", "> ") turns the line into that block.
  page.addEventListener("input", (e) => {
    if (e.inputType !== "insertText" || !e.data) return;
    const s = getSelection();
    const node = s.anchorNode;
    if (!s.isCollapsed || node?.nodeType !== 3) return;
    const before = node.textContent.slice(0, s.anchorOffset);
    // (Typed text can arrive a key at a time or several characters at once: look at where it landed.)
    const at = before.length - e.data.length;
    if (e.data.startsWith("/") && (at === 0 || /\s$/.test(before.slice(0, at)))) {
      slash = { node, offset: at };
      openBlocks(caretRect(), e.data.slice(1));
      return;
    }
    if (e.data.endsWith("[") && before.endsWith("[[")) {
      node.deleteData(s.anchorOffset - 2, 2);
      pickPaper();
      return;
    }
    const block = currentBlock();
    if (e.data.endsWith(" ") && block && ["P", "DIV"].includes(block.tagName) && block.textContent.replace(/\u00a0/g, " ") === before.replace(/\u00a0/g, " ")) {
      const mark = before.trimEnd();
      const hit = SHORTCUTS.find(([re]) => re.test(mark));
      if (hit) { block.innerHTML = "<br>"; setBlock(hit[1], block); }
    }
  });
  page.addEventListener("blur", () => setTimeout(save, 0));
  // A checklist item: its box (the space at its left) ticks it.
  page.addEventListener("mousedown", (e) => {
    const li = e.target.closest?.("ul[data-kind=tasks] > li");
    if (li && e.clientX - li.getBoundingClientRect().left < 24) {
      e.preventDefault();
      if (li.dataset.done) delete li.dataset.done; else li.dataset.done = "1";
      changed();
    }
  });
  // Where things lead: a quote or figure from the paper to its page, a link to another paper to that paper.
  page.addEventListener("click", (e) => {
    const paperLink = e.target.closest?.("a[data-paper]");
    if (paperLink && !getSelection().toString()) { e.preventDefault(); go(paperLink.getAttribute("href")); return; }
    const web = e.target.closest?.("a[href^='http']");
    if (web && (e.ctrlKey || e.metaKey)) { open(web.href, "_blank", "noopener"); return; }
    const cite = e.target.closest?.("span[data-cite]");
    const n = cite ? Number((/p\.\s*(\d+)/i.exec(cite.dataset.cite) || [])[1]) : 0;
    if (n) return onJump(n);
    const fig = e.target.closest?.("figure[data-kind=figure] img");
    if (fig) return onJump(Number(fig.closest("figure").dataset.page) || 0);
    const q = e.target.closest?.("blockquote[data-page]");
    if (q && e.clientX > q.getBoundingClientRect().right - 64) onJump(Number(q.dataset.page));
  });

  // ---------- Tables: a small bar over the table you're in ----------
  const tableTools = document.createElement("div");
  tableTools.className = "nd-table-tools nd-float";
  tableTools.hidden = true;
  tableTools.innerHTML = `<button type="button" data-t="row" title="Add a row">${icon("plus", 13)} Row</button>
    <button type="button" data-t="col" title="Add a column">${icon("plus", 13)} Column</button>
    <button type="button" data-t="delrow" title="Delete this row">${icon("minus", 13)} Row</button><button type="button" data-t="delcol" title="Delete this column">${icon("minus", 13)} Column</button>
    <span class="nd-sep"></span><button type="button" data-t="chart" title="A chart of this table's numbers">${icon("columns", 13)} Chart</button>
    <button type="button" data-t="fill" title="Fill this table from the paper">${icon("sparkle", 13)} Fill from the paper</button>`;
  document.body.append(tableTools);
  let toolTable = null, toolCell = null;
  const addRow = (table) => { const cols = table.rows[0]?.cells.length || 1; const tr = table.insertRow(-1); for (let i = 0; i < cols; i++) tr.insertCell().innerHTML = "<br>"; changed(); };
  tableTools.addEventListener("mousedown", (e) => e.preventDefault());
  tableTools.addEventListener("click", (e) => {
    const t = e.target.closest("[data-t]")?.dataset.t;
    if (!t || !toolTable) return;
    const table = toolTable, ci = toolCell?.cellIndex ?? 0, ri = toolCell?.parentNode.rowIndex ?? 0;
    if (t === "row") addRow(table);
    if (t === "col") [...table.rows].forEach((r, i) => { const c = i ? r.insertCell(-1) : r.appendChild(document.createElement("th")); c.innerHTML = i ? "<br>" : "Column"; });
    if (t === "delrow" && table.rows.length > 1) table.deleteRow(ri);
    if (t === "delcol" && table.rows[0].cells.length > 1) [...table.rows].forEach((r) => r.cells[ci] && r.deleteCell(ci));
    if (t === "chart") {
      const data = tableToChart(table);
      if (!data) return toast("A chart needs a column of numbers (the first column names the items).");
      insertChart(data);
      return;
    }
    if (t === "fill") { tableTools.hidden = true; ai.fillTable(table); return; }
    changed();
    placeTableTools();
  });
  const placeTableTools = () => {
    const s = getSelection();
    const node = s.rangeCount ? s.anchorNode : null;
    const cell = node && (node.nodeType === 3 ? node.parentNode : node).closest?.("td, th");
    toolTable = cell && page.contains(cell) ? cell.closest("table") : null;
    toolCell = cell;
    if (!toolTable) { tableTools.hidden = true; return; }
    const r = toolTable.getBoundingClientRect();
    tableTools.hidden = false;
    tableTools.style.left = `${Math.max(8, r.left)}px`;
    tableTools.style.top = `${Math.max(8, r.top - tableTools.offsetHeight - 6)}px`;
  };
  document.addEventListener("selectionchange", placeTableTools);

  // ---------- Charts and diagrams: a small bar when you point at one ----------
  const figureTools = document.createElement("div");
  figureTools.className = "nd-figure-tools nd-float";
  figureTools.hidden = true;
  document.body.append(figureTools);
  let toolFigure = null;
  const showFigureTools = (fig) => {
    toolFigure = fig;
    const kind = fig.dataset.kind;
    let spec = {};
    try { spec = JSON.parse(fig.dataset.spec || "{}"); } catch { /* a diagram's code */ }
    figureTools.innerHTML = (kind === "chart" && spec.series ? `<button type="button" data-f="bar" class="${spec.type !== "line" ? "is-on" : ""}">Bars</button>
        <button type="button" data-f="line" class="${spec.type === "line" ? "is-on" : ""}">Lines</button><button type="button" data-f="data">Edit data</button>` : "")
      + (kind === "diagram" ? `<button type="button" data-f="code">Edit</button><button type="button" data-f="redraw">${icon("sparkle", 13)} Redraw</button>` : "")
      + (kind === "math" ? `<button type="button" data-f="tex">Edit</button>` : "")
      + (kind === "figure" ? `<button type="button" data-f="go">Go to page ${esc(fig.dataset.page || "")}</button>` : "")
      + `<button type="button" data-f="delete" title="Delete">${icon("trash", 13)}</button>`;
    const r = fig.getBoundingClientRect();
    figureTools.hidden = false;
    figureTools.style.left = `${Math.max(8, r.right - figureTools.offsetWidth)}px`;
    figureTools.style.top = `${Math.max(8, r.top + 6)}px`;
  };
  page.addEventListener("mouseover", (e) => {
    const fig = e.target.closest?.("figure[data-kind]");
    if (fig && fig !== toolFigure) showFigureTools(fig);
  });
  root.addEventListener("mouseleave", () => { if (!figureTools.matches(":hover")) { figureTools.hidden = true; toolFigure = null; } });
  figureTools.addEventListener("mouseleave", (e) => { if (!toolFigure?.contains(e.relatedTarget)) { figureTools.hidden = true; toolFigure = null; } });
  figureTools.addEventListener("mousedown", (e) => e.preventDefault());
  figureTools.addEventListener("click", (e) => {
    const f = e.target.closest("[data-f]")?.dataset.f;
    const fig = toolFigure;
    if (!f || !fig) return;
    let spec = {};
    try { spec = JSON.parse(fig.dataset.spec || "{}"); } catch { /* code */ }
    if (f === "bar" || f === "line") { spec.type = f; fig.dataset.spec = JSON.stringify(spec); prepare(); changed(); showFigureTools(fig); }
    if (f === "data") editChartData(fig);
    if (f === "code") {
      const code = prompt("The diagram (Mermaid)", fig.dataset.spec || "");
      if (code != null) { fig.dataset.spec = code; prepare(); changed(); }
    }
    if (f === "redraw") { const what = prompt("What should the diagram show?"); if (what?.trim()) ai.diagram(what.trim(), fig, { replace: true }); }
    if (f === "tex") {
      const tex = prompt("The formula, in LaTeX", spec.tex || "");
      if (tex != null) { fig.dataset.spec = JSON.stringify({ ...spec, tex }); prepare(); changed(); }
    }
    if (f === "go") onJump(Number(fig.dataset.page) || 0);
    if (f === "delete") { fig.remove(); figureTools.hidden = true; changed(); }
  });
  // A chart's numbers, in a small table under it that redraws the chart as you type.
  const editChartData = (fig) => {
    let spec;
    try { spec = JSON.parse(fig.dataset.spec || "{}"); } catch { return; }
    if (!spec.series) return toast("This chart was drawn from its own settings; ask Papers to redraw it to change its numbers.");
    if (fig.querySelector(".nd-chart-data")) { fig.querySelector(".nd-chart-data").remove(); return; }
    const box = document.createElement("div");
    box.className = "nd-chart-data";
    box.setAttribute("contenteditable", "true");
    box.innerHTML = `<table><tbody><tr><th>${esc(spec.x || "Item")}</th>${spec.series.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr>
      ${spec.labels.map((l, i) => `<tr><td>${esc(l)}</td>${spec.series.map((s) => `<td>${esc(String(s.values[i] ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <p class="nd-chart-hint" contenteditable="false">Tab moves between cells; a new line under the table adds a row.
        <button type="button" data-chart="row">${icon("plus", 12)} Row</button> <button type="button" data-chart="col">${icon("plus", 12)} Series</button> <button type="button" data-chart="done">Done</button></p>`;
    fig.append(box);
    const redraw = () => {
      const data = tableToChart(box.querySelector("table"), spec.type);
      if (!data) return;
      fig.dataset.spec = JSON.stringify({ ...spec, ...data, type: spec.type });
      spec = JSON.parse(fig.dataset.spec);
      prepare(); changed();
    };
    let t = 0;
    box.addEventListener("input", () => { clearTimeout(t); t = setTimeout(redraw, 400); });
    box.addEventListener("click", (e) => {
      const c = e.target.closest("[data-chart]")?.dataset.chart;
      const table = box.querySelector("table");
      if (c === "row") { const cols = table.rows[0].cells.length; const tr = table.insertRow(-1); for (let i = 0; i < cols; i++) tr.insertCell().textContent = i ? "0" : `Item ${table.rows.length - 1}`; redraw(); }
      if (c === "col") { [...table.rows].forEach((r, i) => { const cell = i ? r.insertCell(-1) : r.appendChild(document.createElement("th")); cell.textContent = i ? "0" : `Series ${r.cells.length - 1}`; }); redraw(); }
      if (c === "done") box.remove();
    });
    box.querySelector("td, th")?.focus();
  };

  // ---------- The grip beside a block: + adds a block under it; drag it to move the block, click it for its menu ----------
  const grip = document.createElement("div");
  grip.className = "nd-grip nd-float";
  grip.hidden = true;
  grip.innerHTML = `<button type="button" data-g="add" title="Add a block below" aria-label="Add a block below">${icon("plus", 15)}</button>
    <button type="button" data-g="drag" title="Drag to move · click for more" aria-label="Move or change this block">${icon("grid", 14)}</button>`;
  document.body.append(grip);
  const drop = Object.assign(document.createElement("div"), { className: "nd-drop" });
  drop.hidden = true;
  document.body.append(drop);
  let gripBlock = null;
  page.addEventListener("mousemove", (e) => {
    if (dragging) return;
    const block = TOP(page, e.target);
    if (!block || block === gripBlock && !grip.hidden) return;
    gripBlock = block;
    const r = block.getBoundingClientRect(), pr = page.getBoundingClientRect();
    grip.hidden = false;
    grip.style.left = `${pr.left - grip.offsetWidth - 6}px`;
    grip.style.top = `${r.top + Math.min(4, r.height / 2 - 12)}px`;
  });
  root.addEventListener("mouseleave", (e) => { if (!grip.contains(e.relatedTarget) && !menu.contains(e.relatedTarget)) grip.hidden = true; });
  let dragging = null;
  grip.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-g]")?.dataset.g;
    if (b !== "drag" || !gripBlock) return;
    e.preventDefault();
    const block = gripBlock, startY = e.clientY;
    let moved = false, target = null;
    dragging = block;
    const onMove = (m) => {
      if (Math.abs(m.clientY - startY) < 4 && !moved) return;
      moved = true;
      block.classList.add("is-dragging");
      const blocks = [...page.children].filter((x) => x !== block);
      target = null;
      let y = page.getBoundingClientRect().bottom;
      for (const x of blocks) { const r = x.getBoundingClientRect(); if (m.clientY < r.top + r.height / 2) { target = x; y = r.top - 3; break; } }
      if (!target && blocks.length) y = blocks[blocks.length - 1].getBoundingClientRect().bottom + 3;
      const pr = page.getBoundingClientRect();
      drop.hidden = false;
      Object.assign(drop.style, { left: `${pr.left}px`, width: `${pr.width}px`, top: `${y}px` });
    };
    const onUp = () => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      drop.hidden = true;
      block.classList.remove("is-dragging");
      dragging = null;
      if (!moved) return blockMenu(block);
      if (target) target.before(block); else page.append(block);
      changed();
    };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
  });
  grip.addEventListener("click", (e) => {
    if (e.target.closest("[data-g]")?.dataset.g !== "add" || !gripBlock) return;
    const p = document.createElement("p");
    p.innerHTML = "<br>";
    gripBlock.after(p);
    page.focus();
    placeCaret(p, 0);
    openBlocks(p.getBoundingClientRect());
  });
  const blockMenu = (block) => {
    const turn = (tag) => () => setBlock(tag, block);
    openMenu(grip.getBoundingClientRect(), [
      { heading: "Turn into" },
      ...[["Text", "P", "type"], ["Heading", "H2", "heading"], ["Subheading", "H3", "heading"], ["Bulleted list", "UL", "list"], ["Checklist", "TASKS", "check"],
        ["Quote", "BLOCKQUOTE", "quote"], ["Callout", "CALLOUT", "info"]].map(([label, tag, ic]) => ({ group: "Turn into", label, icon: ic, run: turn(tag) })),
      { heading: "This block" },
      { group: "This block", label: "Ask Papers to improve it", icon: "sparkle", run: () => ai.onBlocks("improve", [block]) },
      { group: "This block", label: "Duplicate", icon: "copy", run: () => { block.after(block.cloneNode(true)); prepare(); changed(); } },
      { group: "This block", label: "Delete", icon: "trash", run: () => { block.remove(); grip.hidden = true; changed(); } },
    ], (it) => it.run());
  };

  // ---------- Dropping a highlight in (dragged from the Highlights tab) ----------
  page.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("application/x-papers-quote")) e.preventDefault(); });
  page.addEventListener("drop", (e) => {
    const raw = e.dataTransfer.getData("application/x-papers-quote");
    if (!raw) return;
    e.preventDefault();
    const { text, page: pageNo } = JSON.parse(raw);
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    insertBlocks(quoteHtml(text, pageNo), at ? TOP(page, at.startContainer) : null);
  });

  // ---------- The More menu: a full page, export ----------
  root.querySelector(".nd-top").addEventListener("click", (e) => {
    const m = e.target.closest("[data-more]")?.dataset.more;
    root.querySelector(".nd-more").open = false;
    if (m === "page") { save(); go(`/papers/${paperId}/notes`); }
    if (m === "reader") { try { localStorage.setItem("papers.notesPage", "open"); } catch { /* it opens closed */ } save(); go(`/papers/${paperId}/read`); }
    if (m === "md") exportMarkdown();
    if (m === "print") {
      save();
      if (mode === "page") print();
      else { try { sessionStorage.setItem("papers.printNotes", "1"); } catch { /* the page opens: print from there */ } go(`/papers/${paperId}/notes`); }
    }
  });
  const exportMarkdown = async () => {
    snapshot();
    const p = await paperData();
    const parts = tabs.map((t) => {
      const div = document.createElement("div");
      div.innerHTML = t.html;
      return (tabs.length > 1 ? `## ${t.name}\n\n` : "") + toMarkdown(div);
    });
    const md = `# Notes on ${p.title || "a paper"}\n\n${parts.join("\n\n")}\n`;
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([md], { type: "text/markdown" })), download: `${(p.title || "notes").replace(/[\\/:*?"<>|]+/g, " ").slice(0, 80)} - notes.md` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // ---------- Papers in the notes (components/notes-ai.js) and comments (components/notes-comments.js) ----------
  const askForm = root.querySelector(".nd-ask"), askInput = root.querySelector(".nd-ask-input");
  const ai = notesAI({ paperId, page, markdown: markdownOf, changed, prepare, currentBlock, status: showStatus });
  askForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = askInput.value.trim();
    if (!text) return askInput.focus();
    askInput.value = "";
    ai.write(text, currentBlock());
  });
  root.querySelector(".nd-ask-add").addEventListener("click", (e) => {
    const p = document.createElement("p");
    p.innerHTML = "<br>";
    page.append(p);
    page.focus();
    placeCaret(p, 0);
    openBlocks(e.currentTarget.getBoundingClientRect());
  });
  const comments = notesComments({ paperId, page, root, mode, changed, ai, markdown: markdownOf });
  root.querySelector(".nd-comments-btn").addEventListener("click", () => comments.toggle());
  root.querySelector(".nd-close")?.addEventListener("click", () => onClose?.());

  const api_ = {
    ready,
    async addQuote(text, pageNo) {
      await ready;
      const last = page.lastElementChild;
      insertBlocks(quoteHtml(text, pageNo), last);
      page.lastElementChild?.scrollIntoView({ block: "nearest" });
    },
    async addMarkdown(md, label = "") {
      await ready;
      const { fromMarkdown } = await import("./notes-blocks.js");
      const html = (label ? `<p><span data-cite="${esc(label)}">${esc(label)}</span></p>` : "") + await fromMarkdown(md);
      insertBlocks(html, page.lastElementChild);
    },
    focusAsk: () => askInput.focus(),
    destroy() {
      clearTimeout(timer); save();
      document.removeEventListener("selectionchange", placeBar);
      document.removeEventListener("selectionchange", placeTableTools);
      removeEventListener("scroll", hideFloating, true);
      [bar, menu, grip, drop, tableTools, figureTools].forEach((el) => el.remove());
      comments.destroy();
      ai.destroy();
      rail?.destroy();
    },
  };
  // the page went away (another tab, another page): tidy up
  const watch = setInterval(() => { if (!root.isConnected) { clearInterval(watch); api_.destroy(); } }, 2000);
  scroll.addEventListener("scroll", hideFloating);
  return api_;
}
