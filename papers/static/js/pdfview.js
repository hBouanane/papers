// The original PDF, shown with PDF.js's own viewer component (the one Firefox uses).
// It draws only the pages near the screen, keeps a selectable text layer, follows links inside the
// PDF (like citations), and zooms smoothly: pages are stretched at once and redrawn sharp shortly
// after, around the point you zoom at.
import { glide } from "./glide.js";
const PDFJS = "/vendor/pdfjs"; // pdf.js 4.4.168, shipped with Papers so PDFs open without internet
const MAX_WIDTH = 920; // px: wider pages are hard to read line by line
const CSS_PER_PDF_UNIT = 96 / 72; // PDF.js scale 1 shows a page at 96 dpi
let libs;
let core;

// Just the PDF library (enough to draw a page), without the viewer component.
function loadCore() {
  core ??= import(`${PDFJS}/pdf.min.mjs`).then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
    globalThis.pdfjsLib = pdfjs; // the viewer module reads the library from here
    return pdfjs;
  });
  return core;
}

// The PDFs you have open as tabs stay loaded (downloaded and parsed) for this visit, so going back to one shows it at
// once instead of fetching and reading the file again. The last KEEP opened are kept; older ones are let go.
const KEEP = 6;
const docs = new Map(); // url -> Promise of the PDF document, the most recently used last
function cachedDoc(pdfjs, url) {
  let doc = docs.get(url);
  if (doc) docs.delete(url); // move to the end: used just now
  else {
    doc = pdfjs.getDocument(url).promise;
    doc.catch(() => docs.delete(url)); // a failed load isn't kept
  }
  docs.set(url, doc);
  while (docs.size > KEEP) {
    const [oldest, gone] = docs.entries().next().value;
    docs.delete(oldest);
    gone.then((d) => d.destroy()).catch(() => {});
  }
  return doc;
}
// A paper's PDF changed (a new file was uploaded): the next open reads it again.
export function forgetPdf(url) {
  const doc = docs.get(url);
  docs.delete(url);
  doc?.then((d) => d.destroy()).catch(() => {});
}

async function load() {
  if (!libs) {
    const pdfjs = await loadCore();
    libs = { pdfjs, viewer: await import(`${PDFJS}/pdf_viewer.mjs`) };
  }
  return libs;
}

// Draws the first page of a PDF into `canvas`, `width` CSS pixels wide (sharp on high-density screens).
// Used for the paper covers in the Library and on a paper's page.
export async function renderThumbnail(url, canvas, width) {
  const pdfjs = await loadCore();
  // Range requests only: fetch the parts page 1 needs, not the whole file.
  const doc = await pdfjs.getDocument({ url, disableAutoFetch: true, disableStream: true }).promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (width * Math.min(devicePixelRatio || 1, 2)) / base.width });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  } finally {
    doc.destroy();
  }
  return canvas;
}

// `container` must be absolutely positioned and scrollable; the viewer scrolls inside it.
// `after` is HTML placed below the last page (e.g. an end-of-paper box).
// `dark` recolours the page background and its text and lines, but leaves images alone
// (PDF.js's high-contrast mode, which Firefox uses), unlike inverting the whole page.
// In dim and dark mode the page takes the colour of the app's cards; in light mode it's a plain dark grey
// (the cards are white there, and light text on a white page would look faded).
const darkPage = () => ({
  background: getComputedStyle(document.documentElement).getPropertyValue("--dark-page").trim() || "#1b1e23",
  foreground: "#dfe3e8",
});

