// Where a citation in an answer takes you: always into the paper itself (out of the guide first, if it's open), and what
// it points to is marked there, as a cited passage is (views.markPassage).
// [p. 5] to the page; [§3.4] to the section (the PDF's own table of contents, else its heading in the paper's text), its
// heading marked; [Fig. 1] and [Table 2] to the page they're on (from the figures cut out of the PDF, else their caption
// in the text), their caption marked.
import { api, toast } from "../../core.js";
import { liftChip } from "./fly.js";

export function citeHandler(r, views) {
  let figures = null; // the paper's figures and tables, with their pages (asked once)
  const inPaper = async () => {
    if (r.guideOn) await views.toPaper();
    if (!r.pdf && r.paper.has_pdf && r.view !== "text") await views.reopen("pdf");
  };
  const text = () => r.paper.text || "";
  // A place in the paper's text (as a share of it), shown in whichever view is open (a glide, not a jump).
  const toShare = (at) => r.scrollToPosition(Math.max(0, at / Math.max(1, text().length) - 0.01), { smooth: true });
  // The line of the paper's text that starts at `at` (a heading, the start of a caption), to find and mark on the page.
  const lineAt = (at, max = 90) => {
    const rest = text().slice(at).replace(/^\s+/, "");
    const line = rest.split("\n")[0];
    return line.slice(0, max).trim();
  };
  // Marked where it is: the paper glides to it (to its page first when that isn't drawn yet), then it lights up.
  let chip = null; // what was clicked, lifted until it can land on what it points to (fly.js)
  const mark = (passage, page = null, kind = "passage") => passage ? views.markPassage(passage, page, { kind, chip }) : chip?.drop();
  // Where only its place in the text is known: in the PDF, its page is found from the pages' text first (near where it
  // should be), so the paper glides there in one movement; in the Text view, glide there and mark it.
  const markAfter = async (passage, at, kind = "passage") => {
    if (r.pdf && passage) {
      const pdf = r.pdf;
      const hit = await pdf.find(passage, Math.max(1, Math.round((at / Math.max(1, text().length)) * pdf.pageCount)));
      if (hit && r.pdf === pdf) return mark(passage, hit.page, kind);
    }
    return Promise.resolve(toShare(at)).then(() => setTimeout(() => mark(passage, null, kind), 120));
  };

  return async (kind, ref, _ctx, from = null) => {
    const n = (ref.match(/\d+(?:\.\d+)*/) || [])[0];
    if (!n) return;
    chip = from?.land ? from : from ? liftChip(from, ref) : null;
    await inPaper();
    if (kind === "page") {
      if (!r.pdf && r.paper.has_pdf) await views.reopen("pdf");
      chip?.drop();
      return r.pdf ? r.pdf.showPoint(Number(n), 0, { smooth: true }) : toast("Page numbers point into the PDF, and this paper has none.");
    }
    if (kind === "figure" || kind === "table") {
      figures ??= await api(`/papers/${r.id}/figures`).catch(() => []);
      const f = figures.find((x) => x.kind === kind && x.number === Number(n));
      const label = kind === "table" ? "Table" : "(?:Figure|Fig\\.)";
      const at = text().search(new RegExp(`(?:^|\\n|\\s)${label}\\s*${n}\\s*[.:|]`, "i"));
      const caption = f?.caption ? f.caption.replace(/\s+/g, " ").slice(0, 80) : at >= 0 ? lineAt(at) : "";
      if (f?.page && r.paper.has_pdf) {
        if (!r.pdf) await views.reopen("pdf");
        if (caption) return mark(caption, f.page);
        chip?.drop();
        return r.pdf.showPoint(f.page, 0, { smooth: true });
      }
      if (at >= 0) return markAfter(caption, at);
      chip?.drop();
      return toast(`Couldn't find ${kind === "table" ? "Table" : "Figure"} ${n} in this paper.`);
    }
    if (kind === "section") {
      const num = n.replace(/\./g, "\\.");
      // "3.1", "3.1.", "3.1 Residual…" as a heading's start; "3.3.1. Data" inside running text (headings the PDF's
      // text merged into a paragraph)
      const starts = (title) => new RegExp(`^\\s*(?:§\\s*)?${num}(?:\\.|\\s|$)`).test(title);
      const inText = new RegExp(`(?:^|\\n|\\s)${num}\\.?\\s+[A-Z]`);
      const at = text().search(inText);
      const heading = at >= 0 ? lineAt(at, 70) : "";
      if (r.view === "text") {
        const h = [...r.scroller.querySelectorAll("#article h2, #article h3, #article h4")].find((x) => starts(x.textContent))
          || [...r.scroller.querySelectorAll("#article p")].find((x) => inText.test(x.textContent));
        if (h) return views.showHeading(h, { chip });
      } else if (r.pdf) {
        const o = r.pdf.outline.find((x) => starts(x.title));
        const page = o ? await r.pdf.pageOf(o.dest) : null;
        if (page) return mark(o.title, page, "section");
        if (o) { r.pdf.goTo(o.dest); return setTimeout(() => mark(o.title, null, "section"), 350); }
      }
      if (at >= 0) return markAfter(heading, at, "section");
      chip?.drop();
      return toast(`Couldn't find section ${n} in this paper.`);
    }
    chip?.drop();
    toast("That points to an equation; look near the passage the answer is about.");
  };
}
