// One search for everything (the sidebar's "Find a paper or ask…", or Ctrl K / ⌘K anywhere): your papers and goals by
// name, "Search inside your papers" (Recall, for an idea in your own words), and the things you do often. A pasted paper
// link adds the paper. Arrow keys move, Enter opens, Escape closes.
//
//   openCommandSearch({ papers, goals })   the lists the sidebar already has (asked again here if empty)
import { addFromLink, api, cite, esc, go, looksLikePaperLink, pct, toast, uploadPdfs } from "../core.js";
import { icon } from "../icons.js";

let shut = null;

export function openCommandSearch({ papers = [], goals = [] } = {}) {
  if (shut) return shut();
  const back = document.createElement("div");
  back.className = "finder-backdrop";
  back.innerHTML = `<div class="finder finder-cmd" role="dialog" aria-label="Find a paper or ask">
      <label class="finder-search">${icon("search", 18)}
        <input type="search" placeholder="Find a paper, a goal, or search inside your papers…" aria-label="Find a paper, a goal, or search inside your papers" autocomplete="off"></label>
      <div class="finder-list" role="listbox"></div>
      <div class="finder-foot"><span class="finder-keys"><kbd class="kbd-icon">${icon("up", 12)}</kbd><kbd class="kbd-icon">${icon("down", 12)}</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</span></div>
      <input type="file" accept="application/pdf,.pdf" hidden></div>`;
  document.body.append(back);
  const box = back.querySelector(".finder"), input = box.querySelector("input[type=search]"), list = box.querySelector(".finder-list");
  let at = 0, items = [];

  const actions = [
    { icon: "upload", title: "Upload a PDF", meta: "Add a paper from a file", run: () => box.querySelector("input[type=file]").click() },
    { icon: "goal", title: "New goal", meta: "Say what you want to understand", run: () => go("/goals") },
    { icon: "recall", title: "Recall", meta: "Where did I read that?", run: () => go("/recall") },
    { icon: "map", title: "Map", meta: "Which paper led you to which", run: () => go("/map") },
    { icon: "settings", title: "Settings", run: () => go("/settings") },
  ];
  const draw = () => {
    const raw = input.value.trim(), q = raw.toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    const has = (text) => words.every((w) => text.toLowerCase().includes(w));
    const groups = [];
    if (looksLikePaperLink(raw)) {
      groups.push(["Add", [{ icon: "link", title: "Add this paper and open it", meta: raw, run: () => addLink(raw) }]]);
    } else {
      const live = papers.filter((p) => !p.archived);
      const found = (words.length ? live.filter((p) => has(`${p.title} ${p.authors || ""} ${p.year || ""}`))
        : live.filter((p) => p.status === "reading")).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 8);
      if (found.length) groups.push([words.length ? "Papers" : "Reading now", found.map((p) => ({
        icon: "document", title: p.title, metaHtml: `${cite(p)}${p.progress ? ` · ${pct(p.progress)} read` : ""}`, run: () => go(`/papers/${p.id}/read`),
      }))]);
      const g = words.length ? goals.filter((x) => has(x.goal)).slice(0, 5) : [];
      if (g.length) groups.push(["Goals", g.map((x) => ({ icon: "folder", title: x.goal, run: () => go(`/goals/${x.id}`) }))]);
      if (words.length) groups.push(["Search inside your papers", [{ icon: "recall", title: `“${raw}”`, meta: "Find where you read about this, in your own words",
        run: () => { try { sessionStorage.setItem("papers.recall.q", raw); } catch { /* typed again */ } go("/recall"); } }]]);
      const act = words.length ? actions.filter((a) => has(`${a.title} ${a.meta || ""}`)) : actions;
      if (act.length) groups.push(["Do", act]);
    }
    items = groups.flatMap(([, list]) => list);
    at = Math.min(at, Math.max(0, items.length - 1));
    let i = 0;
    list.innerHTML = groups.map(([label, rows]) => `<div class="finder-group">${esc(label)}</div>${rows.map((it) => {
      const n = i++;
      return `<button type="button" class="finder-item${n === at ? " is-at" : ""}" data-i="${n}" role="option">${icon(it.icon, 16)}
        <span class="finder-text"><span class="finder-title">${esc(it.title)}</span>${it.meta || it.metaHtml ? `<span class="finder-meta">${it.metaHtml ?? esc(it.meta)}</span>` : ""}</span></button>`;
    }).join("")}`).join("") || `<p class="finder-none">Nothing matches. Paste a paper link to add it.</p>`;
  };
  const addLink = async (link) => {
    toast("Adding the paper from that link…");
    try { go(`/papers/${(await addFromLink(link)).id}/read`); } catch (e) { toast(e.message); }
  };
  const pick = (i) => {
    const it = items[i];
    if (!it) return;
    if (it.icon !== "upload") close();
    it.run();
  };

  input.addEventListener("input", () => { at = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(1, items.length);
      draw();
      list.querySelector(".is-at")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); pick(at); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });
  list.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) pick(Number(b.dataset.i)); });
  list.addEventListener("pointermove", (e) => {
    const b = e.target.closest("[data-i]");
    if (b && Number(b.dataset.i) !== at) { at = Number(b.dataset.i); list.querySelectorAll(".is-at").forEach((x) => x.classList.remove("is-at")); b.classList.add("is-at"); }
  });
  box.querySelector("input[type=file]").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    close();
    if (!file) return;
    const { added, errors } = await uploadPdfs([file], null, toast);
    if (errors.length) toast(errors.join(" "));
    else if (added[0]) go(`/papers/${added[0].id}/read`);
  });
  back.addEventListener("pointerdown", (e) => { if (e.target === back) close(); });

  function close() {
    back.remove();
    shut = null;
    removeEventListener("route", close);
  }
  shut = close;
  addEventListener("route", close);
  draw();
  input.focus();
  // The sidebar's lists may not be in yet (the search opened right as the app started): ask for them.
  if (!papers.length || !goals.length) {
    Promise.all([api("/papers"), api("/topics")]).then(([p, g]) => { papers = p; goals = g; if (shut === close) draw(); }).catch(() => {});
  }
}
