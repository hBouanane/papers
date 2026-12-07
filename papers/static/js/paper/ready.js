// Getting a paper ready, on its page: each part with where it is. The PDF and its text are there as soon as it's
// uploaded; the details (title, authors), the figures and the AI's reading (overview, words, questions, references)
// come in the background, each on its own. What's ready can be opened at once; a part that failed says so, with
// Try again. Shown while anything is still on its way, or failed.
import { esc } from "../core.js";
import { icon } from "../icons.js";

const AI_PARTS = [["skim", "Overview", "overview", "sparkle"], ["glossary", "Words", "words", "words"],
  ["quiz", "Review questions", null, "question"], ["refs", "References", "refs", "link"]];

// "done", "working", "waiting", "failed" or "off" (not coming: no AI, or no text to read)
function parts(p, settings) {
  // The AI does one part at a time, in this order: the first one not done yet is the one being written.
  const current = p.preparing ? AI_PARTS.map(([f]) => f).find((f) => p[f] == null && !p.prepare_errors?.[f]) : null;
  const ai = (field) => {
    if (p[field] != null) return "done";
    if (p.prepare_errors?.[field]) return "failed";
    if (!p.text || (!settings.ai_ready && field !== "refs")) return "off";
    return field === current ? "working" : "waiting";
  };
  const figures = { done: "done", working: "working", waiting: "waiting", later: "waiting", none: "off" }[p.figures_state] || "off";
  return [
    { label: p.has_pdf ? "The PDF" : "The text", icon: "document", state: p.has_pdf || p.text ? "done" : "off", href: `/papers/${p.id}/read` },
    { label: "Title and authors", icon: "person", state: p.describing ? "working" : "done" },
    { label: "Figures and tables", icon: "image", state: figures, tab: "figures" },
    ...AI_PARTS.map(([field, label, tab, ico]) => ({ field, label, tab, icon: ico, state: ai(field) })),
  ];
}

// Still something to wait for (the page keeps watching while this is true).
export const stillComing = (p, settings) => parts(p, settings).some((x) => x.state === "working" || x.state === "waiting");

const SAY = { done: "ready", working: "being done now", waiting: "next", failed: "couldn't be done", off: "not available" };
const SHORT = { "The PDF": "PDF", "The text": "Text", "Title and authors": "Details", "Figures and tables": "Figures",
  Overview: "Overview", Words: "Words", "Review questions": "Quiz", References: "Refs" };
// Small marks on a bubble's corner: a plain tick, an exclamation mark (the icon set's are circled: a blob this small)
const BADGE = { done: '<path d="M6 12.5l4 4 8-9"/>', failed: '<path d="M12 6v7M12 17.5v.5"/>' };
const mark = (state) => `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BADGE[state]}</svg>`;

// The parts as a row of bubbles, joined by a line that fills as they're done. A ready part opens with a click; one
// being done turns; one that failed says why underneath, with Try again.
export function drawReadiness(box, p, settings) {
  const list = parts(p, settings);
  const failed = list.filter((x) => x.state === "failed");
  if (!stillComing(p, settings) && !failed.length) { box.hidden = true; return; }
  box.hidden = false;
  const shown = list.filter((x) => x.state !== "off");
  const done = shown.filter((x) => x.state === "done").length;
  const bubble = (x) => {
    const tip = `${x.label}: ${SAY[x.state]}`;
    const open = x.state === "done" && (x.href || x.tab);
    const inner = `<span class="bubble-dot">${icon(x.icon, 18)}${BADGE[x.state] ? `<span class="bubble-badge">${mark(x.state)}</span>` : ""}</span>
      <span class="bubble-name">${esc(SHORT[x.label] || x.label)}</span>`;
    const tag = open ? (x.href ? `a href="${x.href}"` : `button type="button" data-ready-tab="${x.tab}"`) : "span";
    return `<li class="bubble is-${x.state}"><${tag} class="bubble-hit" title="${esc(tip)}" aria-label="${esc(tip)}">${inner}</${tag.split(" ")[0]}></li>`;
  };
  box.innerHTML = `<div class="ready-head"><span class="ready-title">${failed.length && !stillComing(p, settings) ? "Almost ready" : "Getting it ready"}</span>
      <span class="ready-count num">${done}/${shown.length}</span></div>
    <ol class="bubbles" style="--n:${shown.length};--done:${shown.length > 1 ? Math.max(0, shown.findIndex((x) => x.state !== "done") === -1 ? 1 : (shown.findIndex((x) => x.state !== "done") - 1) / (shown.length - 1)) : 1}">${shown.map(bubble).join("")}</ol>
    ${failed.map((x) => `<p class="ready-fail">${icon("alert", 14)}<span><strong>${esc(SHORT[x.label] || x.label)}</strong> ${esc(p.prepare_errors[x.field])}</span>
      <button type="button" class="link-button" data-retry-prepare="${x.field}">Try again</button></p>`).join("")}`;
}
