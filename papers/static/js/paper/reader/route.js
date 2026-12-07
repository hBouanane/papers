// Where you are, at the start of the reader's bar: where you came from › the paper (each a link back). Up there it
// leaves the bottom of the page to the ask box.
import { api, cameFrom, esc } from "../../core.js";

const ORIGIN = { "/": "Library", "/goals": "Goals", "/recall": "Recall", "/map": "Map", "/settings": "Settings" };

export function setupRoute(r) {
  const { id, paper: p } = r;
  const origin = cameFrom(`/papers/${id}`) || "/";
  const label = ORIGIN[origin] || (/^\/goals\/\d+$/.test(origin) ? "Goal" : /^\/papers\/\d+$/.test(origin) ? "Previous paper" : "Library");
  r.$("#route").innerHTML = `<svg class="route-back" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <a href="${ORIGIN[origin] || /^\/(goals|papers)\/\d+$/.test(origin) ? origin : "/"}" data-origin>${esc(label)}</a>
      <span aria-hidden="true">›</span><a href="/papers/${id}" class="route-paper" title="Back to ${esc(p.title)}">${esc(p.title)}</a>`;
  // Opened from a goal: name the goal once it's known.
  if (/^\/goals\/\d+$/.test(origin)) api("/topics").then((goals) => {
    const g = goals.find((x) => `/goals/${x.id}` === origin);
    if (g) r.$$("[data-origin]").forEach((a) => (a.textContent = g.goal));
  }).catch(() => {});
}
