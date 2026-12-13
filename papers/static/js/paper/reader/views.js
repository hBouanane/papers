// The ways to read: the original PDF, the paper's reflowed text, or the in-depth guide (reader/guide.js, shown
// over the paper, which stays open below it). Opening one, the "Go to…" list, coming back to where you stopped,
// and jumping to a note.
import { esc, loading, pct, toast } from "../../core.js";
import { drawPdf, drawPdfPage, drawPdfQuotes, drawText } from "../../highlights.js";
import { markPdfPassage, markTextPassage, takePassage } from "../../passage.js";
import { openPdf } from "../../pdfview.js";
import { createRail } from "../../rail.js";
import { liftChip } from "./fly.js";
import { pdfPagesDark } from "../../readprefs.js";
import { renderPaperText } from "../../textview.js";
import { paintView } from "./progress.js";
import { savedZoom, saveZoom } from "./zoom.js";

export function createViews(r, { notes, vocab, fitBar }) {
  const { id, paper: p, $, scroller } = r;
  const endBox = `<div class="article-end">${p.status === "read"
    ? `<p>You've finished this paper.</p>${p.quiz?.length ? `<a class="button secondary" href="/papers/${id}/quiz">Test yourself</a>` : ""}`
    : `<p>That's the end of the paper.</p><button class="button" data-finish>Mark as finished</button>`}</div>`;
  let targets = []; // "Go to…" destinations for the current view: { label, go, page? }
  let guide = null; // reader/guide.js

  const fillJump = (list) => {
    const sections = list.filter((t) => !t.page);
    const pages = list.filter((t) => t.page);
    $("#jump").innerHTML = `<option value="">Go to…</option>
      ${sections.length ? `<optgroup label="Sections">${sections.map((t) => `<option value="${list.indexOf(t)}">${esc(t.label)}</option>`).join("")}</optgroup>` : ""}
      ${pages.length ? `<optgroup label="Pages">${pages.map((t) => `<option value="${list.indexOf(t)}">${esc(t.label)}</option>`).join("")}</optgroup>` : ""}`;
    $("#jump").hidden = !list.length;
  };
  const jumpList = () => (r.guideOn ? guide.sections() : targets);
  const markActive = () => r.$$("[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === (r.guideOn ? "guide" : r.view)));

  // Your notes and highlights, drawn on the paper.
  const drawMarks = () => (r.view === "text" ? drawText(scroller.querySelector("#article"), notes.items) : drawPdf(scroller, notes.items));
  notes.on(drawMarks);

  // The rail beside the paper, in place of its scrollbar (rail.js, as in the chat): a mark for each section (the
  // Text view's headings; in the PDF, its own table of contents, each at the page it starts on), the part on screen,
  // and the sections' names when you point at it.
  let rail = null, railParts = [];
  const drawRail = async () => {
    rail?.destroy();
    rail = null;
    railParts = [];
    const el = $("#paper-rail");
    if (!el) return;
    if (r.view === "text") {
      railParts = [...scroller.querySelectorAll("#article h2, #article h3")].map((h) => ({ el: h, label: h.textContent.trim(), kind: "section" }));
    } else if (r.pdf?.sections) {
      const pdf = r.pdf;
      const list = await pdf.sections().catch(() => []);
      if (pdf !== r.pdf) return; // another view opened meanwhile
      railParts = list.filter((s) => s.depth === 0 || list.length < 40).map((s) => ({ page: s.page, label: s.title, kind: "section" }));
      // No table of contents in this PDF: the paper's numbered headings ("3.1 Residual Learning"), placed by where they
      // fall in its text (near enough to find the section).
      if (!railParts.length && p.text) {
        const seen = new Set();
        for (const m of p.text.matchAll(/(?:^|\n)\s*((?:\d+\.){0,2}\d+)\.?\s+([A-Z][A-Za-z][^\n.]{2,70})(?=\n)/g)) {
          const num = m[1];
          if (seen.has(num) || Number(num.split(".")[0]) > 15 || num.split(".").length > 2) continue;
          seen.add(num);
          railParts.push({ at: m.index / p.text.length, label: `${num} ${m[2].trim()}`, kind: "section" });
        }
      }
    }
    el.hidden = !railParts.length;
    scroller.classList.toggle("has-rail", railParts.length > 0);
    if (!railParts.length) { el.innerHTML = ""; return; }
    rail = createRail(el, scroller, {
      items: () => railParts.map((p) => ({ ...p, el: p.el || scroller.querySelector(`.page[data-page-number="${p.page}"]`) })),
      // a name picked on the rail: to that section exactly, marked (railParts keeps the page, not the page's box)
      onPick: (i, from) => goToSection(railParts[i], from),
    });
    rail.refresh();
    setTimeout(() => rail?.refresh(), 1500); // again once the pages have their sizes
  };

  const show = async (next) => {
    // the shared panel of a split (split.js) shows no paper: its side does (a PDF opened here was parsed and drawn
    // for nothing, with no width to fit)
    if (document.body.classList.contains("split-panel-frame")) { r.view = next; return; }
    r.settling = true;
    r.view = next;
    r.pdf?.close();
    r.pdf = null;
    markActive();
    scroller.className = `reader-scroll view-${r.view}`;
    if (r.view === "text") {
      const { html, headings } = renderPaperText(p);
      scroller.innerHTML = `<article class="page-sheet" id="article">${html}${endBox}</article>`;
      vocab.refresh(); // mark the hard words
      targets = headings.map((h) => ({
        label: `${h.level === 3 ? "  " : ""}${h.label}`, go: () => r.scrollToElement(scroller.querySelector(`#${h.id}`)),
      }));
    } else {
      scroller.innerHTML = loading("Opening the PDF");
      try {
        const pdf = r.pdf = await openPdf(`/api/papers/${id}/file`, scroller,
          { zoom: savedZoom(), after: endBox, dark: pdfPagesDark() });
        pdf.onZoom((zoom) => {
          $("#zoom .zoom-value").textContent = pct(zoom);
          saveZoom(zoom);
          paintView(r);
        });
        targets = [
          ...pdf.outline.map((o) => ({ label: `${o.depth ? "  " : ""}${o.title}`, go: () => pdf.goTo(o.dest) })),
          ...Array.from({ length: pdf.pageCount }, (_, i) => ({ label: `Page ${i + 1} of ${pdf.pageCount}`, go: () => pdf.goToPage(i + 1), page: true })),
        ];
      } catch (e) {
        scroller.innerHTML = `<p class="error pad">Couldn't open the PDF: ${esc(e.message)}</p>`;
        targets = [];
      }
    }
    if (!r.guideOn) fillJump(targets);
    drawRail();
    $("#zoom").hidden = !r.pdf;
    $("#page-nav").hidden = !r.pdf;
    if (r.pdf) { $("#page-of").textContent = `of ${r.pdf.pageCount}`; showPageAt(); }
    $("#page-tone").hidden = r.view !== "pdf";
    $(".prefs-menu").hidden = r.view !== "text"; // text size, spacing and font only apply to the Text view
    if (r.pdf) $("#zoom .zoom-value").textContent = pct(r.pdf.zoom);
    if (r.pdf) r.pdf.onPageRendered((n, div) => drawPdfPage(div, n, notes.items));
    if (r.pdf) r.pdf.onTextLayerRendered((n, layer) => { vocab.markPage(layer); drawPdfQuotes(layer, notes.items); markCitedPage(n, layer); });
    drawMarks();
    if (r.view === "text" && r.cited) markTextPassage(scroller.querySelector("#article"), r.cited.text);
    setTimeout(() => (r.settling = false), 800); // callers put you back where you were in the meantime
    fitBar();
  };

  // Reopen the current view (or another) and stay at the same place in the paper.
  const reopen = async (next) => {
    const position = r.positionNow();
    await show(next);
    r.scrollToPosition(position);
  };

  // A passage an answer cited (passage.js): marked on its page and the next one (a passage can run on), and
  // shown the first time it's found.
  // A section's heading lands right at the top; a passage a little lower, with what leads into it above.
  const offsetOf = (c) => (c.kind === "section" ? 28 : 120);
  // Got there: the glide ends, the chip (what you clicked) flies onto the mark, and the mark shows.
  const arrive = async (c, glideThere) => {
    await glideThere();
    if (r.cited !== c) return;
    // the mark may still be on its way (its page's text being drawn): wait for it a little
    let target = null;
    for (let t = 0; t < 30 && !(target = scroller.querySelector(".hl-cited .hl-cite, mark.cite-mark")); t++) await new Promise((ok) => setTimeout(ok, 60));
    if (r.cited !== c) return;
    if (c.chip) await c.chip.land(target?.getBoundingClientRect());
    c.revealed = true;
    scroller.querySelectorAll(".is-waiting").forEach((x) => x.classList.remove("is-waiting"));
  };
  const styleMarks = (c, marks) => marks.forEach((m) => {
    m.classList.toggle("is-section", c.kind === "section");
    if (c.chip && !c.revealed) m.classList.add("is-waiting");
  });
  const markCitedPage = (n, layer) => {
    const c = r.cited;
    if (!c || (c.page && n !== c.page && n !== c.page + 1)) return;
    const at = markPdfPassage(layer, c.text);
    if (!at) return;
    styleMarks(c, [layer.closest(".page").querySelector(".hl-cited")].filter(Boolean));
    if (!c.found) {
      c.found = true;
      if (!c.placed) setTimeout(() => arrive(c, () => r.pdf?.showPoint(at.page, at.y, { smooth: !!c.smooth, offset: offsetOf(c) })), 60);
    }
  };
  const showCited = (cited) => {
    if (r.cited && r.cited !== cited) r.cited.chip?.drop();
    r.cited = cited;
    scroller.querySelectorAll(".hl-cited").forEach((l) => l.remove()); // one passage marked at a time
    if (r.view === "text") {
      const mark = markTextPassage(scroller.querySelector("#article"), cited.text);
      if (mark) {
        cited.found = true;
        styleMarks(cited, [...scroller.querySelectorAll("mark.cite-mark")]);
        arrive(cited, () => r.scrollToElement(mark, { smooth: !!cited.smooth, offset: offsetOf(cited) }));
      }
    } else {
      scroller.querySelectorAll(".page[data-page-number] .textLayer").forEach((layer) => {
        if (layer.childElementCount) markCitedPage(Number(layer.closest(".page").dataset.pageNumber), layer);
      });
      // not drawn yet: glide to its page; it's marked (and the last bit of the way taken) when its text is ready
      // Not drawn yet: where it is on its page is read from the page's text, and the paper glides straight there in
      // one movement (it's marked as its page is drawn on the way). Only when that can't be read: to its page first.
      if (!cited.found && cited.page && cited.smooth && r.pdf) {
        const pdf = r.pdf;
        pdf.locate(cited.page, cited.text).then((y) => {
          if (r.cited !== cited || cited.found || r.pdf !== pdf) return;
          cited.placed = y !== null;
          if (y !== null) arrive(cited, () => pdf.showPoint(cited.page, y, { smooth: true, offset: offsetOf(cited) }));
          else pdf.showPoint(cited.page, 0, { smooth: true });
        });
      }
    }
    setTimeout(() => {
      if (r.cited === cited && !cited.found) cited.chip?.drop();
      if (r.cited === cited && !cited.found && !cited.quiet) toast(cited.page ? `Opened at page ${cited.page}; the exact passage couldn't be marked.` : "Couldn't find the exact passage in this view.");
    }, 3000);
  };

  // Back to where you stopped, unless you came to see a note or a page.
  // Returns the note to show once notes are loaded (-1: none, but don't go back to where you stopped).
  const restore = ({ quiet = false } = {}) => {
    let jumpTo = null;
    let toPage = null;
    try {
      jumpTo = Number(sessionStorage.getItem(`papers.jump.${id}`)) || null; sessionStorage.removeItem(`papers.jump.${id}`);
      toPage = Number(sessionStorage.getItem(`papers.page.${id}`)) || null; sessionStorage.removeItem(`papers.page.${id}`);
    } catch { /* none */ }
    if (toPage && r.pdf) { r.pdf.goToPage(toPage); jumpTo = jumpTo || -1; }
    const cited = takePassage(id);
    if (cited) { showCited(cited); jumpTo = jumpTo || -1; }
    setTimeout(showPageAt, 1000); // the page number, once the viewer knows where it landed
    if (r.saved > 0.01 && r.saved < 0.99 && !jumpTo) {
      r.scrollToPosition(r.saved);
      if (!quiet) toast(`Back where you stopped, ${pct(r.saved)} in`);
    }
    return jumpTo;
  };

  // Go to a note: its exact spot when it's drawn in this view, otherwise its page or its place in the paper.
  const jumpToNote = (note) => {
    const mark = scroller.querySelector(`[data-note="${note.id}"]`);
    const rect = note.anchor?.rects?.[0];
    if (r.view === "pdf" && rect) r.pdf.showPoint(rect[0], rect[2]);
    else if (mark && r.view === "text") r.scrollToElement(mark);
    else if (r.view === "pdf" && note.page) r.pdf.goToPage(note.page);
    else r.scrollToPosition(note.position);
    const flash = () => scroller.querySelectorAll(`[data-note="${note.id}"]`).forEach((m) => {
      m.classList.remove("flash"); void m.offsetWidth; m.classList.add("flash");
    });
    setTimeout(flash, 120);
  };

  // The page you're on, in the bar (PDF only): it follows the scrolling, and typing a page goes there.
  let pageFrame = 0;
  const showPageAt = () => {
    const at = $("#page-at");
    if (!r.pdf || document.activeElement === at) return;
    const mid = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.4; // the page across 40% down the screen
    const page = [...scroller.querySelectorAll(".page[data-page-number]")].find((el) => el.getBoundingClientRect().bottom > mid);
    at.value = page ? page.dataset.pageNumber : r.pdf.page;
  };
  scroller.addEventListener("scroll", () => { clearTimeout(pageFrame); pageFrame = setTimeout(showPageAt, 120); }, { passive: true });

  // The view switch, "Go to…", and dark pages (which reopen the PDF where you are).
  const bind = () => {
    $("#page-nav").addEventListener("click", (e) => {
      const step = Number(e.target.closest("[data-page-step]")?.dataset.pageStep);
      if (step && r.pdf) { r.pdf.goToPage(Math.min(r.pdf.pageCount, Math.max(1, (Number($("#page-at").value) || r.pdf.page) + step))); setTimeout(showPageAt, 200); }
    });
    $("#page-at").addEventListener("change", (e) => {
      const n = Math.round(Number(e.target.value));
      if (r.pdf && n >= 1 && n <= r.pdf.pageCount) r.pdf.goToPage(n);
      e.target.blur();
      showPageAt();
    });
    $("#page-at").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.dispatchEvent(new Event("change")); });
    $("#jump").onchange = (e) => {
      jumpList()[e.target.value]?.go();
      e.target.value = "";
    };
    $("#views")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (!b) return;
      if (b.dataset.view === "guide") return openGuide();
      if (r.guideOn) toPaper(b.dataset.view);
      else if (b.dataset.view !== r.view) reopen(b.dataset.view);
    });
    const onDarkPages = () => { if (r.view === "pdf") reopen("pdf"); };
    document.addEventListener("dark-pages-changed", onDarkPages);
    // The paper's pane gets narrower or wider (the panel or the notes page opens, the window is resized): the pages
    // follow its width, keeping your zoom relative to it (100% always means "as wide as the pane").
    let lastWidth = scroller.clientWidth, refitTimer = 0;
    const refit = new ResizeObserver(() => {
      if (Math.abs(scroller.clientWidth - lastWidth) < 8) return;
      lastWidth = scroller.clientWidth;
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => r.pdf?.refit(), 200);
    });
    refit.observe(scroller);
    return () => { document.removeEventListener("dark-pages-changed", onDarkPages); refit.disconnect(); clearTimeout(refitTimer); rail?.destroy(); };
  };

  // The guide over the paper, and back to the paper (in the view asked for, or the one it was in).
  const openGuide = async (mid = null, how = {}) => {
    const opening = guide.open(mid, how); // it says it's on at once; loading the guide comes after
    markActive();
    $("#zoom").hidden = true;
    $("#page-nav").hidden = true;
    await opening;
    markActive();
    fillJump(guide.sections());
    $("#zoom").hidden = true;
    fitBar();
  };
  const toPaper = async (view = r.view) => {
    if (!r.guideOn) return;
    guide.close();
    history.replaceState(history.state, "", `/papers/${id}/read`);
    if (view !== r.view) await reopen(view);
    markActive();
    fillJump(targets);
    $("#zoom").hidden = !r.pdf;
    $("#page-nav").hidden = !r.pdf;
    fitBar();
  };
  const useGuide = (g) => { guide = g; };

  // Mark a passage where the paper is shown (a section's heading, a figure's caption) and bring it into view.
  // a citation in an answer (reader/cite.js): glide there and mark it
  // ({ kind: "section" }: a heading, marked as one and placed at the top; { chip }: what was clicked, fly.js)
  const markPassage = (text, page = null, { kind = "passage", chip = null } = {}) => text && showCited({ text, page, quiet: true, smooth: true, kind, chip });
  // A heading in the Text view: glide to it, the chip lands on it, it lights up as a section.
  const showHeading = async (h, { chip = null } = {}) => {
    scroller.querySelectorAll(".is-flash").forEach((x) => x.classList.remove("is-flash", "is-section"));
    await r.scrollToElement(h, { smooth: true, offset: 28 });
    const words = document.createRange();
    words.selectNodeContents(h);
    if (chip) await chip.land(words.getBoundingClientRect());
    void h.offsetWidth; // start its mark again
    h.classList.add("is-flash", "is-section");
  };
  // A section picked on the rail: there exactly, the same way a citation in the chat goes (and marked the same way).
  const goToSection = (part, from) => {
    const chip = liftChip(from, part.label);
    if (part.el && r.view === "text") return showHeading(part.el, { chip });
    if (part.page) return markPassage(part.label, part.page, { kind: "section", chip });
    if (part.at != null) {
      const pdf = r.pdf;
      return (pdf ? pdf.find(part.label, Math.max(1, Math.round(part.at * pdf.pageCount))) : Promise.resolve(null)).then((hit) => {
        if (hit && r.pdf === pdf) return markPassage(part.label, hit.page, { kind: "section", chip });
        return Promise.resolve(r.scrollToPosition(Math.max(0, part.at - 0.01), { smooth: true }))
          .then(() => setTimeout(() => markPassage(part.label, null, { kind: "section", chip }), 120));
      });
    }
    chip.drop();
  };
  return { show, reopen, restore, jumpToNote, bind, openGuide, toPaper, useGuide, markPassage, showHeading, refreshJump: () => r.guideOn && fillJump(guide.sections()) };
}
