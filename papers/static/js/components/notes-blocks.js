// The blocks a notes page is made of, and how they're kept, drawn and turned into Markdown (for the AI and for export).
//
// A page is HTML. Its top-level children are blocks:
//   p, h2, h3, ul, ol, ul[data-kind=tasks] (li[data-done]), blockquote (a quote from the paper: data-page), pre,
//   hr, aside[data-kind=callout], table, and figure[data-kind=figure|chart|diagram|math] (data-spec, data-page).
// Inline: b, i, u, s, code, mark, a (a web link, or a paper: data-paper), span[data-c] (a comment's anchor),
// span[data-term] (a word of the paper's vocabulary), span[data-cite] (where in the paper: "p. 4").
// Several tabs are kept as <section data-tab="Name"> around their blocks.
//
//   clean(html)                  only what a page may hold (nothing that runs or loads from elsewhere)
//   drawBlocks(root, ctx)        draw the charts, diagrams and formulas in root (they're kept as their spec)
//   fromMarkdown(md)             the AI's Markdown as blocks (tables, charts, diagrams and formulas included)
//   toMarkdown(root)             the blocks as Markdown
//   splitTabs(html) / joinTabs(tabs)
import { esc } from "../core.js";

const KEEP = new Set(["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "H2", "H3", "UL", "OL", "LI", "A", "CODE", "PRE",
  "BLOCKQUOTE", "MARK", "SPAN", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "FIGURE", "FIGCAPTION", "IMG", "HR", "ASIDE", "SECTION", "SUB", "SUP"]);
// The attributes each kind of element keeps (anything else goes).
const ATTRS = {
  SECTION: ["data-tab"], UL: ["data-kind"], LI: ["data-done"], BLOCKQUOTE: ["data-page"], ASIDE: ["data-kind"],
  FIGURE: ["data-kind", "data-spec", "data-page", "data-fig"], SPAN: ["data-c", "data-term", "data-cite", "title"],
  TH: ["colspan"], TD: ["colspan"], A: ["data-paper"], IMG: ["alt"],
};
const KINDS = { UL: ["tasks"], ASIDE: ["callout"], FIGURE: ["figure", "chart", "diagram", "math"] };

export function clean(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  // Never kept: what the editor adds while you work (a drawing, the AI's writing in progress, its Keep/Undo bar).
  root.querySelectorAll("[data-ai=pending], .nd-review, .nd-vis, .nd-chart-data, .nd-figure-tools, .nd-table-tools").forEach((el) => el.remove());
  // Highlighted text (the bar's highlighter makes a span with a background colour) is kept as <mark>.
  root.querySelectorAll("span[style*='background']").forEach((s) => { const m = doc.createElement("mark"); m.append(...s.childNodes); s.replaceWith(m); });
  const walk = (node) => {
    for (const el of [...node.children]) {
      if (!KEEP.has(el.tagName)) { el.replaceWith(...(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "SVG", "svg"].includes(el.tagName) ? [] : el.childNodes)); continue; }
      const keep = {};
      for (const name of ATTRS[el.tagName] || []) if (el.hasAttribute(name)) keep[name] = el.getAttribute(name);
      const href = el.tagName === "A" ? el.getAttribute("href") || "" : "";
      const src = el.tagName === "IMG" ? el.getAttribute("src") || "" : "";
      for (const a of [...el.attributes]) el.removeAttribute(a.name);
      for (const [k, v] of Object.entries(keep)) {
        if (k === "data-kind" && !(KINDS[el.tagName] || []).includes(v)) continue;
        if (k === "data-paper" && !/^\d+$/.test(v)) continue;
        el.setAttribute(k, v);
      }
      if (el.tagName === "A") {
        if (el.dataset.paper) el.setAttribute("href", `/papers/${el.dataset.paper}/read`);
        else if (/^https?:\/\//i.test(href)) { el.setAttribute("href", href); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener"); }
      }
      if (el.tagName === "IMG") {
        if (/^\/api\/papers\/\d+\/figures\/[\w.-]+$/.test(src)) el.setAttribute("src", src); else { el.remove(); continue; }
      }
      walk(el);
    }
  };
  walk(root);
  // A drawn block keeps only its caption (and a figure its image): the drawing is made again from its spec.
  root.querySelectorAll("figure[data-kind]").forEach((f) => {
    for (const c of [...f.childNodes]) if (!(c.nodeType === 1 && (c.tagName === "FIGCAPTION" || (c.tagName === "IMG" && f.dataset.kind === "figure")))) c.remove();
  });
  return root.innerHTML;
}