export async function openPdf(url, container, { zoom = 1, before = "", after = "", dark = false } = {}) {
  const { pdfjs, viewer: V } = await load();
  container.innerHTML = `${before}<div class="pdfViewer"></div>${after}`;
  const eventBus = new V.EventBus();
  const linkService = new V.PDFLinkService({ eventBus });
  const view = new V.PDFViewer({
    container, viewer: container.querySelector(".pdfViewer"), eventBus, linkService, textLayerMode: 1,
    pageColors: dark ? darkPage() : null,
  });
  linkService.setViewer(view);
  const doc = await cachedDoc(pdfjs, url);

  // The text you can select (and that the word marks and highlights are drawn on) lies invisibly over the drawn page.
  // PDF.js sets it in a stand-in font, sans-serif for most papers, and only stretches each run of text to the right
  // total width, so inside a line the words drift off the printed ones (a mark on a word sits a little beside it).
  // Here each run gets a font close to the real one (serif, sans or mono, bold, italic, from the PDF font's own name),
  // is stretched again to the run's true width, and moved to the baseline that font sits on. Again after every redraw
  // (zooming makes PDF.js lay the text out afresh).
  const measure = document.createElement("canvas").getContext("2d");
  const ascents = new Map();
  const ascent = (font) => {
    if (!ascents.has(font)) { measure.font = font; ascents.set(font, measure.measureText("").fontBoundingBoxAscent / 100 || 0.8); }
    return ascents.get(font);
  };
  const looks = new Map(); // font id -> { family, weight, style } or null (leave it as it is: symbols, unknown)
  const lookOf = (page, id) => {
    if (looks.has(id)) return looks.get(id);
    if (!page.commonObjs.has(id)) return null; // not loaded yet: try again at the next redraw
    const name = String(page.commonObjs.get(id)?.name || "").replace(/^[A-Z]{6}\+/, "").toLowerCase();
    const family = /mono|courier|cmtt|consol|typewriter/.test(name) ? "monospace"
      : /sans|helvet|arial|cmss|calibri|verdana|segoe|frutiger|myriad|gill|futura|tahoma/.test(name) ? "sans-serif"
      : /cmsy|cmmi|cmex|msbm|msam|symbol|zapf|dingbat|wingding|math/.test(name) ? "" : name ? "serif" : "";
    const look = family ? {
      family,
      weight: /black|heavy|bold|medi|semi|demi|[-,]bd\b|cmbx/.test(name) ? "700" : "400",
      style: /ital|oblique|cmti|slant|[-,]it\b/.test(name) ? "italic" : "normal",
    } : null;
    looks.set(id, look);
    return look;
  };
  const fitText = async (pageNumber, layer) => {
    if (!layer) return;
    const page = await doc.getPage(pageNumber);
    const runs = (await page.getTextContent()).items.filter((item) => item.str);
    const spans = [...layer.querySelectorAll("span")].filter((s) => !s.classList.contains("markedContent"));
    if (spans.length !== runs.length || spans.some((s, i) => i < 5 && s.textContent !== runs[i].str)) return; // not the layout we know
    const toCss = view.currentScale * CSS_PER_PDF_UNIT;
    const todo = spans.map((span, i) => {
      const run = runs[i], look = lookOf(page, run.fontName), [a, b] = run.transform;
      // turned or vertical text, and blank runs (a space has next to no width of its own: stretched to the run's width it
      // became a page-tall box when selected), are left as PDF.js lays them out
      if (!look || b || a <= 0 || !run.width || !run.str.trim()) return null;
      const was = span.dataset.font || span.style.fontFamily;
      span.dataset.font = was;
      span.style.fontFamily = look.family;
      span.style.fontWeight = look.weight;
      span.style.fontStyle = look.style;
      return { span, run, look, was };
    }).filter(Boolean);
    const factor = parseFloat(getComputedStyle(layer).getPropertyValue("--scale-factor")) || 1;
    // All the measuring first, then all the changes: measuring between changes made the browser lay the page out
    // again for every line (hundreds of times a page), and scrolling stalled while each page came in.
    const fits = todo.map(({ span, run, look, was }) => {
      // (a run PDF.js drew without a sideways squeeze has "scale(…)" alone: read without the space before it, it was
      // taken as 1, and the glyph came out a thousand times too tall, its selection a bar down the page)
      const scale = Number(span.dataset.scale || (/(?:^|\s)scale\(([\d.e-]+)\)/.exec(span.style.transform) || [])[1]) || 1;
      // Big type (a title) can ask for more than the browser draws (it caps font sizes, at 8000px in Chrome): the
      // text then comes out smaller than the printed line and sits too high. Scale it up by what was cut off.
      const asked = factor * (parseFloat((/\*\s*([\d.]+)px/.exec(span.style.fontSize) || [])[1]) || 0);
      const got = parseFloat(getComputedStyle(span).fontSize) || asked;
      const capped = asked && got >= 1000 && asked > got * 1.02; // only when the browser cut the size down
      const s2 = scale * (capped ? Math.min(4, asked / got) : 1);
      return { span, run, look, was, scale, s2, natural: span.offsetWidth * s2 };
    });
    for (const { span, run, look, was, scale, s2, natural } of fits) {
      span.dataset.scale = scale;
      if (!natural) continue;
      const shift = ascent(`100px ${was}`) - ascent(`${look.style} ${look.weight} 100px ${look.family}`);
      span.style.transform = `scaleX(${(run.width * toCss / natural).toFixed(5)}) scale(${s2.toPrecision(6)}) translateY(${shift.toFixed(4)}em)`;
    }
  };
  const textListeners = [];
  eventBus.on("textlayerrendered", ({ pageNumber, source }) => {
    const layer = source.div.querySelector(".textLayer");
    fitText(pageNumber, layer).catch(() => {}).finally(() => textListeners.forEach((listener) => listener(pageNumber, layer)));
  });
  // Zooming lays the text out again without a new "textlayerrendered": fit it again once the page is redrawn.
  eventBus.on("pagerendered", ({ pageNumber, source }) => {
    const layer = source.div.querySelector(".textLayer");
    if (layer?.childElementCount) fitText(pageNumber, layer).catch(() => {});
  });
  const ready = new Promise((resolve) => eventBus.on("pagesinit", resolve, { once: true }));
  view.setDocument(doc);
  linkService.setDocument(doc, null);
  await ready;
  // "Fit" means the panel's width, but never wider than is comfortable to read (MAX_WIDTH).
  const pageWidth = (await doc.getPage(1)).getViewport({ scale: 1 }).width * CSS_PER_PDF_UNIT;
  // (it also measures the room pdf.js leaves beside a page at "page-width", its scrollbar padding: with it, refit()
  // works a new width's fit out without setting "page-width", which throws the drawn pages away and shows them blank)
  let side = null;
  const fitScale = () => {
    if (container.clientWidth < 40) return 1; // no width yet (hidden): refit() fits it once it has one
    view.currentScaleValue = "page-width";
    side = container.clientWidth - view.currentScale * pageWidth;
    return Math.min(view.currentScale, MAX_WIDTH / pageWidth);
  };
  let fit = fitScale(); // zoom is shown relative to this
  let refitting = false;
  const zoomListeners = [];
  view.currentScale = fit;
  if (zoom !== 1) view.currentScale = fit * zoom;

  const outlineItems = await outline(doc);
  return {
    pageCount: doc.numPages,
    outline: outlineItems,
    goTo: (dest) => linkService.goToDestination(dest),
    // The PDF's table of contents with the page each part starts on ([{ title, depth, page }]), for the rail.
    async sections() {
      const out = [];
      for (const o of outlineItems) {
        try {
          const dest = typeof o.dest === "string" ? await doc.getDestination(o.dest) : o.dest;
          const ref = Array.isArray(dest) ? dest[0] : null;
          const page = ref == null ? null : typeof ref === "number" ? ref + 1 : (await doc.getPageIndex(ref)) + 1;
          if (page) out.push({ title: o.title, depth: o.depth, page });
        } catch { /* a broken entry: left out */ }
      }
      return out;
    },
    goToPage: (pageNumber) => view.scrollPageIntoView({ pageNumber }),
    get zoom() { return view.currentScale / fit; },
    // factor > 1 zooms in; origin is the [x, y] screen point that stays put (the cursor).
    // `smooth` (wheel and pinch) stretches the page at once and redraws it sharp a moment later,
    // so a stream of wheel ticks doesn't redraw on every tick; one-off steps redraw sharp right away.
    zoomBy(factor, origin, { smooth = false } = {}) {
      view.updateScale({ scaleFactor: factor, origin, drawingDelay: smooth ? 250 : -1 });
    },
    fitWidth() { fit = fitScale(); view.currentScale = fit; },
    // The container changed width: "fit" is measured again and the zoom you chose is kept relative to it.
    // The pages already drawn are stretched to the new width at once and redrawn sharp a moment later, as with a
    // smooth zoom, so dragging the split or resizing the window never shows a blank paper.
    refit() {
      if (container.clientWidth < 40) return; // laid out with no width yet (a hidden reader): fit it when it has one
      const zoom = view.currentScale / fit;
      refitting = true; // the in-between scales aren't zooms of yours: don't report them
      const next = Math.min((container.clientWidth - side) / pageWidth, MAX_WIDTH / pageWidth);
      if (side === null) { // never laid out yet (opened hidden): fit it the plain way once
        fit = fitScale();
        view.currentScale = fit * zoom;
      } else if (Math.abs(next * zoom - view.currentScale) > 0.001) {
        view.updateScale({ scaleFactor: (next * zoom) / view.currentScale, drawingDelay: 220 });
        fit = next;
      }
      refitting = false;
      zoomListeners.forEach((listener) => listener(zoom));
    },
    onZoom(listener) {
      zoomListeners.push(listener);
      eventBus.on("scalechanging", () => { if (!refitting) listener(view.currentScale / fit); });
    },
    // Called each time a page is drawn (first time, after zooming, ...) with its number and element.
    onPageRendered(listener) { eventBus.on("pagerendered", ({ pageNumber, source }) => listener(pageNumber, source.div)); },
    // Called when a page's selectable text is ready (it can come after the page is drawn), with its text layer.
    // (After fitText: marks and highlights are measured on the text where it will stay.)
    onTextLayerRendered(listener) { textListeners.push(listener); },
    get page() { return view.currentPageNumber; },
    // Scroll so that a point on a page (y as a fraction of its height) is near the top of the screen
    // ({ smooth: true }: a calm glide there, glide.js).
    // ({ offset }: how far below the top of the view the point lands, in px)
    showPoint(pageNumber, y = 0, { smooth = false, offset = 120 } = {}) {
      const div = container.querySelector(`.page[data-page-number="${pageNumber}"]`);
      if (!div) return Promise.resolve();
      const top = container.scrollTop + div.getBoundingClientRect().top - container.getBoundingClientRect().top + y * div.clientHeight - offset;
      if (smooth) return glide(container, top);
      container.scrollTop = top;
      return Promise.resolve();
    },
    // Where some text starts on a page, as a share of the page's height from its top (null if it isn't there), read
    // from the page's text without drawing it: so the paper can glide straight there, in one movement.
    async locate(pageNumber, text) {
      try {
        const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
        const want = norm(text).slice(0, 28);
        if (want.length < 4) return null;
        const page = await doc.getPage(pageNumber);
        const { items } = await page.getTextContent();
        let all = "";
        const starts = items.map((it) => { const at = all.length; all += norm(it.str || ""); return at; });
        const pos = all.indexOf(want);
        if (pos < 0) return null;
        let i = starts.length - 1;
        while (i > 0 && starts[i] > pos) i--;
        const it = items[i], vp = page.getViewport({ scale: 1 });
        const top = vp.convertToViewportPoint(it.transform[4], it.transform[5] + (it.height || 10))[1];
        return Math.max(0, Math.min(1, top / vp.height));
      } catch { return null; }
    },
    // The page some text is on, and where on it ({ page, y }), looking first near the page it's thought to be on;
    // null when it isn't in the paper. Read from the pages' text, without drawing them.
    async find(text, near = 1) {
      const order = Array.from({ length: doc.numPages }, (_, i) => i + 1).sort((a, b) => Math.abs(a - near) - Math.abs(b - near));
      for (const page of order) {
        const y = await this.locate(page, text);
        if (y !== null) return { page, y };
      }
      return null;
    },
    // The page a destination of the PDF (from its outline) is on, or null.
    async pageOf(dest) {
      try {
        const d = typeof dest === "string" ? await doc.getDestination(dest) : dest;
        const ref = Array.isArray(d) ? d[0] : null;
        return ref == null ? null : typeof ref === "number" ? ref + 1 : (await doc.getPageIndex(ref)) + 1;
      } catch { return null; }
    },
    // PDF.js can throw while cancelling a page that is half drawn; closing must still go ahead.
    // The document itself stays loaded for the next time this paper opens (cachedDoc).
    close() {
      try { view.setDocument(null); linkService.setDocument(null); } catch { /* already going away */ }
    },
  };
}

// The PDF's own table of contents (two levels), as destinations the viewer can jump to.
async function outline(doc) {
  const found = [];
  const walk = (items, depth) => (items || []).forEach((item) => {
    if (item.dest) found.push({ title: item.title, depth, dest: item.dest });
    if (depth < 1) walk(item.items, depth + 1);
  });
  walk(await doc.getOutline(), 0);
  return found;
}
