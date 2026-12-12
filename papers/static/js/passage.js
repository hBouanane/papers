// Opening a paper at a cited passage, with the passage marked: the check-it-in-one-click part of a cited answer.
// A passage comes from the server's own reading of the PDF, so its text never matches the PDF's text layer exactly
// (ligatures, hyphens at line ends, spacing, a passage running onto the next page). It is found by comparing letters
// and digits only, from the first piece of it that is on the page to the last.
import { lineBoxes } from "./highlights.js";

const KEY = (id) => `papers.cite.${id}`;
const PIECE = 24; // letters and digits per probe: long enough to be unique in a page

// Ask the reader to open paper `id` at `page` with `text` marked, then go there.
export function openAtPassage(go, id, page, text) {
  try {
    if (page) sessionStorage.setItem(`papers.page.${id}`, page);
    if (text) sessionStorage.setItem(KEY(id), JSON.stringify({ page: Number(page) || null, text }));
  } catch { /* opens at the page, unmarked */ }
  go(`/papers/${id}/read`);
}

// The passage the reader was asked to mark, once.
export function takePassage(id) {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY(id)) || "null");
    sessionStorage.removeItem(KEY(id));
    return p?.text ? p : null;
  } catch { return null; }
}

const fold = (s) => [...s.normalize("NFKC").toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join("");

// Every letter and digit under `root`, folded, with the text node and offset it came from.
function index(root) {
  const chars = [];
  const map = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    for (let i = 0; i < node.data.length; i++) {
      for (const c of fold(node.data[i])) { chars.push(c); map.push([node, i]); }
    }
  }
  return { text: chars.join(""), map };
}

// Where (in folded characters) the part of `needle` that is in `hay` starts and ends, or null.
export function locate(hay, needle) {
  if (needle.length < PIECE) {
    const at = needle.length >= 8 ? hay.indexOf(needle) : -1;
    return at < 0 ? null : [at, at + needle.length];
  }
  // where a probe is, taken only if the passage's next piece follows it too (a phrase can repeat in a page)
  const probe = (offset) => {
    const piece = needle.slice(offset, offset + PIECE), next = needle.slice(offset + PIECE, offset + 2 * PIECE);
    for (let at = hay.indexOf(piece); at >= 0; at = hay.indexOf(piece, at + 1)) {
      if (next.length < 8 || hay.startsWith(next, at + PIECE)) return at;
    }
    return -1;
  };
  let start = -1, offset = 0;
  for (; offset + PIECE <= needle.length; offset += PIECE) {
    start = probe(offset);
    if (start >= 0) break;
  }
  if (start < 0) { // a short piece at a page's end: take the first piece found on its own
    for (offset = 0; offset + PIECE <= needle.length && start < 0; offset += PIECE) start = hay.indexOf(needle.slice(offset, offset + PIECE));
    offset -= PIECE;
  }
  if (start < 0) return null;
  let end = start + PIECE;
  for (let back = needle.length - PIECE; back > offset; back -= PIECE) {
    const at = hay.indexOf(needle.slice(back, back + PIECE), start);
    if (at >= 0 && at - start < needle.length * 1.5) { end = at + PIECE; break; }
  }
  // grow each end letter by letter while the page and the passage still agree (a probe can start past the true start)
  for (let i = offset - 1; i >= 0 && start > 0 && hay[start - 1] === needle[i]; i--) start--;
  const tail = needle.slice(-PIECE), tailAt = hay.lastIndexOf(tail, end);
  if (tailAt >= start && tailAt + PIECE >= end) end = tailAt + PIECE;
  return [start, end];
}

// A Range over the passage's part that is under `root`, or null.
export function findPassage(root, text) {
  const { text: hay, map } = index(root);
  const span = locate(hay, fold(text));
  if (!span) return null;
  const range = document.createRange();
  range.setStart(...map[span[0]]);
  const [node, at] = map[span[1] - 1];
  range.setEnd(node, at + 1);
  return range;
}

// Mark the passage on one PDF page (in its own layer, under the text so it stays selectable). Returns the first box.
export function markPdfPassage(textLayer, text) {
  const div = textLayer?.closest(".page");
  if (!div) return null;
  div.querySelector(".hl-cited")?.remove();
  const range = findPassage(textLayer, text);
  if (!range) return null;
  const box = div.getBoundingClientRect();
  const lines = lineBoxes(range);
  if (!lines.length) return null;
  const layer = document.createElement("div");
  layer.className = "hl-layer hl-cited";
  layer.innerHTML = lines.map((r, i) => `<span class="hl-cite" style="--i:${Math.min(i, 8)};left:${(r.left - box.left) / box.width * 100}%;`
    + `top:${(r.top - box.top) / box.height * 100}%;width:${r.width / box.width * 100}%;height:${r.height / box.height * 100}%"></span>`).join("");
  div.insertBefore(layer, textLayer);
  return { page: Number(div.dataset.pageNumber), y: (lines[0].top - box.top) / box.height };
}

// Mark the passage in the Text view. Returns the first mark.
export function markTextPassage(article, text) {
  article.querySelectorAll("mark.cite-mark").forEach((m) => m.replaceWith(...m.childNodes));
  const range = findPassage(article, text);
  if (!range) return null;
  const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (range.intersectsNode(walker.currentNode)) nodes.push(walker.currentNode);
  const marks = [];
  for (let node of nodes) {
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (end <= start || !node.data.slice(start, end).trim()) continue;
    if (end < node.length) node.splitText(end);
    if (start > 0) node = node.splitText(start);
    const mark = document.createElement("mark");
    mark.className = "cite-mark";
    node.parentNode.insertBefore(mark, node);
    mark.appendChild(node);
    marks.push(mark);
  }
  return marks[0] || null;
}
