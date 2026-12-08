// Where a citation in an answer takes you: always into the paper itself (out of the guide first, if it's open).
// [p. 5] to the page; [§3.4] to the section (the PDF's own table of contents, else its heading in the paper's text);
// [Fig. 1] and [Table 2] to the page they're on (from the figures cut out of the PDF, else their caption in the text).
import { api, toast } from "../../core.js";

export function citeHandler(r, views) {
  let figures = null; // the paper's figures and tables, with their pages (asked once)
  const inPaper = async () => {
    if (r.guideOn) await views.toPaper();
    if (!r.pdf && r.paper.has_pdf && r.view !== "text") await views.reopen("pdf");
  };
  // A place in the paper's text (as a share of it), shown in whichever view is open.
  const toShare = (at) => r.scrollToPosition(Math.max(0, at / Math.max(1, (r.paper.text || "").length) - 0.01));

  return async (kind, ref) => {
    const n = (ref.match(/\d+(?:\.\d+)*/) || [])[0];
    if (!n) return;
    await inPaper();
    if (kind === "page") {
      if (!r.pdf && r.paper.has_pdf) await views.reopen("pdf");
      return r.pdf ? r.pdf.goToPage(Number(n)) : toast("Page numbers point into the PDF, and this paper has none.");
    }
    if (kind === "figure" || kind === "table") {
      figures ??= await api(`/papers/${r.id}/figures`).catch(() => []);
      const f = figures.find((x) => x.kind === kind && x.number === Number(n));
      if (f?.page && r.paper.has_pdf) {
        if (!r.pdf) await views.reopen("pdf");
        return r.pdf.goToPage(f.page);
      }
      // not cut out of the PDF: its caption in the paper's text ("Figure 2." / "Fig. 2:" / "Table 2")
      const label = kind === "table" ? "Table" : "(?:Figure|Fig\\.)";
      const at = (r.paper.text || "").search(new RegExp(`(?:^|\\n|\\s)${label}\\s*${n}\\s*[.:|]`, "i"));
      if (at >= 0) return toShare(at);
      return toast(`Couldn't find ${kind === "table" ? "Table" : "Figure"} ${n} in this paper.`);
    }
    if (kind === "section") {
      const num = n.replace(/\./g, "\\.");
      // "3.1", "3.1.", "3.1 Residual…" as a heading's start; "3.3.1. Data" inside running text (headings the PDF's
      // text merged into a paragraph)
      const starts = (title) => new RegExp(`^\\s*(?:§\\s*)?${num}(?:\\.|\\s|$)`).test(title);
      const inText = new RegExp(`(?:^|\\n|\\s)${num}\\.?\\s+[A-Z]`);
      if (r.view === "text") {
        const h = [...r.scroller.querySelectorAll("#article h2, #article h3, #article h4")].find((x) => starts(x.textContent))
          || [...r.scroller.querySelectorAll("#article p")].find((x) => inText.test(x.textContent));
        if (h) return r.scrollToElement(h);
      } else if (r.pdf) {
        const o = r.pdf.outline.find((x) => starts(x.title));
        if (o) return r.pdf.goTo(o.dest);
      }
      const at = (r.paper.text || "").search(inText);
      if (at >= 0) return toShare(at);
      return toast(`Couldn't find section ${n} in this paper.`);
    }
    toast("That points to an equation; look near the passage the answer is about.");
  };
}
