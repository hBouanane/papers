// Talking to the Papers running on this computer (started with `papers`). Nothing leaves the computer except what
// Papers itself does with a link (looking the paper up, downloading its PDF).

const PORTS = Array.from({ length: 20 }, (_, i) => 8000 + i); // Papers moves to the next free port when 8000 is busy
const HOSTS = ["papers.localhost", "localhost"];

async function isPapers(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(800) });
    return r.ok && (await r.json()).app === "papers";
  } catch {
    return false;
  }
}

// The address of the running Papers (remembered once found), or null when it isn't running.
export async function findPapers() {
  const { address } = await chrome.storage.local.get("address");
  if (address && (await isPapers(address))) return address;
  for (const port of PORTS) {
    for (const host of HOSTS) {
      const base = `http://${host}:${port}`;
      if (await isPapers(base)) {
        await chrome.storage.local.set({ address: base });
        return base;
      }
    }
  }
  return null;
}

async function detail(r) {
  try {
    return (await r.json()).detail || `Papers answered ${r.status}.`;
  } catch {
    return `Papers answered ${r.status}.`;
  }
}

// Add a paper from a link: arXiv, DOI, Semantic Scholar, or a direct PDF link. When Papers can't download the PDF
// itself (a publisher that needs you signed in), the browser downloads it, with your access, and hands it over.
export async function sendLink(base, link, { canFetch = false, goal = null } = {}) {
  const r = await fetch(`${base}/api/papers/from-link`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link, topic_id: goal }),
  });
  if (r.ok) return r.json();
  const why = await detail(r);
  if (canFetch && /^https?:/.test(link)) {
    const pdf = await downloadPdf(link);
    if (pdf) return sendPdf(base, pdf, link, goal);
  }
  throw new Error(why);
}

async function downloadPdf(url) {
  try {
    const r = await fetch(url, { credentials: "include" });
    if (!r.ok) return null;
    const blob = await r.blob();
    const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
    return String.fromCharCode(...head) === "%PDF-" ? blob : null;
  } catch {
    return null;
  }
}

async function sendPdf(base, blob, url, goal) {
  const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "paper.pdf");
  const form = new FormData();
  form.append("file", blob, name.endsWith(".pdf") ? name : `${name}.pdf`);
  if (goal) form.append("topic_id", String(goal));
  const r = await fetch(`${base}/api/papers/upload`, { method: "POST", body: form });
  if (!r.ok) throw new Error(await detail(r));
  return r.json();
}

// Your goals, the newest first: [{id, goal}]. Empty when there are none (or Papers is an older one).
export async function listGoals(base) {
  try {
    const r = await fetch(`${base}/api/topics`);
    return r.ok ? (await r.json()).map(({ id, goal }) => ({ id, goal })) : [];
  } catch {
    return [];
  }
}

// The goal last chosen in the popup (used by the right-click menu too), if it still exists.
export async function chosenGoal(goals) {
  const { goal } = await chrome.storage.local.get("goal");
  return goals.some((g) => g.id === goal) ? goal : null;
}

export const paperPage = (base, paper) => `${base}/papers/${paper.id}`;

export const NOT_RUNNING = "Papers isn't running. Start it with `papers` in a terminal, then try again.";
