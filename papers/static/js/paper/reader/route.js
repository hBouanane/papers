// The reader's back button (at the left of its tabs row): back to where you opened the paper from (a goal, Recall,
// the Map, another paper, the Library), named in its tooltip.
import { api, cameFrom } from "../../core.js";

const ORIGIN = { "/": "Library", "/goals": "Goals", "/recall": "Recall", "/map": "Map", "/settings": "Settings" };

export function setupRoute(r) {
  const { id } = r;
  const origin = cameFrom(`/papers/${id}`) || "/";
  const known = ORIGIN[origin] || /^\/(goals|papers)\/\d+$/.test(origin);
  const back = r.$("#reader-back");
  if (!back) return;
  back.href = known ? origin : "/";
  const name = (label) => { back.title = `Back to ${label}`; back.setAttribute("aria-label", back.title); };
  name(ORIGIN[origin] || (/^\/goals\/\d+$/.test(origin) ? "the goal" : /^\/papers\/\d+$/.test(origin) ? "the paper you came from" : "Library"));
  // Opened from a goal: name the goal once it's known.
  if (/^\/goals\/\d+$/.test(origin)) api("/topics").then((goals) => {
    const g = goals.find((x) => `/goals/${x.id}` === origin);
    if (g) name(g.goal);
  }).catch(() => {});
}
