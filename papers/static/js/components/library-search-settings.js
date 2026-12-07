// Settings, "Search by meaning": set up like the AI model above it, the same way (a provider, its key if it needs
// one, a model), because it's the same idea: which model does this job. Off, the library is searched by keywords,
// with nothing to set up (papers/rag/).
import { api, esc, toast } from "../core.js";

const GROUPS = [["On this computer (free, private)", ["local", "ollama", "lmstudio"]],
  ["Pay per use with an API key", ["openai", "gemini", "mistral", "openrouter"]], ["Other", ["custom"]]];
const ABOUT = {
  "": "Your library is searched by keywords. Turn this on to also find passages that say it in other words.",
  local: "A small model that runs inside Papers itself (about 70 MB, downloaded once). Free, private, works offline.",
  ollama: "Ollama on this computer: run <code>ollama pull nomic-embed-text</code> once.",
  lmstudio: "LM Studio on this computer: load an embedding model in it.",
  custom: "Any server with an OpenAI-compatible /embeddings.",
};

export async function drawLibrarySearch(box, onSaved = () => {}) {
  let s;
  try { s = await api("/library/index"); } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  const byId = Object.fromEntries(s.choices.map((c) => [c.id, c]));
  const chosen = byId[s.meaning];
  const local = byId.local;
  const needsKey = chosen?.needs_key && !chosen.ready;
  const progress = s.papers ? `${s.indexed} of ${s.papers} papers, ${s.passages.toLocaleString()} passages${s.meaning ? `, ${s.vectors.toLocaleString()} by meaning` : ""}${s.working ? ", working…" : ""}` : "No papers yet";
  const state = !s.meaning ? `<strong>Keywords only.</strong> ${progress}.`
    : s.meaning === "local" && !local.ready ? `<strong>Not ready:</strong> needs one install (below).`
      : needsKey ? `<strong>Not ready:</strong> ${esc(chosen.name.split(" (")[0])} needs its API key. Paste it below.`
        : `<strong>Set up:</strong> ${esc(s.model.split(":").slice(1).join(":"))} through ${esc(chosen.name)}. ${progress}.`;
  box.innerHTML = `
    <div class="ai-state ${!s.meaning || (chosen?.ready && (s.meaning !== "local" || local.ready)) ? "ready" : "todo"}">${state}</div>
    ${s.error && !needsKey ? `<p class="error">${esc(s.error)}</p>` : ""}
    <label for="ls-provider">Provider</label>
    <select id="ls-provider"><option value="" ${!s.meaning ? "selected" : ""}>Off: keywords only</option>
      ${GROUPS.map(([label, ids]) => `<optgroup label="${label}">${ids.filter((id) => byId[id]).map((id) => `<option value="${id}" ${s.meaning === id ? "selected" : ""}>${esc(byId[id].name)}${byId[id].needs_key && byId[id].ready ? " · key saved" : ""}</option>`).join("")}</optgroup>`).join("")}</select>
    <p class="hint">${ABOUT[s.meaning] || `Uses ${esc(chosen?.name || "")}'s embeddings; your passages are sent to it once, and each question.`}
      ${s.meaning === "local" && !local.ready ? `<br>Install it, then start Papers again: <code>${esc(local.install)}</code>
        <button type="button" class="link-button" data-copy="${esc(local.install)}">Copy</button>` : ""}</p>
    ${needsKey ? `<div class="ai-field"><label for="ls-key">API key</label>
      <input id="ls-key" class="secret" type="text" autocomplete="off" spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore placeholder="Paste your key">
      <p class="hint">The same key ${esc(chosen.name.split(" (")[0])} uses for answers, if you choose it there too.</p></div>` : ""}
    ${s.meaning ? `<label for="ls-model">Model</label>
      <div class="model-row"><input id="ls-model" list="ls-models" value="${esc(s.chosen_model)}" placeholder="${esc(chosen?.model || "")}">
        ${s.meaning !== "local" ? `<button type="button" class="button secondary small" id="ls-list">List models</button>` : ""}</div>
      <datalist id="ls-models"></datalist>
      <button type="button" class="link-button ls-rebuild" id="ls-rebuild">Read every paper again</button>` : ""}`;

  const put = async (json, note) => {
    try {
      await api("/library/index", { method: "PUT", json: { meaning: s.meaning, model: s.chosen_model, ...json } });
      onSaved(note);
      drawLibrarySearch(box, onSaved);
    } catch (e) { toast(e.message); }
  };
  box.querySelector("#ls-provider").onchange = (e) => put({ meaning: e.target.value, model: "" }, e.target.value ? "Switched" : "Keywords only");
  box.querySelector("#ls-key")?.addEventListener("change", (e) => e.target.value.trim() && put({ key: e.target.value.trim() }, "Key saved"));
  box.querySelector("#ls-model")?.addEventListener("change", (e) => put({ model: e.target.value }, "Saved"));
  box.querySelector("#ls-list")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const { models } = await api("/library/index/models");
      box.querySelector("#ls-models").innerHTML = models.map((m) => `<option value="${esc(m)}">`).join("");
      toast(models.length ? `${models.length} models: click the Model box to pick one.` : "It listed no models.");
      box.querySelector("#ls-model").focus();
    } catch (err) { toast(err.message); }
    e.target.disabled = false;
  });
  box.querySelector("#ls-rebuild")?.addEventListener("click", async () => { await api("/library/index/rebuild", { method: "POST" }); drawLibrarySearch(box, onSaved); });
  box.querySelector("[data-copy]")?.addEventListener("click", (e) => {
    navigator.clipboard?.writeText(e.target.dataset.copy).catch(() => {});
    toast("Copied. Run it in a terminal, then start Papers again.");
  });
  if (s.working && box.isConnected) setTimeout(() => box.isConnected && drawLibrarySearch(box, onSaved), 3000);
}