// ---------- Tabs ----------
export function splitTabs(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
  const sections = [...doc.body.firstElementChild.children].filter((el) => el.tagName === "SECTION" && el.hasAttribute("data-tab"));
  if (!sections.length) return [{ name: "Notes", html: html || "" }];
  return sections.map((s) => ({ name: s.getAttribute("data-tab") || "Notes", html: s.innerHTML }));
}
export function joinTabs(tabs) {
  if (tabs.length === 1 && tabs[0].name === "Notes") return tabs[0].html;
  return tabs.map((t) => `<section data-tab="${esc(t.name)}">${t.html}</section>`).join("");
}

// ---------- Drawing the blocks kept as a spec ----------
export async function drawBlocks(root, ctx = {}) {
  const figures = root.querySelectorAll("figure[data-kind]");
  if (!figures.length) return;
  const { drawOne } = await import("../chat/render.js");
  for (const f of figures) {
    f.setAttribute("contenteditable", "false");
    if (!f.querySelector("figcaption")) f.append(Object.assign(document.createElement("figcaption"), { textContent: "" }));
    f.querySelector("figcaption").setAttribute("contenteditable", "true");
    if (f.dataset.kind === "figure") continue;
    if (f.querySelector(".nd-vis")?.dataset.spec === f.dataset.spec) continue; // already drawn as it is
    f.querySelector(".nd-vis")?.remove();
    const vis = document.createElement("div");
    vis.className = "nd-vis";
    vis.dataset.spec = f.dataset.spec || "";
    f.prepend(vis);
    const spec = f.dataset.kind === "chart" ? chartSpec(f.dataset.spec) : f.dataset.spec || "";
    drawOne(vis, f.dataset.kind, spec, ctx).catch(() => {});
  }
}

// A chart is kept as its data ({type: "bar"|"line", title, x, series: [{name, values}], labels}) or as any Vega-Lite spec
// (what the AI writes); both are drawn with the chat's chart drawing (Vega-Lite).
export function chartSpec(raw) {
  let s;
  try { s = JSON.parse(raw || "{}"); } catch { return raw; }
  if (!s.series) return s; // already Vega-Lite
  const values = [];
  (s.labels || []).forEach((label, i) => s.series.forEach((ser) => {
    const v = Number(String(ser.values[i] ?? "").replace(/[^\d.eE+-]/g, ""));
    if (Number.isFinite(v)) values.push({ x: label, series: ser.name, y: v });
  }));
  const several = s.series.length > 1;
  return {
    title: s.title || "", data: { values },
    mark: s.type === "line" ? { type: "line", point: true } : "bar",
    encoding: {
      x: { field: "x", type: s.type === "line" ? "ordinal" : "nominal", title: s.x || "", sort: null, axis: { labelAngle: 0 } },
      y: { field: "y", type: "quantitative", title: several ? "" : s.series[0]?.name || "" },
      ...(several ? { color: { field: "series", type: "nominal", title: "" }, ...(s.type === "line" ? {} : { xOffset: { field: "series" } }) } : {}),
      tooltip: [{ field: "x", title: s.x || "Item" }, { field: "series", title: "Series" }, { field: "y", title: "Value" }],
    },
  };
}

// A table's cells as a chart's data: the first column names the items, every column of numbers is a series.
export function tableToChart(table, type = "bar") {
  const rows = [...table.rows].map((r) => [...r.cells].map((c) => c.textContent.trim()));
  if (rows.length < 2) return null;
  const [head, ...body] = rows;
  const num = (v) => Number.isFinite(Number(String(v).replace(/[^\d.eE+-]/g, ""))) && /\d/.test(v);
  const cols = head.map((_, j) => j).filter((j) => j > 0 && body.some((r) => num(r[j] || "")));
  if (!cols.length) return null;
  return { type, title: "", x: head[0], labels: body.map((r) => r[0]), series: cols.map((j) => ({ name: head[j], values: body.map((r) => r[j] || "") })) };
}

// ---------- The AI's Markdown, as blocks ----------
export async function fromMarkdown(md) {
  const { renderAnswer } = await import("../chat/render.js");
  const html = renderAnswer(md || "");
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild;
  // Visuals become kept blocks; citations become plain "where" chips; anything else the chat adds is unwrapped.
  root.querySelectorAll("figure.visual[data-visual]").forEach((f) => {
    const kind = f.dataset.visual;
    const block = doc.createElement("figure");
    if (["chart", "diagram", "math"].includes(kind)) { block.dataset.kind = kind; block.dataset.spec = f.dataset.spec || ""; }
    else { block.dataset.kind = "diagram"; block.dataset.spec = ""; }
    block.append(doc.createElement("figcaption"));
    f.replaceWith(block);
  });
  root.querySelectorAll("button.cite").forEach((b) => { const s = doc.createElement("span"); s.dataset.cite = b.textContent.trim(); s.textContent = b.textContent.trim(); b.replaceWith(s); });
  root.querySelectorAll(".katex, .katex-display").forEach((k) => {
    const tex = k.querySelector("annotation[encoding='application/x-tex']")?.textContent;
    if (!tex) return;
    if (k.classList.contains("katex-display")) {
      const block = doc.createElement("figure");
      block.dataset.kind = "math";
      block.dataset.spec = JSON.stringify({ tex });
      block.append(doc.createElement("figcaption"));
      (k.closest("p") || k).replaceWith(block);
    } else k.replaceWith(doc.createTextNode(`$${tex}$`));
  });
  return clean(root.innerHTML);
}

