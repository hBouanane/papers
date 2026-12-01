import { findPapers, sendLink, paperPage, listGoals, chosenGoal } from "./papers.js";

const $ = (id) => document.getElementById(id);
const STATES = ["ready", "working", "done", "failed", "offline"];
const show = (state) => STATES.forEach((s) => ($(s).hidden = s !== state));

// What kind of page this is, from its address, so you know what will be added.
function kindOf(url) {
  if (/arxiv\.org\/(abs|pdf)\//i.test(url)) return "arXiv";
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
if (tab?.favIconUrl?.startsWith("http")) { $("favicon").src = tab.favIconUrl; $("favicon").hidden = false; }

let base = null;
let goals = [];
let goal = null; // the chosen goal's id, or null for the library only

// The goals as chips, the one chosen last time selected. Not shown when there are no goals.
function drawGoals() {
  $("goals-block").hidden = !goals.length;
  const chip = (id, text) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.role = "radio";
    b.textContent = text;
    b.title = text;
    b.setAttribute("aria-checked", String(id === goal));
    b.onclick = () => { goal = id; chrome.storage.local.set({ goal }); drawGoals(); };
    return b;
  };
  $("goals").replaceChildren(chip(null, "Library only"), ...goals.map((g) => chip(g.id, g.goal)));
}

async function connect() {
  base = await findPapers();
  if (!base) return show("offline");
  $("library").href = base;
  $("library").hidden = false;
  goals = await listGoals(base);
  goal = await chosenGoal(goals);
  drawGoals();
  if (/^https?:/.test(url)) return show("ready");
  $("failed-text").textContent = "This isn't a web page. Open a paper (arXiv, a journal's page or a PDF) and try again.";
  show("failed");
}

async function add() {
  show("working");
  $("working-text").textContent = "Finding the paper and its PDF";
  const slow = setTimeout(() => ($("working-text").textContent = "Downloading the PDF, nearly there"), 4000);
  try {
    const paper = await sendLink(base, url, { canFetch: true, goal });
    const where = goals.find((g) => g.id === goal && (paper.topic_ids || [paper.topic_id]).includes(g.id));
    $("done-goal").textContent = where ? ` for “${where.goal}”` : " to your library";
    $("open").href = paperPage(base, paper);
    $("title").textContent = paper.title;
    show("done");
    $("open").focus();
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
  $("copy-text").textContent = "Copied";
  setTimeout(() => ($("copy-text").textContent = "Copy"), 1500);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !$("ready").hidden && !e.target.closest(".chip")) { e.preventDefault(); add(); }
});

connect();
