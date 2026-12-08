// Compare a goal's papers: one row per paper, one column per question, every cell citing the passages it comes from
// (papers/rag/compare.py). You choose the columns (the usual ones to start); a new column fills only itself, and the
// table is kept, so opening it again costs nothing. A cell's page opens the paper with that passage marked.
import { api, app, busy, esc, go, loading, setBar, toast } from "../core.js";
import { icon } from "../icons.js";
import { streamEvents } from "../chat/stream.js";
import { openAtPassage } from "../passage.js";

const SUGGEST = ["Problem", "Method", "Data", "Main result", "Limitations", "Model size", "Evaluation metric", "Compute", "Code available"];

export async function comparePage(id, stale) {
  app.innerHTML = `<div class="container page">${loading()}</div>`;
  const [goals, table] = await Promise.all([api("/topics"), api(`/topics/${id}/compare`)]);
  if (stale()) return;
  const goal = goals.find((g) => g.id === id);
  if (!goal) throw new Error("This goal doesn't exist. It may have been removed.");
  setBar({ back: { href: `/goals/${id}`, label: goal.goal.length > 40 ? goal.goal.slice(0, 38) + "…" : goal.goal } });
  let columns = table.columns;
  const cells = table.cells; // {paper_id: {column: {value, found, sources}}}
  const papers = table.papers;
  let filling = null;

  app.innerHTML = `<div class="container page compare-page">
    <div class="page-head page-head-split">
      <div><h1 class="page-title">Compare the papers</h1>
        <p class="lede">${esc(goal.goal)}: ${papers.length} paper${papers.length === 1 ? "" : "s"}, side by side. Every cell comes from its paper and cites the page.</p></div>
      <span class="bar-actions"><button type="button" class="button quiet" id="cmp-csv">${icon("download", 16)} Export CSV</button>
        <button type="button" class="button" id="cmp-fill">Fill the table</button></span>
    </div>
    <div class="cmp-cols" id="cmp-cols"></div>
    <div class="cmp-scroll sheet"><table class="cmp-table" id="cmp-table"></table></div>
    <p class="hint cmp-note">A cell says only what its paper's passages say. "Not in this paper" means its passages don't say it.</p>
  </div>`;

  const missing = () => papers.some((p) => columns.some((c) => !cells[p.id]?.[c]));
  const drawCols = () => {
    const free = SUGGEST.filter((s) => !columns.includes(s)).slice(0, 4);
    app.querySelector("#cmp-cols").innerHTML = `<span class="cmp-cols-label">Columns</span>
      ${columns.map((c) => `<span class="cmp-col">${esc(c)}<button type="button" data-redo="${esc(c)}" title="Fill this column again" aria-label="Fill ${esc(c)} again">${icon("retry", 12)}</button><button type="button" data-drop="${esc(c)}" title="Remove this column" aria-label="Remove ${esc(c)}">${icon("close", 12)}</button></span>`).join("")}
      <form class="cmp-add" id="cmp-add"><input name="col" maxlength="60" placeholder="Add a column: a question for every paper" aria-label="Add a column" autocomplete="off"></form>
      ${free.map((s) => `<button type="button" class="cmp-suggest" data-add="${esc(s)}">+ ${esc(s)}</button>`).join("")}`;
    app.querySelector("#cmp-fill").textContent = missing() ? "Fill the table" : "Filled";
    app.querySelector("#cmp-fill").disabled = !missing() || !!filling;
  };
  const cellHtml = (p, c) => {
    const cell = cells[p.id]?.[c];
    if (!cell) return `<td class="cmp-cell is-empty">${filling ? `<span class="cmp-wait"></span>` : `<span class="faint">·</span>`}</td>`;
    if (!cell.found) return `<td class="cmp-cell is-missing"><span class="faint">Not in this paper</span></td>`;
    return `<td class="cmp-cell"><span class="cmp-value">${esc(cell.value)}</span>
      <span class="cmp-cites">${cell.sources.map((s, i) => (cell.sources.findIndex((x) => x.page === s.page) < i ? "" : `<button type="button" class="cmp-cite" data-paper="${p.id}" data-col="${esc(c)}" data-i="${i}"
        title="${esc(s.text.slice(0, 280))}">${s.page ? `p. ${s.page}` : "text"}</button>`)).join("")}</span></td>`;
  };
  const drawTable = () => {
    app.querySelector("#cmp-table").innerHTML = papers.length ? `<thead><tr><th class="cmp-paper-h">Paper</th>${columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${papers.map((p) => `<tr data-paper="${p.id}"><th class="cmp-paper" scope="row"><a href="/papers/${p.id}"><span><span class="cmp-title">${esc(p.title)}</span><span class="faint">${p.year || ""}</span></span></a></th>
        ${columns.map((c) => cellHtml(p, c)).join("")}</tr>`).join("")}</tbody>`
      : `<tbody><tr><td class="pad faint">This goal has no papers yet.</td></tr></tbody>`;
  };
  const drawRow = (pid) => {
    const p = papers.find((x) => x.id === pid);
    const tr = app.querySelector(`tr[data-paper="${pid}"]`);
    if (p && tr) tr.querySelectorAll("td").forEach((td, i) => { td.outerHTML = cellHtml(p, columns[i]); });
  };

  const fill = async (button) => {
    if (filling || !missing()) return;
    filling = new AbortController();
    drawCols();
    drawTable();
    try {
      await busy(button, "Filling…", () => streamEvents(`/topics/${id}/compare`, { columns }, (type, msg) => {
        if (type === "row") { cells[msg.paper_id] = { ...cells[msg.paper_id], ...msg.cells }; drawRow(msg.paper_id); }
      }, { signal: filling.signal }));
    } catch (err) {
      if (err.name !== "AbortError") toast(err.message);
    } finally {
      filling = null;
      drawCols();
      drawTable();
    }
  };

  drawCols();
  drawTable();
  app.querySelector("#cmp-fill").onclick = (e) => fill(e.currentTarget);
  app.querySelector("#cmp-cols").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = e.target.querySelector("input"), col = input.value.trim();
    if (!col || columns.includes(col)) return;
    if (columns.length >= 8) return toast("Eight columns at most: remove one first.");
    columns = [...columns, col];
    drawCols();
    drawTable();
    fill(app.querySelector("#cmp-fill"));
  });
  app.querySelector("#cmp-cols").addEventListener("click", async (e) => {
    const add = e.target.closest("[data-add]")?.dataset.add;
    if (add && !filling) {
      if (columns.length >= 8) return toast("Eight columns at most: remove one first.");
      columns = [...columns, add];
      drawCols();
      drawTable();
      return fill(app.querySelector("#cmp-fill"));
    }
    const drop = e.target.closest("[data-drop]")?.dataset.drop;
    if (drop && !filling) { columns = columns.filter((c) => c !== drop); drawCols(); drawTable(); return; }
    const redo = e.target.closest("[data-redo]")?.dataset.redo;
    if (redo && !filling) {
      await api(`/topics/${id}/compare?column=${encodeURIComponent(redo)}`, { method: "DELETE" });
      papers.forEach((p) => { if (cells[p.id]) delete cells[p.id][redo]; });
      drawTable();
      fill(app.querySelector("#cmp-fill"));
    }
  });
  app.querySelector("#cmp-table").addEventListener("click", (e) => {
    const b = e.target.closest(".cmp-cite");
    if (!b) return;
    const s = cells[b.dataset.paper][b.dataset.col].sources[b.dataset.i];
    openAtPassage(go, b.dataset.paper, s.page, s.text);
  });
  app.querySelector("#cmp-csv").onclick = () => {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["Paper", "Year", ...columns.flatMap((c) => [c, `${c} (pages)`])].map(q).join(",")];
    for (const p of papers) {
      rows.push([p.title, p.year || "", ...columns.flatMap((c) => {
        const cell = cells[p.id]?.[c];
        return cell?.found ? [cell.value, cell.sources.map((s) => s.page).filter(Boolean).join("; ")] : [cell ? "Not in this paper" : "", ""];
      })].map(q).join(","));
    }
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv" })),
      download: `${goal.goal.slice(0, 50).replace(/[^\w -]+/g, "").trim() || "papers"} - comparison.csv`,
    });
    a.click();
    URL.revokeObjectURL(a.href);
  };
}
