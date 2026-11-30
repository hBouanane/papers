// A page the AI wrote (an interactive page in an answer, a figure brought to life), run in a sealed frame. The frame
// can't reach the app, your files or the network (no same-origin, a Content-Security-Policy with no connections);
// scripts may load only from the jsdelivr CDN. It takes the app's colours (light or dark) and grows to its content.
//
//   stage.append(sealedPage(html, { max: 900 }));

const POLICY = "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; "
  + "img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const dark = () => document.documentElement.dataset.theme === "dark" || document.documentElement.dataset.theme === "dim"
  || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);

export function sealedPage(html, { max = 900, title = "Interactive page", font = "system-ui,sans-serif" } = {}) {
  const theme = `<style>:root{color-scheme:${dark() ? "dark" : "light"};--ink:${css("--ink")};--text:${css("--graphite")};--muted:${css("--pencil")};
    --line:${css("--line")};--bg:${css("--sheet")}}body{margin:0;padding:12px;font:15px/1.5 ${font};color:var(--text);background:var(--bg)}</style>`;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${theme}</head>
    <body>${html}<script>{const s=()=>parent.postMessage({paperPageHeight:document.documentElement.scrollHeight},"*");
      addEventListener("load",s);new ResizeObserver(s).observe(document.body)}<\/script></body></html>`;
  const frame = document.createElement("iframe");
  frame.className = "visual-page";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = title;
  frame.srcdoc = doc;
  const resize = (e) => {
    if (!frame.isConnected && e.source !== frame.contentWindow) return;
    if (e.source === frame.contentWindow && Number.isFinite(e.data?.paperPageHeight)) {
      frame.style.height = `${Math.min(Math.max(e.data.paperPageHeight, 120), max)}px`;
    }
  };
  addEventListener("message", resize);
  return frame;
}
