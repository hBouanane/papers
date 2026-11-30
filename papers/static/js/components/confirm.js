// Asking before something that can't be undone, in the app's own look (not the browser's grey box).
//
//   if (!(await confirmAction({ title: "Delete this paper?", body: "…", action: "Delete", danger: true }))) return;
//
// Enter or the action button says yes; Escape, Cancel or a click outside says no. The safe choice has the focus.
import { esc } from "../core.js";
import { icon } from "../icons.js";

export function confirmAction({ title, body = "", action = "OK", cancel = "Cancel", danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = `confirm-dialog${danger ? " is-danger" : ""}`;
    dialog.setAttribute("aria-labelledby", "confirm-title");
    dialog.innerHTML = `<form method="dialog">
      <div class="confirm-icon" aria-hidden="true">${icon(danger ? "trash" : "alert", 20)}</div>
      <div class="confirm-text">
        <h2 id="confirm-title">${esc(title)}</h2>
        ${String(body).split("\n\n").filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("")}
      </div>
      <div class="confirm-foot">
        <button value="no" class="button secondary" autofocus>${esc(cancel)}</button>
        <button value="yes" class="button${danger ? " danger" : ""}">${esc(action)}</button>
      </div></form>`;
    document.body.append(dialog);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close("no"); }); // outside the box
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "yes");
      dialog.classList.add("is-leaving");
      setTimeout(() => dialog.remove(), 150);
    });
    dialog.showModal();
  });
}
