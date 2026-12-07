// Where you are, floating at the top left under the bar, in the margin beside the page: where you came from › the
// paper (each a link back). Up there it leaves the bottom of the page to the ask box.
import { api, cameFrom, esc } from "../../core.js";

const ORIGIN = { "/": "Library", "/goals": "Goals", "/recall": "Recall", "/map": "Map", "/settings": "Settings" };

export function setupRoute(r) {
  const { id, paper: p } = r;
  const origin = cameFrom(`/papers/${id}`) || "/";
  const label = ORIGIN[origin] || (/^\/goals\/\d+$/.test(origin) ? "Goal" : /^\/papers\/\d+$/.test(origin) ? "Previous paper" : "Library");
  r.$("#route").innerHTML = `<a href="${ORIGIN[origin] || /^\/(goals|papers)\/\d+$/.test(origin) ? origin : "/"}" data-origin>${esc(label)}</a>
      <span aria-hidden="true">›</span><a href="/papers/${id}" class="route-paper" title="Back to ${esc(p.title)}">${esc(p.title)}</a>`;
  // Opened from a goal: name the goal once it's known.
  if (/^\/goals\/\d+$/.test(origin)) api("/topics").then((goals) => {
    const g = goals.find((x) => `/goals/${x.id}` === origin);
    if (g) r.$$("[data-origin]").forEach((a) => (a.textContent = g.goal));
  }).catch(() => {});
}
