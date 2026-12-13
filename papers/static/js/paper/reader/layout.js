// The reader's markup: the bar on top, the scrolling paper, the route pill, the side panel and the popovers.
import { esc } from "../../core.js";
import { icon, iconButton } from "../../icons.js";
import { COLORS } from "../../notes.js";
import { pageToneControl, readingPrefsMenu } from "../../readprefs.js";
import { canSpeak } from "../../speech.js";

const named = (c) => c[0].toUpperCase() + c.slice(1);

// The Text view is offered when it's switched on in Settings (or when there's no PDF to show).
const textViewOn = () => { try { return localStorage.getItem("papers.textView") === "on"; } catch { return false; } };
export const readerHtml = (p, id, language) => `
    <div class="reader-bar" id="bar">
      <div class="reader-tabs">
        <button type="button" class="tool-btn side-show" data-side-show title="Show the sidebar" aria-label="Show the sidebar">${icon("panel-left", 18)}</button>
        <a href="/" class="tool-btn reader-back" id="reader-back" title="Back" aria-label="Back">${icon("back", 17)}</a>
        <nav class="open-tabs" data-open-tabs aria-label="Open papers"></nav>
        <button type="button" class="reader-tab-add" title="Open another paper" aria-label="Open another paper" aria-haspopup="dialog">${icon("plus", 16)}</button>
        <button class="tool-btn reader-notes-btn" id="toggle-notes-page" title="Your notes (a page beside the paper)" aria-label="Your notes">${icon("note", 17)}</button>
        <button class="tool-btn reader-panel-btn" id="toggle-notes" title="Ask, words and notes (n)" aria-label="Ask, words and notes">${icon("panel", 18)}</button></div>
      <button type="button" class="tools-handle" id="tools-handle" title="The tools: point here a moment to see them"
        aria-label="Show the tools"><span aria-hidden="true"></span></button>
      <div class="reader-bar-inner">
        <div class="segmented small" role="group" aria-label="View" id="views">
          ${p.has_pdf ? `<button data-view="pdf">Original</button>` : ""}${p.text && (!p.has_pdf || textViewOn()) ? `<button data-view="text">Text</button>` : ""}<button data-view="guide" title="The in-depth guide: the whole paper explained">Guide</button></div>
        <label class="jump-wrap" title="Go to a section or page">${icon("list", 16)}<select id="jump" class="jump" aria-label="Go to a section or page"><option value="">Go to…</option></select></label>
        <div class="hl-tool" id="hl-tool" role="group" aria-label="Highlighter">
          <button class="hl-tool-btn" id="hl-toggle" aria-pressed="false" title="Highlighter: select text to highlight it at once (h, Esc to stop)">${icon("highlighter", 17)}<span class="hl-dot" id="hl-tool-dot"></span></button>
          <span class="hl-tool-colors">${COLORS.map((c) => `<button class="hl-dot hl-${c}" data-tool-color="${c}" aria-label="${c}" title="${named(c)}"></button>`).join("")}</span>
        </div>
        <div class="zoom" id="zoom" role="group" aria-label="Zoom" hidden>
          <button class="tool-btn" data-zoom="out" title="Zoom out (−)" aria-label="Zoom out">${icon("zoomout", 16)}</button>
          <button class="tool-btn zoom-value num" data-zoom="fit" title="Fit to width">100%</button>
          <button class="tool-btn" data-zoom="in" title="Zoom in (+)" aria-label="Zoom in">${icon("zoomin", 16)}</button></div>
        <div class="page-nav" id="page-nav" hidden>
          <button class="tool-btn" data-page-step="-1" title="Previous page" aria-label="Previous page">${icon("left", 16)}</button>
          <input id="page-at" class="page-at num" inputmode="numeric" aria-label="Page"><span class="page-of num" id="page-of"></span>
          <button class="tool-btn" data-page-step="1" title="Next page" aria-label="Next page">${icon("right", 16)}</button></div>
        <span class="bar-gap"></span>
        <span class="reader-pct num" id="pct" title="How much of the paper you've actually read. Fast scrolling and jumps don't count."></span>
        <span id="today-ring"></span>
        <button type="button" class="tool-btn tools-pin" id="tools-pin" aria-pressed="true" title="Unpin the tools: they hide until you point at the line under the tabs"
          aria-label="Pin the tools">${icon("pin", 16)}</button>
        <details class="menu bar-more" id="bar-more"><summary class="tool-btn" title="More tools" aria-label="More tools">${icon("more", 17)}</summary>
          <div class="menu-list sheet bar-more-list" id="bar-more-list">
            <a class="bar-more-link" href="/papers/${id}">${icon("info", 15)} The paper's page</a>
            <button class="switch" id="skim" role="switch" aria-checked="false" title="Skim freely: nothing you do counts as reading (s)"><span class="switch-track" aria-hidden="true"></span><span class="switch-label">Skimming</span></button>
            <button class="switch" id="vocab-toggle" role="switch" aria-checked="true" title="Mark the paper's hard words; click one to see what it means (w)"><span class="switch-track" aria-hidden="true"></span><span class="switch-label">Words</span></button>
            ${pageToneControl()}
            ${readingPrefsMenu()}
          </div></details>
      </div>
      <div class="strip" id="strip" title="Parts you've read. Click to jump."><span class="strip-view" id="strip-view"></span></div>
    </div>
    <div class="reader-scroll" id="scroller"></div>
    <nav class="paper-rail" id="paper-rail" aria-label="The paper's sections"></nav>
    <div class="reader-scroll guide-scroll" id="guide-scroll" hidden>
      <div class="guide-wrap"><header class="guide-head" id="guide-head"></header><article class="guide-doc answer answer-body" id="guide-doc"></article></div></div>
    <nav class="guide-rail" id="guide-rail" aria-label="The guide's sections" hidden></nav>
    <form class="guide-ask" id="guide-ask" autocomplete="off">
      <button type="button" class="guide-ask-new" id="guide-ask-new" title="A new conversation" aria-label="A new conversation">${icon("compose", 17)}</button>
      <input id="guide-ask-text" type="text" placeholder="Ask about this paper…" aria-label="Ask about this paper">
      <button class="guide-ask-send" aria-label="Ask" title="Ask (Enter)"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></form>
    <aside class="notes" id="notes" aria-label="Ask, notes, words and highlights">
      <div class="panel-resize" id="panel-resize" title="Drag to resize" aria-hidden="true"></div>
      <div class="panel-head">
        <div class="panel-tabs" role="tablist" title="Drag a tab out to open it beside this panel">
          <button role="tab" data-pane="ask" aria-selected="true">Ask</button>
          <button role="tab" data-pane="doc" aria-selected="false">Notes</button>
          <button role="tab" data-pane="words" aria-selected="false">Words</button>
          <button role="tab" data-pane="notes" aria-selected="false">Highlights</button>
        </div>
        <span class="panel-head-tools">${iconButton("panel", "Close the panel (n)", { attrs: 'id="close-notes"' })}</span>
      </div>
      <div class="pane pane-ask" data-pane="ask" id="chat"></div>
      <div class="pane pane-doc" data-pane="doc" hidden><div class="notes-page-body" id="notes-page-doc"></div></div>
      <div class="pane pane-list" data-pane="words" hidden><div class="pane-scroll"><div id="reader-vocab" class="reader-vocab"></div></div>
        <nav class="pane-rail" aria-label="The words"></nav></div>
      <div class="pane pane-list pane-notes" data-pane="notes" hidden><div class="pane-scroll"><div id="notes-list"></div></div>
        <nav class="pane-rail" aria-label="Your highlights"></nav></div>
    </aside>
    <!-- a second pane, between the paper and the panel: a tab dragged out of the panel (one at a time) -->
    <section class="notes-page" id="notes-page" aria-label="Beside the panel" hidden>
      <div class="notes-page-resize" id="notes-page-resize" title="Drag to resize" aria-hidden="true"></div>
      <div class="panel-head">
        <div class="panel-tabs" role="tablist" title="Drag the tab back onto the panel to put it back"></div>
        <span class="panel-head-tools">${iconButton("panel", "Close (it goes back into the panel)", { attrs: 'id="side-back"' })}</span>
      </div>
    </section>
    <div class="finish-card sheet" id="finish-card" role="dialog" aria-live="polite" hidden></div>
    <div class="word-card sheet" id="word-card" role="dialog" aria-label="What this word means" hidden></div>
    <div class="sel-bar hl-pop" id="hl-pop" role="toolbar" aria-label="Highlight" hidden>
      <span class="sel-colors">${COLORS.map((c) => `<button data-hl-color="${c}" class="sel-dot" aria-label="${c}" title="${named(c)}"><span class="hl-dot hl-${c}"></span></button>`).join("")}</span>
      <button data-hl-act="note">Note</button>
      <button data-hl-act="remove">Remove</button>
    </div>
    <div class="sel-bar" id="pop" role="toolbar" aria-label="Selected text" hidden>
      <span class="sel-colors" role="group" aria-label="Highlight">${COLORS.map((c, i) =>
        `<button data-sel="highlight" data-color="${c}" class="sel-dot" title="Highlight${i ? "" : " (h)"}" aria-label="Highlight ${c}"><span class="hl-dot hl-${c}"></span></button>`).join("")}</span>
      <button data-sel="note" title="Highlight it and write a note">Note</button>
      <button data-sel="explain" title="Explain it with the whole paper in mind (e)">Explain</button>
      <button data-sel="simplify" title="Rewrite it in simple English">Simplify</button>
      <button data-sel="translate" title="${language ? `Translate into ${esc(language)}` : "Set your language in Settings to translate"}">Translate</button>
      <button data-sel="attach" title="Add it to the conversation, then ask about it">Add to chat</button>
      <button data-sel="tonotes" title="Quote it in your notes, with its page">To notes</button>
      ${canSpeak() ? `<button data-sel="listen" title="Hear it read aloud (l)">Listen</button>` : ""}
      <button data-sel="word" title="Add this word to the paper's vocabulary">Save word</button>
    </div>`;
