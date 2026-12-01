// Designing a reading roadmap by hand, and sharing it (papers/roadmap_share.py).
//
//   editRoadmap(box, goalId, plan, onSaved)   the roadmap as a form: intro, stages (title, why, order) and their papers
//                                             (order, why read it, minutes); papers from your library or from a link
//   shareRoadmap(goalId, plan)                a dialog: download the roadmap as a page to send, or copy it as text
//   importRoadmap()                           pick a shared roadmap file; it becomes a new goal
import { api, esc, go, toast } from "../core.js";
import { icon } from "../icons.js";

const STAGE_NAMES = ["The basics", "The core", "Going further", "The newest work"];

export function editRoadmap(box, goalId, plan, onSaved) {
  // A copy to change; nothing is kept until Save.
  const draft = {
    intro: plan?.intro || "",
    stages: (plan?.stages?.length ? plan.stages : [{ title: STAGE_NAMES[0], why: "", items: [] }])
      .map((s) => ({ title: s.title, why: s.why || "", items: s.items.map((i) => ({ ...i })) })),
  };
  let library = null; // your papers, for the picker (fetched once)
  const before = box.innerHTML;

  const itemRow = (i, s, k) => `<li class="rme-item" data-s="${s}" data-i="${k}">
      <div class="rme-item-main">
        <span class="rme-title">${esc(i.title)}</span>
        <span class="rme-meta">${esc([String(i.authors || "").split(",")[0], i.year].filter(Boolean).join(" · "))}${i.paper_id ? " · in your library" : ""}</span>
        <input class="rme-reason" data-field="reason" value="${esc(i.reason || "")}" placeholder="Why read it, and why at this point" maxlength="600">
      </div>
      <label class="rme-min" title="About how long a careful first read takes"><input type="number" min="0" max="240" step="5"
        data-field="minutes" value="${i.minutes || ""}" placeholder="–"> min</label>
      <span class="rme-tools">
        <button type="button" class="icon-button" data-act="up" title="Move up" aria-label="Move up">${icon("up", 15)}</button>
        <button type="button" class="icon-button" data-act="down" title="Move down" aria-label="Move down">${icon("down", 15)}</button>
        <button type="button" class="icon-button" data-act="remove" title="Take it out" aria-label="Take it out">${icon("close", 15)}</button>
      </span></li>`;

  const draw = () => {
    box.innerHTML = `<div class="rme">
      <div class="rme-head"><div><strong>Designing the roadmap</strong>
        <span class="hint">Stages in the order to read them, papers in each. Nothing changes until you save.</span></div>
        <span class="rme-actions"><button type="button" class="button secondary" data-act="cancel">Cancel</button>
          <button type="button" class="button" data-act="save">Save roadmap</button></span></div>
      <label class="rme-intro"><span>The path, in a sentence or two</span>
        <textarea data-field="intro" rows="2" maxlength="1000" placeholder="Start with the classic that started it, then the methods everyone uses, then what's new.">${esc(draft.intro)}</textarea></label>
      <ol class="rme-stages">${draft.stages.map((st, s) => `<li class="rme-stage sheet" data-s="${s}">
        <div class="rme-stage-head"><span class="rm-step num" aria-hidden="true">${s + 1}</span>
          <input class="rme-stage-title" data-field="title" value="${esc(st.title)}" placeholder="Stage name" maxlength="120" aria-label="Stage ${s + 1} name">
          <span class="rme-tools">
            <button type="button" class="icon-button" data-act="stage-up" title="Move this stage up" aria-label="Move stage up" ${s ? "" : "disabled"}>${icon("up", 15)}</button>
            <button type="button" class="icon-button" data-act="stage-down" title="Move this stage down" aria-label="Move stage down" ${s < draft.stages.length - 1 ? "" : "disabled"}>${icon("down", 15)}</button>
            <button type="button" class="icon-button" data-act="stage-remove" title="Remove this stage" aria-label="Remove stage">${icon("trash", 15)}</button>
          </span></div>
        <input class="rme-why" data-field="why" value="${esc(st.why)}" placeholder="What this stage gives the reader (optional)" maxlength="600">
        <ul class="rme-items">${st.items.map((i, k) => itemRow(i, s, k)).join("") || `<li class="rme-empty hint">No papers yet.</li>`}</ul>
        <form class="rme-add" data-s="${s}">
          ${icon("plus", 16)}<input list="rme-library" placeholder="Add a paper: pick one of yours, or paste an arXiv, DOI or Semantic Scholar link" aria-label="Add a paper to stage ${s + 1}">
          <button class="button secondary small">Add</button><p class="rme-error error" hidden></p></form>
      </li>`).join("")}</ol>
      <button type="button" class="button quiet rme-add-stage" data-act="stage-add">${icon("plus", 16)} Add a stage</button>
      <datalist id="rme-library">${(library || []).map((p) => `<option value="${esc(p.title)}"></option>`).join("")}</datalist>
    </div>`;
  };

  // What's typed is kept in the draft as it's typed, so redrawing (moving things) never loses it.
  box.oninput = (e) => {
    const f = e.target.dataset.field;
    if (!f) return;
    if (f === "intro") draft.intro = e.target.value;
    const stage = draft.stages[e.target.closest("[data-s]")?.dataset.s];
    const item = e.target.closest(".rme-item");
    if (item) stage.items[item.dataset.i][f] = f === "minutes" ? Number(e.target.value) || 0 : e.target.value;
    else if (stage && (f === "title" || f === "why")) stage[f] = e.target.value;
  };

  const move = (list, k, by) => { const [x] = list.splice(k, 1); list.splice(k + by, 0, x); };
  box.onclick = async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    const s = Number(e.target.closest("[data-s]")?.dataset.s);
    const k = Number(e.target.closest(".rme-item")?.dataset.i);
    const stages = draft.stages;
    if (act === "cancel") { box.innerHTML = before; box.onclick = box.oninput = box.onsubmit = null; onSaved(null); return; }
    if (act === "save") return save(e.target.closest("button"));
    if (act === "stage-add") stages.push({ title: STAGE_NAMES[stages.length] || `Stage ${stages.length + 1}`, why: "", items: [] });
    if (act === "stage-up") move(stages, s, -1);
    if (act === "stage-down") move(stages, s, 1);
    if (act === "stage-remove") {
      if (stages[s].items.length && s > 0) stages[s - 1].items.push(...stages[s].items); // its papers aren't lost
      else if (stages[s].items.length && stages[s + 1]) stages[s + 1].items.unshift(...stages[s].items);
      stages.splice(s, 1);
      if (!stages.length) stages.push({ title: STAGE_NAMES[0], why: "", items: [] });
    }
    // Moving a paper past the top or bottom of its stage takes it into the next stage.
    if (act === "up") {
      if (k > 0) move(stages[s].items, k, -1);
      else if (s > 0) stages[s - 1].items.push(stages[s].items.shift());
    }
    if (act === "down") {
      if (k < stages[s].items.length - 1) move(stages[s].items, k, 1);
      else if (s < stages.length - 1) stages[s + 1].items.unshift(stages[s].items.pop());
    }
    if (act === "remove") stages[s].items.splice(k, 1);
    draw();
  };

  box.onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target.closest(".rme-add");
    const input = form.querySelector("input"), error = form.querySelector(".rme-error"), button = form.querySelector("button");
    const text = input.value.trim();
    if (!text) return;
    const mine = (library || []).find((p) => p.title.toLowerCase() === text.toLowerCase());
    button.disabled = true;
    error.hidden = true;
    try {
      const item = await api("/roadmap-paper", { method: "POST", json: mine ? { paper_id: mine.id } : { link: text } });
      const all = draft.stages.flatMap((st) => st.items);
      if (all.some((i) => (i.external_id && i.external_id === item.external_id) || i.title === item.title)) {
        throw new Error("That paper is already in the roadmap.");
      }
      draft.stages[form.dataset.s].items.push(item);
      draw();
      box.querySelector(`.rme-add[data-s="${form.dataset.s}"] input`)?.focus();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      button.disabled = false;
    }
  };

  const save = async (button) => {
    button.disabled = true;
    try {
      const saved = await api(`/topics/${goalId}/roadmap`, { method: "PUT", json: draft });
      box.onclick = box.oninput = box.onsubmit = null;
      toast("Roadmap saved.");
      onSaved(saved);
    } catch (err) { toast(err.message); button.disabled = false; }
  };

  draw();
  box.querySelector(".rme-stage-title")?.focus();
  api("/papers").then((list) => { library = list; draw(); }).catch(() => {});
}

