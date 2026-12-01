// Putting papers you already have into a goal: your library as a list to search and tick, the papers in no goal
// first, each saying which goals it's in already. A paper is kept once and can be in several goals, so adding it
// here doesn't take it out of the others.
//
//   pickFromLibrary({ id, goal }, () => redraw())
import { api, esc, toast } from "../core.js";
import { cover, drawCovers } from "../covers.js";
import { icon } from "../icons.js";

export async function pickFromLibrary(goal, onAdded) {
  const [papers, goals] = await Promise.all([api("/papers"), api("/topics")]);
  const names = Object.fromEntries(goals.map((g) => [g.id, g.goal]));
  const goalsOf = (p) => (p.topic_ids || []).filter((g) => names[g]);
  const here = (p) => goalsOf(p).includes(goal.id);
  const loose = papers.filter((p) => !goalsOf(p).length);
  let filter = loose.length ? "loose" : "all";
  const chosen = new Set();

  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog picker-dialog";
  dialog.innerHTML = `<form method="dialog">
    <div class="picker-head">
      <h2>Add papers you have</h2>
      <p class="hint">To <strong>${esc(goal.goal)}</strong>. A paper can be in several goals: it stays in its others, and is kept once.</p>
      <label class="picker-search">${icon("search", 16)}<input type="search" placeholder="Search your papers by title or author" aria-label="Search your papers"></label>
      <div class="picker-filters" role="tablist">
        <button type="button" class="chip" data-filter="loose" role="tab">In no goal <span class="num">${loose.length}</span></button>
        <button type="button" class="chip" data-filter="all" role="tab">All your papers <span class="num">${papers.length}</span></button>
      </div>
    </div>
    <ul class="picker-list" role="listbox" aria-multiselectable="true"></ul>
    <div class="picker-foot"><span class="hint picker-count"></span><span class="picker-gap"></span>
      <button value="cancel" class="button secondary">Cancel</button>
      <button type="button" class="button" data-add disabled>Add</button></div></form>`;
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s);
  const search = $("input[type=search]");

  const draw = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const list = papers
      .filter((p) => filter === "all" || !goalsOf(p).length)
      .filter((p) => words.every((w) => `${p.title} ${p.authors || ""}`.toLowerCase().includes(w)))
      .sort((a, b) => here(a) - here(b)); // the ones already here at the end
    dialog.querySelectorAll("[data-filter]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.filter === filter)));
    $(".picker-list").innerHTML = list.length ? list.map((p) => {
      const inHere = here(p), other = goalsOf(p).filter((g) => g !== goal.id);
      return `<li><label class="picker-row${inHere ? " is-here" : ""}">
        <input type="checkbox" value="${p.id}" ${inHere || chosen.has(p.id) ? "checked" : ""} ${inHere ? "disabled" : ""}>
        <span class="picker-cover" aria-hidden="true">${cover(p, "small")}</span>
        <span class="picker-text"><span class="picker-title">${esc(p.title)}</span>
          <span class="picker-meta">${esc([String(p.authors || "").split(",")[0], p.year].filter(Boolean).join(" · "))}</span>
          <span class="picker-goals">${inHere ? `<span class="tag is-here">In this goal</span>` : ""}
            ${other.map((g) => `<span class="tag">${esc(names[g])}</span>`).join("")}
            ${!inHere && !other.length ? `<span class="tag is-loose">In no goal</span>` : ""}</span></span></label></li>`;
    }).join("") : `<li class="picker-empty hint">${words.length ? "No paper matches that." : filter === "loose" ? "Every paper you have is in a goal. See all your papers." : "No papers in your library yet."}</li>`;
    drawCovers($(".picker-list"));
    drawFoot();
  };
  // The count and the button only: ticking never redraws the list (your place in it stays).
  const drawFoot = () => {
    const n = chosen.size;
    $("[data-add]").disabled = !n;
    $("[data-add]").textContent = n ? `Add ${n} paper${n === 1 ? "" : "s"}` : "Add";
    $(".picker-count").textContent = n ? `${n} chosen` : "Tick the papers to add";
  };

  search.oninput = draw;
  dialog.addEventListener("change", (e) => {
    if (e.target.type !== "checkbox") return;
    const id = Number(e.target.value);
    if (e.target.checked) chosen.add(id); else chosen.delete(id);
    drawFoot();
  });
  dialog.addEventListener("click", async (e) => {
    if (e.target === dialog) return dialog.close();
    const f = e.target.closest("[data-filter]");
    if (f) { filter = f.dataset.filter; draw(); }
    const add = e.target.closest("[data-add]");
    if (add && chosen.size) {
      add.disabled = true;
      try {
        await api(`/topics/${goal.id}/papers`, { method: "POST", json: { paper_ids: [...chosen] } });
        toast(`Added ${chosen.size} paper${chosen.size === 1 ? "" : "s"} to "${goal.goal}".`);
        dialog.close();
        onAdded?.();
      } catch (err) { toast(err.message); add.disabled = false; }
    }
  });
  dialog.addEventListener("close", () => dialog.remove());
  draw();
  dialog.showModal();
  search.focus();
}
