// Figures & tables: cut out of the PDF on the server; the key points link to them.
import { api, esc, go, loading } from "../core.js";
import { icon, iconButton } from "../icons.js";
import { sealedPage } from "../components/sealed.js";

// ---------- Figures ----------
// The paper's figures with their captions, cut out of the PDF (the first time takes a few seconds).
export async function renderFigures(box, p) {
  if (!p.has_pdf) {
    box.innerHTML = `<p class="hint">Figures come from the paper's PDF. Upload it to see them here.</p>`;
    return;
  }
  box.innerHTML = loading("Finding the figures and tables in the paper");
  let figs;
  try { figs = await api(`/papers/${p.id}/figures`); } catch (e) { if (box.isConnected) box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  if (!box.isConnected) return; // you went to another tab meanwhile
  if (!figs.length) {
    box.innerHTML = `<p class="hint">No figures or tables were found in this PDF. (They're found by their captions, like "Figure 1:" or "Table 2:".)</p>`;
    return;
  }
  const section = (kind, title) => {
    const items = figs.filter((f) => f.kind === kind);
    return items.length ? `<h2 class="figures-head">${title}</h2><div class="figures">${items.map((f) => `<figure class="figure" data-key="${f.kind}-${f.number}">
      <button class="figure-img ${f.kind}" title="See it larger"><img src="${f.url}" alt="${esc(f.caption)}" loading="lazy"></button>
      <figcaption>${esc(f.caption)} <span class="faint">Page ${f.page}</span></figcaption></figure>`).join("")}</div>` : "";
  };
  box.innerHTML = section("figure", "Figures") + section("table", "Tables")
    + `<p class="hint figures-note">Found by their captions in the PDF; one that couldn't be cut out cleanly is left out.</p>`;
  box.onclick = (e) => {
    const key = e.target.closest(".figure-img") && e.target.closest("figure[data-key]")?.dataset.key; // the card, not the button (also .figure)
    const fig = key && figs.find((f) => `${f.kind}-${f.number}` === key);
    if (fig) showFigure(p, fig);
  };
}

// One figure, large, with its caption, a way to open the paper at its page, and a way to bring it to life.
export function showFigure(p, f) {
  const view = document.createElement("div");
  view.className = "lightbox";
  const key = `${f.kind}-${f.number}`;
  view.innerHTML = `<div class="lightbox-inner" role="dialog" aria-label="${esc(f.caption)}">
      ${iconButton("close", "Close (Esc)", { cls: "lightbox-close", attrs: "data-close", size: 18 })}
      <div class="live-bar" hidden><div class="live-switch" role="tablist" aria-label="View">
        <button type="button" role="tab" data-view="picture" aria-selected="true">Picture</button>
        <button type="button" role="tab" data-view="live" aria-selected="false">${icon("sparkle", 14)} Live</button>
      </div><span class="beta" title="New, and still improving. A live figure is the AI's redrawing: check it against the picture.">Beta</span>
      <button type="button" class="link-button live-again" data-again>Make a new one</button></div>
      <div class="lightbox-stage"><img src="${f.url}" alt=""></div>
      <div class="live-note" aria-live="polite" hidden></div>
      <p class="lightbox-caption">${esc(f.caption)}</p>
      <div class="lightbox-actions">
        <button class="button secondary" data-open>Open at page ${f.page}</button>
        <button class="button live-go" data-live hidden title="Beta: new, and still improving">${icon("sparkle", 16)} <span>Bring it to life</span> <span class="beta">Beta</span></button>
      </div></div>`;
  const $ = (sel) => view.querySelector(sel);
  const stage = $(".lightbox-stage"), note = $(".live-note"), go_ = $("[data-live]");
  let live = null, timer = 0, frame = null;

  const showView = (which) => {
    view.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === which)));
    stage.classList.toggle("is-live", which === "live");
    $(".lightbox-inner").classList.toggle("is-live", which === "live");
    if (which === "live" && live?.html) {
      frame ??= sealedPage(live.html, { live: true, title: `${f.kind === "table" ? "Table" : "Figure"} ${f.number}, live`,
        font: getComputedStyle(document.documentElement).getPropertyValue("--ui") });
      stage.replaceChildren(frame);
    } else stage.innerHTML = `<img src="${f.url}" alt="">`;
  };
  const say = (html) => { note.hidden = !html; note.innerHTML = html || ""; };
  const draw = (s) => {
    live = s;
    clearTimeout(timer);
    go_.hidden = s.state !== "none";
    $(".live-bar").hidden = s.state !== "ready";
    const v = s.verdict || {};
    if (s.state === "checking") say(`<span class="spinner" aria-hidden="true"></span><div><strong>Looking at the figure</strong>
      <p>Would a live version help you understand it? The AI is checking.</p></div>`);
    else if (s.state === "building") say(`<span class="spinner" aria-hidden="true"></span><div><strong>Bringing it to life</strong>
      <p>${v.plan ? esc(v.plan) + " " : ""}This takes a minute or two. You can close this: it keeps going, and it's here when you come back.</p></div>`);
    else if (s.state === "not_worth") say(`<span class="live-mark">${icon("info", 18)}</span><div><strong>A live version wouldn't add much here</strong>
      <p>${esc(v.why || "")}</p>
      <div class="live-buttons"><button class="button secondary small" data-anyway>Make it anyway</button>
        <button class="button quiet small" data-dismiss>Keep the picture</button></div></div>`);
    else if (s.state === "failed") say(`<span class="live-mark is-bad">${icon("alert", 18)}</span><div><strong>It couldn't be brought to life</strong>
      <p>${esc(s.error || "")}</p><div class="live-buttons"><button class="button secondary small" data-again>Try again</button></div></div>`);
    else if (s.state === "ready") say("");
    else say("");
    if (s.state === "ready" && !note.dataset.shown) { note.dataset.shown = "1"; showView("live"); }
    if (s.state === "checking" || s.state === "building") timer = setTimeout(poll, 2500);
  };
  const poll = async () => {
    if (!view.isConnected) return;
    try { draw(await api(`/papers/${p.id}/figures/${key}/live`)); }
    catch (e) { if (e.status !== 404) timer = setTimeout(poll, 5000); } // 404: live figures are off (beta)
  };
  const start = async (body = {}) => {
    try { frame = null; draw(await api(`/papers/${p.id}/figures/${key}/live`, { method: "POST", json: body })); }
    catch (e) { say(`<span class="live-mark is-bad">${icon("alert", 18)}</span><div><p>${esc(e.message)}</p></div>`); }
  };
  // From the live figure: open the paper at a page it quotes, or ask about a part (in the reader's Ask panel).
  const heard = (e) => {
    const m = frame && e.source === frame.contentWindow && e.data?.paperLive;
    if (!m) return;
    try {
      if (m.page) sessionStorage.setItem(`papers.page.${p.id}`, m.page);
      if (m.ask) sessionStorage.setItem(`papers.ask.${p.id}`, JSON.stringify({ text: m.ask, label: `Figure ${f.number}: ${m.label || "a part"}` }));
    } catch { /* the reader opens anyway */ }
    close();
    go(`/papers/${p.id}/read`);
  };
  addEventListener("message", heard);
  const close = () => { clearTimeout(timer); view.remove(); removeEventListener("message", heard); removeEventListener("keydown", onKey); removeEventListener("route", close); removeEventListener("popstate", close); };
  const onKey = (e) => e.key === "Escape" && close();
  view.onclick = (e) => {
    if (e.target === view || e.target.closest("[data-close]")) close();
    if (e.target.closest("[data-view]")) showView(e.target.closest("[data-view]").dataset.view);
    if (e.target.closest("[data-live]")) start();
    if (e.target.closest("[data-anyway]")) start({ anyway: true });
    if (e.target.closest("[data-again]")) { showView("picture"); start({ again: true, anyway: true }); }
    if (e.target.closest("[data-dismiss]")) say("");
    if (e.target.closest("[data-open]")) {
      try { sessionStorage.setItem(`papers.page.${p.id}`, f.page); } catch { /* opens at the last place */ }
      close();
      go(`/papers/${p.id}/read`);
    }
  };
  addEventListener("keydown", onKey);
  addEventListener("route", close); // leaving the page closes it
  addEventListener("popstate", close);
  document.body.append(view);
  if (f.kind === "figure") poll(); // tables stay pictures
}

// "Figure 3" or "Table 2" in a text becomes a link that opens it.
export function linkFigures(html) {
  return html.replace(/\b(Fig(?:ure|\.)?|Table)\s*(\d+)/gi, (all, word, n) =>
    `<button type="button" class="link fig-link" data-kind="${/^t/i.test(word) ? "table" : "figure"}" data-n="${n}">${all}</button>`);
}
