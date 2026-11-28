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

const MARK = { done: "check", working: "spinner", waiting: "clock", failed: "alert" };
const SAY = { done: "Ready", working: "Working on it", waiting: "Next", failed: "Couldn't be done", off: "Not available" };

export function drawReadiness(box, p, settings) {
  const list = parts(p, settings);
  const failed = list.filter((x) => x.state === "failed");
  if (!stillComing(p, settings) && !failed.length) { box.hidden = true; return; }
  box.hidden = false;
  const done = list.filter((x) => x.state === "done").length, shown = list.filter((x) => x.state !== "off");
  box.innerHTML = `<div class="ready-head"><h3>Getting it ready</h3><span class="ready-count num">${done} of ${shown.length}</span></div>
    <div class="ready-bar" aria-hidden="true"><span style="width:${Math.round((done / Math.max(1, shown.length)) * 100)}%"></span></div>
    <p class="ready-lede">${p.has_pdf || p.text ? "You can already read it. The rest arrives as it's done." : "Upload the PDF to read it."}</p>
    <ul class="ready-list">${shown.map((x) => {
      const open = x.state === "done" && (x.href || x.tab);
      const name = open
        ? (x.href ? `<a class="ready-name" href="${x.href}">${esc(x.label)}</a>` : `<button type="button" class="ready-name link-button" data-ready-tab="${x.tab}">${esc(x.label)}</button>`)
        : `<span class="ready-name">${esc(x.label)}</span>`;
      return `<li class="is-${x.state}"><span class="ready-icon">${icon(x.icon, 15)}</span>${name}
        <span class="ready-mark" title="${SAY[x.state]}" aria-label="${SAY[x.state]}">${icon(MARK[x.state], 17)}</span>
        ${x.state === "failed" ? `<span class="ready-why">${esc(p.prepare_errors[x.field])}
          <button type="button" class="button secondary small" data-retry-prepare="${x.field}">${icon("retry", 14)} Try again</button></span>` : ""}</li>`;
    }).join("")}</ul>`;
}
