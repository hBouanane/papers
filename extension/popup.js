import { findPapers, sendLink, paperPage, listGoals, chosenGoal } from "./papers.js";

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
let goals = [];

// The goals to add the paper for, the one chosen last time selected. Hidden when there are no goals.
async function drawGoals() {
  goals = await listGoals(base);
  $("goal-row").hidden = !goals.length;
  if (!goals.length) return;
  const short = (t) => (t.length > 60 ? `${t.slice(0, 58)}…` : t);
  $("goal").replaceChildren(new Option("No goal, just the library", ""),
    ...goals.map((g) => new Option(short(g.goal), g.id)));
  $("goal").value = String((await chosenGoal(goals)) ?? "");
}
$("goal").addEventListener("change", () => chrome.storage.local.set({ goal: Number($("goal").value) || null }));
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
  await drawGoals();
  show(/^https?:/.test(url) ? "ready" : "failed");
  if (!/^https?:/.test(url)) $("failed-text").textContent = "This isn't a web page. Open a paper (arXiv, a journal's page or a PDF) and try again.";
}

async function add() {
  show("working");
  $("working-text").textContent = "Finding the paper and its PDF";
  const slow = setTimeout(() => ($("working-text").textContent = "Downloading the PDF, nearly there"), 4000);
  try {
    const goal = Number($("goal").value) || null;
    const paper = await sendLink(base, url, { canFetch: true, goal });
    const where = goals.find((g) => g.id === paper.topic_id);
    $("done-goal").hidden = !where;
    if (where) $("done-goal").textContent = `For: ${where.goal}`;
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
