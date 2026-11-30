import { findPapers, sendLink, paperPage, NOT_RUNNING } from "./papers.js";

const $ = (id) => document.getElementById(id);
const say = (text, kind = "") => { $("status").className = `status ${kind}`; $("status").textContent = text; };

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
$("title").textContent = tab?.title || "This page";
$("url").textContent = tab?.url || "";

const base = await findPapers();
if (base) {
  $("where").innerHTML = `Papers at <a href="${base}" target="_blank">${base.replace("http://", "")}</a>`;
} else {
  say(NOT_RUNNING, "bad");
  $("send").textContent = "Check again";
}

$("send").addEventListener("click", async () => {
  const at = base || (await findPapers());
  if (!at) return say(NOT_RUNNING, "bad");
  if (!base) return location.reload();
  $("send").disabled = true;
  say("Adding… (finding the paper and its PDF)");
  try {
    const paper = await sendLink(at, tab.url, { canFetch: true });
    say(`Added: ${paper.title}`, "good");
    $("send").hidden = true;
    $("after").innerHTML = `<a class="button" href="${paperPage(at, paper)}" target="_blank">Open in Papers</a>`;
  } catch (e) {
    say(e.message, "bad");
    $("send").disabled = false;
  }
});
