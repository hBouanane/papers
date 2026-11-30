import { findPapers, sendLink, paperPage } from "./papers.js";

const $ = (id) => document.getElementById(id);
const STATES = ["ready", "working", "done", "failed", "offline"];
const show = (state) => STATES.forEach((s) => ($(s).hidden = s !== state));
const pill = (state, text) => { $("pill").dataset.state = state; $("pill-text").textContent = text; };

// What kind of page this is, from its address: said on the card so you know what will be added.
function kindOf(url) {
  if (/arxiv\.org\/(abs|pdf)\//i.test(url)) return "arXiv paper";
  if (/\.pdf(\?|#|$)/i.test(url)) return "PDF";
  if (/10\.\d{4,9}\//.test(url)) return "Article";
  if (/semanticscholar\.org\/paper\//i.test(url)) return "Semantic Scholar";
  return "Web page";
}

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const url = tab?.url || "";
$("title").textContent = (tab?.title || "This page").replace(/^\[[\d.]+v?\d*\]\s*/, ""); // arXiv puts its ID first
$("kind").textContent = kindOf(url);
try { $("site").textContent = new URL(url).hostname.replace(/^www\./, ""); } catch { /* a browser page */ }

let base = null;
async function connect() {
  pill("checking", "Looking…");
  base = await findPapers();
  if (!base) {
    pill("off", "Not running");
    $("foot").hidden = true;
    return show("offline");
  }
  pill("on", "Connected");
  $("library").href = base;
  $("address").textContent = base.replace(/^https?:\/\//, "");
  $("foot").hidden = false;
  show(/^https?:/.test(url) ? "ready" : "failed");
  if (!/^https?:/.test(url)) $("failed-text").textContent = "This isn't a web page. Open a paper (arXiv, a journal's page or a PDF) and try again.";
}

async function add() {
  show("working");
  $("working-text").textContent = "Finding the paper and its PDF";
  const slow = setTimeout(() => ($("working-text").textContent = "Downloading the PDF, nearly there"), 4000);
  try {
    const paper = await sendLink(base, url, { canFetch: true });
    $("open").href = paperPage(base, paper);
    $("title").textContent = paper.title;
    show("done");
  } catch (e) {
    $("failed-text").textContent = e.message;
    show("failed");
  } finally {
    clearTimeout(slow);
  }
}

$("send").addEventListener("click", add);
$("retry").addEventListener("click", () => (base ? add() : connect()));
$("recheck").addEventListener("click", connect);
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText("papers").catch(() => {});
  $("copy").textContent = "Copied";
  setTimeout(() => ($("copy").textContent = "Copy"), 1500);
});

connect();
