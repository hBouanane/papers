// What every figure brought to life runs on (papers/live_figures.py). The AI draws the figure and writes what to say
// (parts, steps, the paper's own words, a question to predict, a small demo); this kit does the rest the same way
// every time: the layout (figure left, controls and cards right, nothing to scroll for), clicking a part (it stays
// chosen until you choose another or press Esc), the walkthrough (Back, Play, Next, dots, arrow keys; the controls
// stay in view), data moving along the arrows, predict-then-see, and asking about a part in Papers.
//
// The page the AI writes:
//   <svg viewBox="..."> parts as <g class="part" data-part="id">, arrows as <path class="wire" data-wire="id"> </svg>
//   <script type="application/json" id="live"> {title, hint, parts: {id: {title, text, io, formula, quote}},
//     steps: [{title, text, parts: [ids], flow: [wire ids], data, quote: {text, page}, predict: {question, choices,
//     answer, why}}], demo: {title, hint}} </script>
//   <script> function liveDemo(box, api) { ... } </script>   (optional: api.light(ids), api.onStep(fn), api.ink)

export const LIVE_CSS = `
html,body{height:100%;margin:0}
body{padding:0!important;overflow:hidden}
.live{box-sizing:border-box;height:100vh;display:grid;grid-template-columns:minmax(0,1.4fr) minmax(300px,1fr);grid-template-rows:minmax(0,1fr);gap:16px;padding:14px}
.live *{box-sizing:border-box}
.live-figure{position:relative;min-height:0;min-width:0;overflow:hidden;display:flex;align-items:center;justify-content:center;border-radius:12px;background:var(--raised);padding:10px}
.live-figure>svg{width:100%!important;height:100%!important;max-width:100%;max-height:100%;overflow:visible}
.live-side{min-height:0;min-width:0;display:flex;flex-direction:column;gap:10px}
.live-head{flex-shrink:0}
.live-title{margin:0;font-size:17px;line-height:1.3;font-weight:700;color:var(--heading)}
.live-hint{margin:2px 0 0;color:var(--muted);font-size:13px;line-height:1.45}
.live-controls{flex-shrink:0;display:flex;align-items:center;gap:6px;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.live-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;gap:10px;padding-right:2px}
.live-scroll>*{flex-shrink:0;min-width:0}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid transparent;border-radius:8px;
  background:transparent;color:var(--text);font:700 13px/1 inherit;font-family:inherit;cursor:pointer;transition:background .15s,color .15s}
.btn:hover{background:var(--raised);color:var(--heading)}
.btn.primary{background:var(--ink-fill);color:#fff;min-width:78px}
.btn.primary:hover{background:var(--ink-fill);filter:brightness(1.08);color:#fff}
.btn:disabled{opacity:.35;cursor:default;background:transparent}
.btn svg{width:14px;height:14px;fill:currentColor}
.dots{display:flex;gap:5px;align-items:center;margin-left:auto;padding-right:6px}
.dots button{width:8px;height:8px;padding:0;border:0;border-radius:50%;background:var(--line);cursor:pointer;transition:background .2s,width .2s}
.dots button.on{background:var(--ink);width:18px;border-radius:4px}
.count{font-size:12px;color:var(--muted);font-weight:700;white-space:nowrap}
.card{min-width:0;border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--bg);animation:in .25s ease-out}
.card.is-part{border-color:var(--ink)}
.card h3{margin:0 0 4px;font-size:15px;color:var(--heading)}
.card .kicker{display:block;margin-bottom:2px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--ink)}
.card p{margin:0;font-size:14px;line-height:1.55}
.card .io{margin-top:8px;font-size:13px;color:var(--muted)}
.card .io b{color:var(--text)}
.formula,.data{margin-top:8px;padding:6px 10px;border-radius:8px;background:var(--raised);font-family:ui-monospace,Consolas,monospace;font-size:12.5px;overflow-x:auto;white-space:pre-wrap}
.quote{margin:10px 0 0;font-size:13px;line-height:1.5;color:var(--muted)}
.quote summary{cursor:pointer;color:var(--ink);font-weight:700;font-size:12.5px;list-style:none}
.quote summary::-webkit-details-marker{display:none}
.quote summary::before{content:"“ ";}
.quote p{margin:6px 0 0;padding-left:10px;border-left:3px solid var(--ink-tint);font-style:italic}
.term{border:0;padding:0;background:none;font:inherit;color:inherit;cursor:help;text-decoration:underline dotted var(--ink);text-underline-offset:3px}
.def{display:block;margin:6px 0;padding:6px 10px;border-radius:8px;background:var(--ink-tint);font-size:13px;line-height:1.45;color:var(--heading);animation:in .2s ease-out}
.def b{color:var(--ink)}
.symbols{border:1px solid var(--line);border-radius:12px;background:var(--bg);font-size:13px}
.symbols summary{cursor:pointer;padding:8px 14px;font-weight:700;color:var(--heading)}
.symbols dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0;padding:0 14px 10px}
.symbols dt{font-family:"STIX Two Text",Georgia,serif;font-style:italic;color:var(--ink);font-weight:700}
.symbols dd{margin:0;color:var(--text)}
.remember ol{margin:6px 0 0;padding-left:20px;display:grid;gap:6px;font-size:14px;line-height:1.5}
.link{border:0;background:none;padding:0;color:var(--ink);font:700 12.5px inherit;font-family:inherit;cursor:pointer}
.link:hover{text-decoration:underline}
.card-foot{display:flex;gap:14px;margin-top:10px}
.predict{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--ink-tint)}
.predict p{font-weight:700;color:var(--heading);font-size:13.5px}
.choices{display:grid;gap:6px;margin-top:8px}
.choice{text-align:left;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:600 13px/1.4 inherit;font-family:inherit;cursor:pointer}
.choice:hover{border-color:var(--ink)}
.choice.right{border-color:var(--ink);background:var(--bg);box-shadow:inset 3px 0 0 var(--ink)}
.choice.wrong{opacity:.55;text-decoration:line-through}
.why{margin-top:8px!important;font-size:13px!important}
.label{display:block;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
.slider{display:grid;gap:4px;font-size:13px;margin:6px 0}
.slider span{display:flex;justify-content:space-between}
.slider b{color:var(--ink)}
input[type=range]{width:100%;accent-color:var(--ink)}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:var(--bg);font:600 12.5px inherit;font-family:inherit;cursor:pointer;color:var(--text)}
.chip.on{background:var(--ink-tint);border-color:var(--ink);color:var(--ink)}
table{border-collapse:collapse;font-size:12px;width:100%;table-layout:fixed} td,th{padding:3px 4px;border:1px solid var(--line);text-align:center;overflow:hidden;text-overflow:ellipsis}
/* parts: chosen ones in the accent colour, the rest quieter; no glow */
.part{cursor:pointer;transition:opacity .3s}
.part *{transition:stroke .2s,fill .2s,stroke-width .2s}
.live-figure.dim .part:not(.on){opacity:.32}
.live-figure.dim .wire:not(.on){opacity:.25}
.part.on rect,.part.on circle,.part.on ellipse,.part.on polygon,.part.on path:not(.wire){stroke:var(--ink)!important;stroke-width:2.5px!important}
.part.pinned rect,.part.pinned circle,.part.pinned ellipse,.part.pinned polygon{stroke-dasharray:none;stroke-width:3px!important}
.part:hover rect,.part:hover circle,.part:hover ellipse,.part:hover polygon{stroke:var(--ink)!important}
.wire{transition:opacity .3s,stroke .3s}
.wire.on{stroke:var(--ink)!important;stroke-width:2px}
.token{fill:var(--ink);stroke:var(--bg);stroke-width:1.5px;pointer-events:none}
@keyframes in{from{opacity:0;transform:translateY(3px)}}
@media (max-width:760px){body{overflow:auto}.live{grid-template-columns:1fr;height:auto}.live-figure{height:55vh}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

// Runs inside the sealed frame (its source is put into the page): builds the layout around what the AI wrote.
function liveRuntime() {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const svg = $("svg");
  let data = {};
  try { data = JSON.parse($("#live")?.textContent || "{}"); } catch { /* the figure still works */ }
  const parts = data.parts || {}, steps = data.steps || [];
  const tell = (msg) => parent.postMessage({ paperLive: msg }, "*");
  // Technical terms become tap-to-define, the first time each appears in a card.
  const terms = Object.entries(data.terms || {}).filter(([t]) => t && t.length > 2).sort((a, b) => b[0].length - a[0].length);
  const gloss = (text) => {
    let out = esc(text);
    const used = new Set();
    for (const [t] of terms) {
      const re = new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
      if (!used.has(t) && re.test(out)) {
        used.add(t);
        out = out.replace(re, `<button class="term" data-term="${esc(t)}">$1</button>`);
      }
    }
    return out;
  };

  // ----- layout -----
  const root = document.createElement("div");
  root.className = "live";
  root.innerHTML = `<div class="live-figure"></div><div class="live-side">
    <div class="live-head"><h1 class="live-title">${esc(data.title || "Live figure")}</h1>${data.hint ? `<p class="live-hint">${esc(data.hint)}</p>` : ""}</div>
    ${steps.length ? `<div class="live-controls" role="toolbar" aria-label="Walkthrough">
      <button class="btn" data-go="-1" aria-label="Back"><svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5z"/></svg></button>
      <button class="btn primary" data-play><span>Play</span></button>
      <button class="btn" data-go="1" aria-label="Next"><svg viewBox="0 0 16 16"><path d="m6 3 5 5-5 5z"/></svg></button>
      <span class="count"></span><span class="dots">${steps.map((_, i) => `<button data-dot="${i}" aria-label="Step ${i + 1}"></button>`).join("")}</span></div>` : ""}
    <div class="live-scroll">${Object.keys(data.symbols || {}).length ? `<details class="symbols"><summary>What the symbols mean</summary>
      <dl>${Object.entries(data.symbols).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>` : ""}
      <div class="now"></div><div class="demo-card" hidden></div></div></div>`;
  const figure = $(".live-figure", root);
  if (svg) figure.append(svg);
  document.body.prepend(root);
  [...document.body.children].forEach((el) => { if (el !== root && el.tagName !== "SCRIPT" && el.tagName !== "STYLE") root.querySelector(".demo-card").before(el); });
  const now = $(".now", root);

  // The drawing always shows whole: the box grows to anything drawn past it.
  try {
    const b = svg.getBBox(), v = svg.viewBox.baseVal;
    if (b.width && b.height) {
      const x0 = Math.min(b.x, v?.width ? v.x : b.x), y0 = Math.min(b.y, v?.width ? v.y : b.y);
      const x1 = Math.max(b.x + b.width, v?.width ? v.x + v.width : 0), y1 = Math.max(b.y + b.height, v?.width ? v.y + v.height : 0);
      svg.setAttribute("viewBox", [x0 - 6, y0 - 6, x1 - x0 + 12, y1 - y0 + 12].join(" "));
    }
  } catch { /* no svg */ }

  const partEls = (id) => [...document.querySelectorAll(`.part[data-part="${CSS.escape(id)}"]`)];
  const wireEls = (id) => [...document.querySelectorAll(`.wire[data-wire="${CSS.escape(id)}"]`)];
  const light = (ids = [], wires = []) => {
    document.querySelectorAll(".part.on,.wire.on").forEach((el) => el.classList.remove("on"));
    ids.forEach((id) => partEls(id).forEach((el) => el.classList.add("on")));
    wires.forEach((id) => wireEls(id).forEach((el) => el.classList.add("on")));
    figure.classList.toggle("dim", ids.length + wires.length > 0);
  };

  // ----- data moving along the arrows: a few dots travel each wire of the step, in order -----
  let flowing = 0;
  const flow = (wires) => {
    const run = ++flowing;
    document.querySelectorAll(".token").forEach((t) => t.remove());
    const paths = wires.flatMap(wireEls).filter((p) => p.getTotalLength);
    if (!paths.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ns = "http://www.w3.org/2000/svg";
    const tokens = paths.map((p) => [0, 1, 2].map((k) => {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("r", 4.5);
      c.setAttribute("class", "token");
      p.parentNode.append(c);
      return { c, p, len: p.getTotalLength(), k };
    })).flat();
    const each = 1400, start = performance.now();
    const tick = (t) => {
      if (run !== flowing) return;
      tokens.forEach(({ c, p, len, k }) => {
        const i = paths.indexOf(p);
        const at = ((t - start - i * (each * 0.6) - k * 220) % (each * paths.length * 0.6 + 900)) / each;
        const show = at >= 0 && at <= 1;
        c.style.opacity = show ? String(Math.min(1, at * 6, (1 - at) * 6)) : "0";
        if (show) { const pt = p.getPointAtLength(at * len); c.setAttribute("cx", pt.x); c.setAttribute("cy", pt.y); }
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  // ----- cards -----
  const quote = (q) => q?.text ? `<details class="quote"><summary>From the paper${q.page ? ` (p. ${Number(q.page)})` : ""}</summary>
    <p>“${esc(q.text)}”${q.page ? ` <button class="link" data-page="${Number(q.page)}">open page ${Number(q.page)}</button>` : ""}</p></details>` : "";
  const takeaways = Array.isArray(data.takeaways) ? data.takeaways.filter(Boolean) : [];
  const last = steps.length - 1 + (takeaways.length ? 1 : 0); // the end card, after the last step
  let at = -1, pinned = null, playing = 0;
  const stepCard = () => {
    if (at < 0) {
      return `<div class="card"><span class="kicker">Start here</span><p>${esc(data.intro || "Press Play to follow it from the start, or click any part of the figure to see what it is.")}</p></div>`;
    }
    if (at >= steps.length) {
      return `<div class="card remember"><span class="kicker">What to remember</span><ol>${takeaways.map((t) => `<li>${gloss(t)}</li>`).join("")}</ol>
        <div class="card-foot"><button class="link" data-restart>Go through it again</button><button class="link" data-lost="end">I'm still lost</button></div></div>`;
    }
    const s = steps[at];
    const pr = s.predict;
    return `<div class="card"><span class="kicker">Step ${at + 1} of ${steps.length}</span><h3>${esc(s.title)}</h3><p>${gloss(s.text)}</p>
      ${s.data ? `<div class="data">${esc(s.data)}</div>` : ""}${quote(s.quote)}
      ${pr?.question && Array.isArray(pr.choices) ? `<div class="predict"><p>Before you go on: ${esc(pr.question)}</p>
        <div class="choices">${pr.choices.map((c, i) => `<button class="choice" data-choice="${i}">${esc(c)}</button>`).join("")}</div>
        <p class="why" hidden>${esc(pr.why || "")}</p></div>` : ""}
      <div class="card-foot"><button class="link" data-lost="${at}">I'm still lost here</button></div></div>`;
  };
  const partCard = (id) => {
    const p = parts[id] || {};
    return `<div class="card is-part"><span class="kicker">Part of the figure</span><h3>${esc(p.title || id)}</h3><p>${gloss(p.text || "")}</p>
      ${p.io ? `<p class="io"><b>In and out:</b> ${esc(p.io)}</p>` : ""}${p.formula ? `<div class="formula">${esc(p.formula)}</div>` : ""}${quote(p.quote)}
      <div class="card-foot"><button class="link" data-ask="${esc(id)}">Ask about this</button><button class="link" data-unpin>${at >= 0 ? "Back to the step" : "Close"}</button></div></div>`;
  };
  const draw = (preview) => {
    const showing = preview ?? pinned;
    now.innerHTML = showing ? partCard(showing) : stepCard();
    if (showing) light([showing], []);
    else if (at >= 0 && at < steps.length) light(steps[at].parts || [], steps[at].flow || []);
    else light();
    root.querySelector(".count") && (root.querySelector(".count").textContent = at >= steps.length ? "Done" : at >= 0 ? `${at + 1} / ${steps.length}` : "");
    root.querySelectorAll("[data-dot]").forEach((d) => d.classList.toggle("on", Number(d.dataset.dot) === at));
    const back = root.querySelector('[data-go="-1"]'), next = root.querySelector('[data-go="1"]');
    if (back) back.disabled = at < 0;
    if (next) next.disabled = at >= last;
    document.querySelectorAll(".part.pinned").forEach((el) => el.classList.remove("pinned"));
    if (pinned) partEls(pinned).forEach((el) => el.classList.add("pinned"));
  };
  const go = (to) => {
    at = Math.max(-1, Math.min(last, to));
    pinned = null;
    draw();
    flow(at >= 0 && at < steps.length ? steps[at].flow || [] : []);
    listeners.forEach((fn) => { try { fn(at, steps[at]); } catch { /* the demo's own */ } });
  };
  const stop = () => { clearInterval(playing); playing = 0; const b = root.querySelector("[data-play] span"); if (b) b.textContent = "Play"; };
  const play = () => {
    if (playing) return stop();
    if (at >= last) go(-1);
    root.querySelector("[data-play] span").textContent = "Pause";
    go(at + 1);
    playing = setInterval(() => (at >= last ? stop() : go(at + 1)), 5200);
  };

  // ----- pointing and clicking -----
  figure.addEventListener("mouseover", (e) => { const p = e.target.closest(".part"); if (p && !pinned) draw(p.dataset.part); });
  figure.addEventListener("mouseout", (e) => {
    const p = e.target.closest(".part");
    if (p && !p.contains(e.relatedTarget) && !pinned) draw();
  });
  figure.addEventListener("click", (e) => {
    const p = e.target.closest(".part");
    stop();
    if (!p) { if (pinned) { pinned = null; draw(); } return; }
    pinned = pinned === p.dataset.part ? null : p.dataset.part; // click again: let go
    draw();
  });
  root.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.go) { stop(); go(at + Number(t.dataset.go)); }
    if (t.hasAttribute("data-play")) play();
    if (t.dataset.dot) { stop(); go(Number(t.dataset.dot)); }
    if (t.hasAttribute("data-unpin")) { pinned = null; draw(); }
    if (t.hasAttribute("data-restart")) go(-1);
    if (t.dataset.term) {
      const next = t.nextElementSibling;
      if (next?.classList.contains("def")) next.remove();
      else t.insertAdjacentHTML("afterend", `<span class="def"><b>${esc(t.dataset.term)}</b>: ${esc(data.terms[t.dataset.term] || "")}</span>`);
      stop();
    }
    if (t.dataset.lost != null) {
      stop();
      const s = steps[t.dataset.lost];
      tell(s ? { ask: `I'm still lost at step ${Number(t.dataset.lost) + 1}, "${s.title}": ${s.text}`, label: `step ${Number(t.dataset.lost) + 1}: ${s.title}` }
        : { ask: `I went through ${data.title || "this figure"} and I'm still lost.`, label: "the whole figure" });
    }
    if (t.dataset.page) tell({ page: Number(t.dataset.page) });
    if (t.dataset.ask) { const p = parts[t.dataset.ask] || {}; tell({ ask: `${p.title || t.dataset.ask}: ${p.text || ""}`, label: p.title || "" }); }
    if (t.dataset.choice != null) {
      const pr = steps[at]?.predict;
      t.closest(".choices").querySelectorAll(".choice").forEach((c, i) => { c.disabled = true; c.classList.add(i === Number(pr.answer) ? "right" : "wrong"); });
      t.closest(".predict").querySelector(".why").hidden = false;
      stop();
    }
  });
  addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { stop(); go(at + 1); }
    if (e.key === "ArrowLeft") { stop(); go(at - 1); }
    if (e.key === "Escape" && pinned) { pinned = null; draw(); }
    if (e.key === " " && steps.length && e.target === document.body) { e.preventDefault(); play(); }
  });

  // ----- the demo -----
  const listeners = [];
  const box = $(".demo-card", root);
  if (typeof window.liveDemo === "function") {
    box.hidden = false;
    box.className = "card demo-card";
    box.innerHTML = `<span class="label">${esc(data.demo?.title || "Try it")}</span>${data.demo?.hint ? `<p class="live-hint" style="margin-bottom:8px">${esc(data.demo.hint)}</p>` : ""}<div class="demo"></div>`;
    try {
      window.liveDemo($(".demo", box), {
        light: (ids) => { if (!pinned) light(ids || [], []); },
        onStep: (fn) => listeners.push(fn),
        ink: getComputedStyle(document.documentElement).getPropertyValue("--ink").trim(),
      });
    } catch (err) {
      box.innerHTML = `<span class="label">Try it</span><p class="live-hint">This demo couldn't start.</p>`;
    }
  }
  draw();
}

export const LIVE_RUNTIME = `(${liveRuntime})()`;
