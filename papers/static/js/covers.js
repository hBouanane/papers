// Paper covers: the first page of the paper's PDF, drawn small, like a book on a shelf.
// Papers without a PDF get a typeset cover instead (title in the paper serif, authors, year). While a page is
// being drawn its cover is a sketch of a paper page with a soft shimmer, so it reads as "coming". Every cover on
// the page is drawn right away in the background, one at a time: those on screen first, then the rest in page
// order, so they're ready before you scroll to them. Kept in the browser's cache, the next visit shows them at once.
// A paper whose PDF is still downloading starts with the typeset cover; the page it's on keeps asking which
// PDFs have arrived and swaps the first page in when one does, so nothing has to be reopened to see it.
import { cite, esc } from "./core.js";

const RENDER_WIDTH = 240; // CSS px; the largest cover is about this wide
const drawn = new Map(); // paper id -> Promise of an image URL (or null when the PDF can't be drawn)
const CACHE = "paper-covers-v1";
const key = (id) => `/covers/${encodeURIComponent(id)}.png`;
// The drawing queue: covers on screen go before the others (one PDF is drawn at a time; each takes a moment).
const soon = [], later = [];
let drawing = false;
function enqueue(job, urgent) {
  return new Promise((resolve) => {
    (urgent ? soon : later).push(() => job().then(resolve, () => resolve(null)));
    if (!drawing) pump();
  });
}
async function pump() {
  drawing = true;
  while (soon.length || later.length) await (soon.shift() || later.shift())();
  drawing = false;
}

// The browser's Cache Storage survives reloads; it may be missing (or refuse) in private windows.
async function cached(id) {
  try { return await (await caches.open(CACHE)).match(key(id)).then((r) => r?.blob()); } catch { return null; }
}
async function keep(id, blob) {
  try { await (await caches.open(CACHE)).put(key(id), new Response(blob, { headers: { "content-type": "image/png" } })); } catch { /* fine */ }
}

// `size` is "large" (the paper you're reading, a paper's own page) or "small" (a row of covers).
// Every cover has a second sheet tilted behind it; inside a link, hovering lifts the page and fans the sheet.
export function cover(p, size = "small") {
  return `<span class="cover-wrap"><span class="cover-sheet" aria-hidden="true"></span>
    <span class="cover cover-${size}" data-cover="${esc(String(p.id))}" ${p.has_pdf || p.file ? "data-pdf" : ""}${p.file ? ` data-file="${esc(p.file)}"` : ""}>
    <span class="cover-type" aria-hidden="true">
      <span class="cover-title">${esc(p.title)}</span>
      ${p.authors || p.year ? `<span class="cover-rule"></span><span class="cover-cite">${cite(p)}</span>` : ""}
    </span></span></span>`;
}

function thumbnail(id, file = `/api/papers/${id}/file`, urgent = true) {
  if (!drawn.has(id)) {
    const job = cached(id).then((blob) => blob || enqueue(async () => {
      const { renderThumbnail } = await import("./pdfview.js");
      const canvas = await renderThumbnail(file, document.createElement("canvas"), RENDER_WIDTH);
      const drawnBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (drawnBlob) await keep(id, drawnBlob);
      return drawnBlob;
    }, urgent).catch(() => null)) // a broken PDF keeps its typeset cover
      .then((blob) => (blob ? URL.createObjectURL(blob) : null));
    drawn.set(id, job);
    job.then((src) => { if (!src && drawn.get(id) === job) drawn.delete(id); }); // a failure isn't remembered: try again next time
  }
  return drawn.get(id);
}

async function fill(el, tries = 2, urgent = true) {
  el.dataset.asked = "1";
  const src = await thumbnail(el.dataset.cover, el.dataset.file, urgent);
  if (!src && tries > 0 && el.isConnected) return void setTimeout(() => fill(el, tries - 1, urgent), 4000); // just arrived, perhaps
  if (!src) return void el.classList.add("no-page"); // (the typeset cover, then)
  if (!el.isConnected || el.querySelector("img")) return;
  const img = new Image();
  img.alt = "";
  img.onload = () => el.classList.add("has-page");
  img.src = src;
  el.append(img);
}

// Covers of papers with no PDF yet, waiting for one. One timer for the whole app asks the server every few
// seconds which PDFs exist, for as long as a waiting cover is on screen (five minutes at most per cover).
const waiting = new Map(); // element -> when to give up
let asking = null;
function waitForPdfs(root) {
  for (const el of root.querySelectorAll(".cover[data-cover]:not([data-pdf])")) {
    if (/^\d+$/.test(el.dataset.cover) && !waiting.has(el)) waiting.set(el, Date.now() + 5 * 60 * 1000);
  }
  if (!waiting.size || asking) return;
  asking = setInterval(async () => {
    for (const [el, until] of waiting) if (!el.isConnected || Date.now() > until) waiting.delete(el);
    if (!waiting.size) { clearInterval(asking); asking = null; return; }
    let have;
    try { have = new Set(await (await fetch("/api/papers/with-pdf")).json()); } catch { return; }
    for (const el of [...waiting.keys()]) {
      if (!have.has(Number(el.dataset.cover))) continue;
      waiting.delete(el);
      el.setAttribute("data-pdf", "");
      fill(el);
    }
  }, 5000);
}

// Draws every cover inside `root`: those on screen (or about to be) first, the rest right after, in page order.
export function drawCovers(root) {
  waitForPdfs(root);
  const covers = [...root.querySelectorAll(".cover[data-pdf]")];
  if (!covers.length) return;
  if (!("IntersectionObserver" in window)) return covers.forEach((el) => fill(el));
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target);
    if (!e.target.dataset.asked) fill(e.target);
  }), { rootMargin: "300px" });
  covers.forEach((el) => seen.observe(el));
  // (after the ones on screen have asked, so they go first)
  setTimeout(() => covers.forEach((el) => { if (!el.dataset.asked && el.isConnected) fill(el, 2, false); }), 120);
}

// After a new PDF is uploaded the old drawing is stale.
export function forgetCover(id) {
  drawn.delete(String(id));
  globalThis.caches?.open(CACHE).then((c) => c.delete(key(id))).catch(() => {});
}