// ---------- Sharing ----------
function asText(plan) {
  const lines = [`# ${plan.goal}`, ""];
  if (plan.intro) lines.push(plan.intro, "");
  plan.stages.filter((s) => s.items.length).forEach((s, n) => {
    lines.push(`## ${n + 1}. ${s.title}`);
    if (s.why) lines.push(s.why);
    s.items.forEach((i) => {
      const link = i.url || (String(i.external_id || "").startsWith("arXiv:") ? `https://arxiv.org/abs/${i.external_id.slice(6)}` : "");
      lines.push(`- ${link ? `[${i.title}](${link})` : i.title}${i.year ? ` (${i.year})` : ""}${i.reason ? `: ${i.reason}` : ""}`);
    });
    lines.push("");
  });
  return lines.join("\n").trim() + "\n";
}

export function shareRoadmap(goalId, plan, name = "") {
  const count = plan.stages.reduce((n, s) => n + s.items.length, 0);
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog share-dialog";
  dialog.innerHTML = `<form method="dialog">
    <div class="confirm-icon" aria-hidden="true">${icon("share", 20)}</div>
    <div class="confirm-text"><h2>Share this roadmap</h2>
      <p>${count} paper${count === 1 ? "" : "s"} in ${plan.stages.length} stage${plan.stages.length === 1 ? "" : "s"}, with your notes on why to read each.
        Only the papers' public details go in it: nothing from your library, notes or progress.</p></div>
    <div class="share-options">
      <a class="share-option" href="/api/topics/${goalId}/roadmap/share" download>
        <span class="share-option-icon">${icon("download", 20)}</span>
        <span><strong>Download it as a page</strong><span>Send the file to anyone. It opens in any browser, and with Papers
          it can be imported: the goal, its roadmap and its papers are set up in one go.</span></span></a>
      <button type="button" class="share-option" data-copy>
        <span class="share-option-icon">${icon("copy", 20)}</span>
        <span><strong>Copy it as text</strong><span>A list with links, to paste in a message, a post or your notes.</span></span></button>
    </div>
    <p class="share-by hint">${name ? `Shared as <strong>${esc(name)}</strong>.` : `Your name isn't set, so it's shared without one.`}
      <a href="/settings">Change in Settings</a></p>
    <div class="confirm-foot"><button value="close" class="button secondary" autofocus>Done</button></div></form>`;
  document.body.append(dialog);
  dialog.addEventListener("click", async (e) => {
    if (e.target === dialog) dialog.close();
    if (e.target.closest("[data-copy]")) {
      await navigator.clipboard?.writeText(asText(plan)).catch(() => {});
      toast("Roadmap copied as text.");
    }
    if (e.target.closest("a[href='/settings']")) { e.preventDefault(); dialog.close(); go("/settings"); }
  });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.showModal();
}

// ---------- Importing ----------
export function importRoadmap() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".html,.htm,.json,text/html,application/json";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    try {
      const r = await fetch("/api/roadmaps/import", { method: "POST", body });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || "That roadmap couldn't be imported.");
      toast(`Imported "${data.goal}" with its ${data.papers === 1 ? "paper" : `${data.papers} papers`}. Their PDFs are downloading.`);
      go(`/goals/${data.topic_id}`);
    } catch (err) { toast(err.message); }
  };
  input.click();
}
