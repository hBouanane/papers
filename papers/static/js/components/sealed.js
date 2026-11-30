// A page the AI wrote (an interactive page in an answer, a figure brought to life), run in a sealed frame. The frame
// can't reach the app, your files or the network (no same-origin, a Content-Security-Policy with no connections);
// scripts may load only from the jsdelivr CDN. It takes the app's colours (light or dark).
//
//   stage.append(sealedPage(html, { max: 900 }))    grows with its content, up to max
//   stage.append(sealedPage(html, { live: true }))  a figure brought to life: fills the space it's given (the page
//                                                   lays itself out to fit, no scrolling), with the live kit below

const POLICY = "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; "
  + "img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const dark = () => document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.theme === "dim"
  || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);

// The live kit: the app's own controls, cards and layout, so every live figure looks like part of Papers whatever
// the AI wrote. papers/live_figures.py tells the AI these class names.
const KIT = `
html,body{height:100%}
body{padding:0;overflow:auto}
.live{box-sizing:border-box;height:100vh;display:grid;grid-template-columns:minmax(0,1.45fr) minmax(300px,1fr);grid-template-rows:minmax(0,1fr);gap:18px;padding:16px}
.live *{box-sizing:border-box}
.live-figure{position:relative;min-height:0;min-width:0;overflow:hidden;display:flex;align-items:center;justify-content:center;border-radius:14px;background:var(--raised);padding:12px}
/* the figure always fits its box, whatever size the page gave its svg */
.live-figure>svg{width:100%!important;height:100%!important;max-width:100%;max-height:100%;overflow:visible}
.live-side{min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;gap:12px;padding-right:4px}
.live-side>*{min-width:0;max-width:100%;flex-shrink:0}
.live-side svg{max-width:100%;height:auto}
.live-title{margin:0;font-size:18px;line-height:1.3;font-weight:700;color:var(--heading)}
.live-hint{margin:0;color:var(--muted);font-size:13.5px;line-height:1.45}
.controls{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 14px;border:1px solid var(--line);border-radius:999px;
  background:var(--bg);color:var(--text);font:700 13.5px/1 inherit;font-family:inherit;cursor:pointer;transition:border-color .15s,background .15s,transform .1s}
.btn:hover{border-color:var(--ink);color:var(--heading)}
.btn:active{transform:translateY(1px)}
.btn.primary{background:var(--ink-fill);border-color:var(--ink-fill);color:#fff}
.btn.primary:hover{filter:brightness(1.08);color:#fff}
.btn:disabled{opacity:.4;cursor:default}
.btn svg{width:14px;height:14px}
.steps{display:flex;gap:4px;align-items:center}
.steps i{width:7px;height:7px;border-radius:50%;background:var(--line);transition:background .2s,transform .2s}
.steps i.on{background:var(--ink);transform:scale(1.3)}
.card{min-width:0;border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--bg);overflow-x:auto}
.card h3{margin:0 0 4px;font-size:14.5px;color:var(--ink)}
.card p{margin:0;font-size:14px;line-height:1.5}
.card .formula{margin-top:8px;padding:6px 10px;border-radius:8px;background:var(--raised);font-family:ui-monospace,Consolas,monospace;font-size:13px;overflow-x:auto}
.label{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.slider{display:grid;gap:4px;font-size:13.5px}
.slider span{display:flex;justify-content:space-between}
.slider b{color:var(--ink)}
input[type=range]{width:100%;accent-color:var(--ink)}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:var(--bg);font-size:13px;font-weight:600;cursor:pointer;color:var(--text);font-family:inherit}
.chip.on{background:var(--ink-tint);border-color:var(--ink);color:var(--ink)}
.part{cursor:pointer;transition:opacity .2s,filter .2s}
.part:hover{filter:brightness(1.12)}
.dim .part:not(.on){opacity:.28}
.part.on{filter:drop-shadow(0 0 6px var(--ink))}
table{border-collapse:collapse;font-size:12.5px;width:100%;table-layout:fixed} td,th{padding:3px 4px;border:1px solid var(--line);text-align:center;overflow:hidden;text-overflow:ellipsis}
@media (max-width:760px){.live{grid-template-columns:1fr;height:auto}.live-figure>svg{max-height:60vh}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;

export function sealedPage(html, { max = 900, title = "Interactive page", font = "system-ui,sans-serif", live = false } = {}) {
  const theme = `<style>:root{color-scheme:${dark() ? "dark" : "light"};--ink:${css("--ink")};--ink-fill:${css("--ink-fill")};--ink-tint:${css("--ink-tint")};
    --text:${css("--graphite")};--heading:${css("--heading")};--muted:${css("--pencil")};--line:${css("--line")};--bg:${css("--sheet")};--raised:${css("--raised")}}
    body{margin:0;padding:12px;font:15px/1.5 ${font};color:var(--text);background:var(--bg)}${live ? KIT : ""}</style>`;
  // A live figure's drawing always shows whole: if the AI drew past its own viewBox, the box grows to the drawing.
  const fit = `<script>addEventListener("load",()=>{const svg=document.querySelector(".live-figure>svg");if(!svg)return;
    try{const b=svg.getBBox(),v=svg.viewBox.baseVal;if(!b.width||!b.height)return;
      const x0=Math.min(b.x,v&&v.width?v.x:b.x),y0=Math.min(b.y,v&&v.width?v.y:b.y),
        x1=Math.max(b.x+b.width,v&&v.width?v.x+v.width:0),y1=Math.max(b.y+b.height,v&&v.width?v.y+v.height:0);
      svg.setAttribute("viewBox",[x0-6,y0-6,x1-x0+12,y1-y0+12].join(" "))}catch(e){}})<\/script>`;
  const grow = live ? fit : `<script>{const s=()=>parent.postMessage({paperPageHeight:document.documentElement.scrollHeight},"*");
      addEventListener("load",s);new ResizeObserver(s).observe(document.body)}<\/script>`;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${theme}</head>
    <body>${html}${grow}</body></html>`;
  const frame = document.createElement("iframe");
  frame.className = live ? "visual-page live-page" : "visual-page";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = title;
  frame.srcdoc = doc;
  if (!live) {
    const resize = (e) => {
      if (e.source === frame.contentWindow && Number.isFinite(e.data?.paperPageHeight)) {
        frame.style.height = `${Math.min(Math.max(e.data.paperPageHeight, 120), max)}px`;
      }
    };
    addEventListener("message", resize);
  }
  return frame;
}
