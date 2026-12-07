// Settings, "Ask your library": how the library is searched (papers/rag/). Keywords always, with nothing to set up;
// search by meaning optionally: on this computer (one extra install), or with a provider's embeddings (a key you
// already saved, or Ollama / LM Studio running here). Shows how far the index is while it works.
import { api, esc, toast } from "../core.js";
import { icon } from "../icons.js";

export async function drawLibrarySearch(box) {
  let s;
  try { s = await api("/library/index"); } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  const option = (id, title, note, ready = true, extra = "") => `<label class="ls-option${ready ? "" : " is-off"}">
      <input type="radio" name="ls-meaning" value="${id}" ${s.meaning === id ? "checked" : ""} ${ready || s.meaning === id ? "" : "disabled"}>
      <span class="ls-text"><strong>${title}</strong><span>${note}</span>${extra}</span></label>`;
  const local = s.choices.find((c) => c.id === "local");
  const providers = s.choices.filter((c) => c.id !== "local");
  const pct = s.papers ? Math.round((s.indexed / s.papers) * 100) : 100;
  box.innerHTML = `
    <div class="ls-status">
      <span class="ls-meter"><span style="width:${pct}%"></span></span>
      <span class="hint">${s.indexed} of ${s.papers} papers read into ${s.passages.toLocaleString()} passages${s.meaning ? `, ${s.vectors.toLocaleString()} with meaning` : ""}${s.working ? " · working…" : ""}</span>
    </div>
    ${s.error ? `<p class="ls-error">${icon("alert", 14)} ${esc(s.error)}</p>` : ""}
    <div class="ls-options" role="radiogroup" aria-label="How to search">
      ${option("", "Keywords only", "Nothing to set up, works offline. Finds passages that use the words you ask with.")}
      ${option("local", "By meaning, on this computer", `Private and offline: a small model (about 70 MB, once). Finds passages that say it in other words.`,
        local.ready, local.ready ? "" : `<span class="ls-install">Needs one install, then restart Papers:
          <code>${esc(local.install)}</code> <button type="button" class="link-button" data-copy="${esc(local.install)}">Copy</button></span>`)}
      <details class="ls-more" ${providers.some((p) => p.id === s.meaning) ? "open" : ""}><summary>By meaning, with a provider</summary>
        <p class="hint">Your passages are sent once to make their vectors, and each question when you ask. Uses the key saved for it in AI model above.</p>
        ${providers.map((p) => option(p.id, esc(p.name), p.ready ? `Model: ${esc(p.model || "set one below")}` : "Save a key for it in AI model first", p.ready)).join("")}
      </details>
    </div>
    <details class="advanced"><summary>More options</summary>
      <label for="ls-model">Embedding model <span class="faint">(empty: the usual one)</span></label>
      <input id="ls-model" value="${esc(s.chosen_model)}" placeholder="${esc((s.choices.find((c) => c.id === s.meaning) || {}).model || "")}">
      <button type="button" class="button secondary small" id="ls-rebuild">Read every paper again</button>
    </details>`;

  const save = async () => {
    const meaning = box.querySelector("input[name=ls-meaning]:checked")?.value || "";
    try {
      await api("/library/index", { method: "PUT", json: { meaning, model: box.querySelector("#ls-model").value } });
      toast(meaning ? "Search by meaning is on. Your papers are being read in the background." : "Searching by keywords only.");
      drawLibrarySearch(box);
    } catch (e) { toast(e.message); }
  };
  box.querySelectorAll("input[name=ls-meaning]").forEach((r) => (r.onchange = save));
  box.querySelector("#ls-model").onchange = save;
  box.querySelector("#ls-rebuild").onclick = async () => { await api("/library/index/rebuild", { method: "POST" }); drawLibrarySearch(box); };
  box.querySelector("[data-copy]")?.addEventListener("click", (e) => {
    navigator.clipboard?.writeText(e.target.dataset.copy).catch(() => {});
    toast("Copied. Run it in a terminal, then start Papers again.");
  });
  if (s.working && box.isConnected) setTimeout(() => box.isConnected && drawLibrarySearch(box), 3000);
}