// ---------- The blocks, as Markdown ----------
export function toMarkdown(root) {
  const inline = (node) => [...node.childNodes].map((n) => {
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeType !== 1) return "";
    const t = inline(n);
    switch (n.tagName) {
      case "B": case "STRONG": return t.trim() ? `**${t}**` : t;
      case "I": case "EM": return t.trim() ? `*${t}*` : t;
      case "S": case "STRIKE": return t.trim() ? `~~${t}~~` : t;
      case "CODE": return `\`${t}\``;
      case "BR": return "\n";
      case "A": return n.dataset.paper ? `[[${t}]]` : `[${t}](${n.getAttribute("href") || ""})`;
      case "SPAN": return n.dataset.cite ? `[${t.replace(/^\[|\]$/g, "")}]` : t;
      default: return t;
    }
  }).join("");
  const list = (el, ordered, depth = 0) => [...el.children].map((li, i) => {
    const sub = [...li.children].filter((c) => c.tagName === "UL" || c.tagName === "OL");
    const own = li.cloneNode(true);
    own.querySelectorAll(":scope > ul, :scope > ol").forEach((c) => c.remove());
    const mark = el.dataset.kind === "tasks" ? `- [${li.dataset.done ? "x" : " "}] ` : ordered ? `${i + 1}. ` : "- ";
    return "  ".repeat(depth) + mark + inline(own).trim() + sub.map((s) => "\n" + list(s, s.tagName === "OL", depth + 1)).join("");
  }).join("\n");
  const table = (t) => {
    const rows = [...t.rows].map((r) => `| ${[...r.cells].map((c) => inline(c).trim().replace(/\|/g, "\\|")).join(" | ")} |`);
    if (!rows.length) return "";
    const cols = t.rows[0].cells.length;
    return [rows[0], `| ${Array(cols).fill("---").join(" | ")} |`, ...rows.slice(1)].join("\n");
  };
  const block = (el) => {
    switch (el.tagName) {
      case "H2": return `## ${inline(el).trim()}`;
      case "H3": return `### ${inline(el).trim()}`;
      case "UL": return list(el, false);
      case "OL": return list(el, true);
      case "BLOCKQUOTE": return inline(el).trim().split("\n").map((l) => `> ${l}`).join("\n") + (el.dataset.page ? ` (p. ${el.dataset.page})` : "");
      case "PRE": return "```\n" + el.textContent + "\n```";
      case "HR": return "---";
      case "ASIDE": return `> **Note:** ${inline(el).trim()}`;
      case "TABLE": return table(el);
      case "FIGURE": {
        const cap = el.querySelector("figcaption")?.textContent.trim() || "";
        const kind = el.dataset.kind;
        if (kind === "figure") return `![${cap}](${el.querySelector("img")?.getAttribute("src") || ""})`;
        const spec = kind === "chart" ? JSON.stringify(chartSpec(el.dataset.spec)) : kind === "math" ? (() => { try { return JSON.stringify(JSON.parse(el.dataset.spec)); } catch { return el.dataset.spec; } })() : el.dataset.spec || "";
        return "```" + kind + "\n" + spec + "\n```" + (cap ? `\n${cap}` : "");
      }
      case "SECTION": return [...el.children].map(block).filter(Boolean).join("\n\n");
      default: return inline(el).trim();
    }
  };
  return [...root.children].map(block).filter((s) => s.trim()).join("\n\n");
}

// ---------- New pages: a few ways to start ----------
export const TEMPLATES = {
  review: { name: "Paper review", html: `<h2>Problem</h2><p><br></p><h2>Method</h2><p><br></p><h2>Results</h2><p><br></p><h2>Limits</h2><p><br></p>
    <h2>My questions</h2><ul data-kind="tasks"><li><br></li></ul>` },
  reading: { name: "Reading notes", html: `<h2>Key ideas</h2><ul><li><br></li></ul><h2>Quotes</h2><p><br></p><h2>To look up</h2><ul data-kind="tasks"><li><br></li></ul>` },
};
