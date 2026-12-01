// Right-click a page or a link: "Add to Papers". A notification says how it went; clicking it opens the paper.
import { findPapers, sendLink, paperPage, listGoals, chosenGoal, NOT_RUNNING } from "./papers.js";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "page", title: "Add this page to Papers", contexts: ["page"] });
  chrome.contextMenus.create({ id: "link", title: "Add this link to Papers", contexts: ["link"] });
});

const opened = new Map(); // notification id -> paper page

function notify(title, message, page) {
  chrome.notifications.create({ type: "basic", iconUrl: "icons/icon-128.png", title, message }, (id) => {
    if (page) opened.set(id, page);
  });
}

chrome.notifications.onClicked.addListener((id) => {
  if (opened.has(id)) chrome.tabs.create({ url: opened.get(id) });
  opened.delete(id);
  chrome.notifications.clear(id);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const link = info.menuItemId === "link" ? info.linkUrl : info.pageUrl || tab?.url;
  const base = await findPapers();
  if (!base) return notify("Send to Papers", NOT_RUNNING.replaceAll("`", ""));
  try {
    // The page itself can be downloaded with your access (the menu click allows it); a link elsewhere is left to Papers.
    // For the goal last chosen in the popup.
    const goals = await listGoals(base);
    const goal = await chosenGoal(goals);
    const paper = await sendLink(base, link, { canFetch: info.menuItemId === "page", goal });
    const where = goals.find((g) => g.id === goal && (paper.topic_ids || [paper.topic_id]).includes(g.id));
    notify("Added to Papers", `${paper.title}${where ? `\nFor: ${where.goal}` : ""}\nClick to open it.`, paperPage(base, paper));
  } catch (e) {
    notify("Couldn't add it", e.message);
  }
});
