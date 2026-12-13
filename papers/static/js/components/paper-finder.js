// "Open a paper" from the reader's tab row (the + after the tabs): a small finder under the button, so you never
// leave the reader to open another paper. Type to search your library by title or author; the papers you touched last
// come first, and the ones already open as tabs say so (picking one just switches to it). A pasted paper link adds
// the paper and opens it; "Upload a PDF" does the same with a file.
//
//   openPaperFinder(anchor, { openIds, onPick })   anchor: the + button; openIds: the papers open as tabs;
//   onPick(id, title): where the paper opens (a side of a split, split.js); without it, the reader
import { addFromLink, api, cite, esc, go, looksLikePaperLink, pct, toast, uploadPdfs } from "../core.js";
import { icon } from "../icons.js";

let papers = null; // the library, loaded once per visit and refreshed in the background each time the finder opens
let shut = null; // closes the finder that is open

export async function openPaperFinder(anchor, { openIds = [], onPick = null } = {}) {
  const openIt = (p) => (onPick ? onPick(p.id, p.title) : go(`/papers/${p.id}/read`));
  if (shut) return shut();
  const box = document.createElement("div");
  box.className = "finder";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Open a paper");
  box.innerHTML = `<label class="finder-search">${icon("search", 16)}
      <input type="search" placeholder="Find a paper, or paste a link" aria-label="Find a paper, or paste a link to add one" autocomplete="off"></label>
    <div class="finder-list" role="listbox"></div>
    <div class="finder-foot">
      <label class="button quiet small finder-upload">${icon("upload", 15)}<span>Upload a PDF</span>
        <input type="file" accept="application/pdf,.pdf" hidden></label>
      <span class="finder-keys"><kbd class="kbd-icon">${icon("up", 12)}</kbd><kbd class="kbd-icon">${icon("down", 12)}</kbd> to pick, <kbd>Enter</kbd> to open</span>
    </div>`;
  document.body.append(box);
  const input = box.querySelector("input[type=search]"), list = box.querySelector(".finder-list");
  const place = () => {
    const a = anchor.getBoundingClientRect();
    box.style.top = `${a.bottom + 6}px`;
    box.style.left = `${Math.max(8, Math.min(a.left - 12, innerWidth - box.offsetWidth - 8))}px`;
  };
  place();

  let at = 0, shown = [];
  const open = new Set(openIds.map(Number));
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    if (looksLikePaperLink(input.value)) {
      shown = [{ link: input.value.trim() }];
    } else {
      const words = q.split(/\s+/).filter(Boolean);
      shown = (papers || []).filter((p) => !p.archived)
        .filter((p) => words.every((w) => `${p.title} ${p.authors || ""} ${p.year || ""}`.toLowerCase().includes(w)))
        .sort((a, b) => (open.has(b.id) - open.has(a.id)) || String(b.updated_at).localeCompare(String(a.updated_at)))
        .slice(0, 40);
    }
    at = Math.min(at, Math.max(0, shown.length - 1));
    list.innerHTML = !papers ? `<p class="finder-none">Loading your papers…</p>`
      : !shown.length ? `<p class="finder-none">No paper matches “${esc(input.value.trim())}”. Paste a link to add one.</p>`
      : shown.map((p, i) => p.link
        ? `<button type="button" class="finder-item${i === at ? " is-at" : ""}" data-i="${i}" role="option">
            ${icon("link", 16)}<span class="finder-text"><span class="finder-title">Add this paper and open it</span>
            <span class="finder-meta">${esc(p.link)}</span></span></button>`
        : `<button type="button" class="finder-item${i === at ? " is-at" : ""}" data-i="${i}" role="option">
            ${icon("document", 16)}<span class="finder-text"><span class="finder-title">${esc(p.title)}</span>
            <span class="finder-meta">${cite(p)}${p.progress ? ` · ${pct(p.progress)} read` : ""}</span></span>
            ${open.has(p.id) ? `<span class="finder-tag">Open</span>` : ""}</button>`).join("");
  };
  const pick = async (i) => {
    const p = shown[i];
    if (!p) return;
    close();
    if (!p.link) return openIt(p);
    toast("Adding the paper from that link…");
    try { openIt(await addFromLink(p.link)); } catch (e) { toast(e.message); }
  };

  input.addEventListener("input", () => { at = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(1, shown.length);
      draw();
      list.querySelector(".is-at")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); pick(at); }
    else if (e.key === "Escape") { e.preventDefault(); close(); anchor.focus(); }
  });
  list.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) pick(Number(b.dataset.i)); });
  list.addEventListener("pointermove", (e) => {
    const b = e.target.closest("[data-i]");
    if (b && Number(b.dataset.i) !== at) { at = Number(b.dataset.i); list.querySelectorAll(".is-at").forEach((x) => x.classList.remove("is-at")); b.classList.add("is-at"); }
  });
  box.querySelector("input[type=file]").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    close();
    const { added, errors } = await uploadPdfs([file], null, toast);
    if (errors.length) toast(errors.join(" "));
    else if (added[0]) openIt(added[0]);
  });

  // Closes on a click outside, on Escape, when the window is resized, and when you go to another page.
  const outside = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(); };
  function close() {
    box.remove();
    shut = null;
    document.removeEventListener("pointerdown", outside, true);
    removeEventListener("resize", close);
    removeEventListener("route", close);
  }
  shut = close;
  document.addEventListener("pointerdown", outside, true);
  addEventListener("resize", close);
  addEventListener("route", close);

  draw();
  input.focus();
  try {
    papers = await api("/papers");
    if (shut === close) draw();
  } catch (e) {
    if (!papers) list.innerHTML = `<p class="finder-none error">${esc(e.message)}</p>`;
  }
}
