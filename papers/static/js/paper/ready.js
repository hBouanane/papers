// Getting a paper ready, on its page: each part with where it is. The PDF and its text are there as soon as it's
// uploaded; the details (title, authors), the figures and the AI's reading (overview, words, questions, references)
// come in the background, each on its own. What's ready can be opened at once; a part that failed says so, with
// Try again. Shown while anything is still on its way, or failed.
import { esc } from "../core.js";

const AI_PARTS = [["skim", "Overview", "overview"], ["glossary", "Words", "words"], ["quiz", "Review questions", null], ["refs", "References", "refs"]];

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
    { label: p.has_pdf ? "The PDF" : "The text", state: p.has_pdf || p.text ? "done" : "off", href: `/papers/${p.id}/read` },
    { label: "Title and authors", state: p.describing ? "working" : "done" },
    { label: "Figures and tables", state: figures, tab: "figures" },
    ...AI_PARTS.map(([field, label, tab]) => ({ field, label, tab, state: ai(field) })),
  ];
}

// Still something to wait for (the page keeps watching while this is true).
export const stillComing = (p, settings) => parts(p, settings).some((x) => x.state === "working" || x.state === "waiting");

const ICON = { done: "✓", working: "", waiting: "·", failed: "!", off: "–" };
const SAY = { done: "Ready", working: "Working on it", waiting: "Next", failed: "Couldn't be done", off: "Not available" };

export function drawReadiness(box, p, settings) {
  const list = parts(p, settings);
  const failed = list.filter((x) => x.state === "failed");
  if (!stillComing(p, settings) && !failed.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<h3>Getting it ready</h3>
    <p class="ready-lede">${p.has_pdf || p.text ? "You can already read it. The rest arrives as it's done." : "Upload the PDF to read it."}</p>
    <ul class="ready-list">${list.filter((x) => x.state !== "off").map((x) => {
      const name = x.state === "done" && (x.href || x.tab)
        ? (x.href ? `<a href="${x.href}">${esc(x.label)}</a>` : `<button type="button" class="link-button" data-ready-tab="${x.tab}">${esc(x.label)}</button>`)
        : `<span>${esc(x.label)}</span>`;
      return `<li class="is-${x.state}" title="${SAY[x.state]}"><span class="ready-mark" aria-label="${SAY[x.state]}">${x.state === "working" ? `<span class="dot-pulse"></span>` : ICON[x.state]}</span>
        ${name}${x.state === "failed" ? `<span class="ready-why">${esc(p.prepare_errors[x.field])}</span>
          <button type="button" class="button secondary small" data-retry-prepare="${x.field}">Try again</button>` : ""}</li>`;
    }).join("")}</ul>`;
}
