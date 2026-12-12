// Settings: name, language, the AI model and what it can do, and where everything is kept. Everything saves as you change it.
import { confirmAction } from "../components/confirm.js";
import { currentTheme } from "../theme.js";
import { combobox } from "../components/combobox.js";
import { chooseFolder } from "../components/folderpicker.js";
import { api, app, busy, empty, esc, loading, toast } from "../core.js";

// ---------- Settings ----------

// Languages for translations, with their own names so you can find yours either way.
const LANGUAGES = [
  ["", "English only", "no translations"],
  ["Arabic", "Arabic", "العربية"], ["Bengali", "Bengali", "বাংলা"], ["Chinese", "Chinese", "中文"],
  ["Czech", "Czech", "Čeština"], ["Dutch", "Dutch", "Nederlands"], ["French", "French", "Français"],
  ["German", "German", "Deutsch"], ["Greek", "Greek", "Ελληνικά"], ["Hebrew", "Hebrew", "עברית"],
  ["Hindi", "Hindi", "हिन्दी"], ["Indonesian", "Indonesian", "Bahasa Indonesia"], ["Italian", "Italian", "Italiano"],
  ["Japanese", "Japanese", "日本語"], ["Korean", "Korean", "한국어"], ["Malay", "Malay", "Bahasa Melayu"],
  ["Persian", "Persian", "فارسی"], ["Polish", "Polish", "Polski"], ["Portuguese", "Portuguese", "Português"],
  ["Romanian", "Romanian", "Română"], ["Russian", "Russian", "Русский"], ["Spanish", "Spanish", "Español"],
  ["Swahili", "Swahili", "Kiswahili"], ["Swedish", "Swedish", "Svenska"], ["Tamil", "Tamil", "தமிழ்"],
  ["Thai", "Thai", "ไทย"], ["Turkish", "Turkish", "Türkçe"], ["Ukrainian", "Ukrainian", "Українська"],
  ["Urdu", "Urdu", "اردو"], ["Vietnamese", "Vietnamese", "Tiếng Việt"],
].map(([value, label, hint]) => ({ value, label, hint }));
// ---------- Settings: AI providers ----------
const AI_GROUPS = [["subscription", "Use your subscription"], ["key", "Pay per use with an API key"],
  ["local", "On this computer (free, private)"], ["other", "Other"]];
const KEY_PAGES = {
  anthropic: "console.anthropic.com", openai: "platform.openai.com/api-keys", gemini: "aistudio.google.com/apikey",
  mistral: "console.mistral.ai", groq: "console.groq.com/keys", openrouter: "openrouter.ai/keys",
};
// What each provider needs, in a sentence or two.
function aboutProvider(p, s) {
  const link = (host) => `<a href="https://${host}" target="_blank" rel="noopener">${host}</a>`;
  if (p.id === "claude-plan") return `Through Claude Code, signed in with your Claude account. ${s.claude_binary ? "Found on this computer."
    : `Install it from ${link("claude.com/claude-code")}, then run <code>claude</code> and <code>/login</code> once.`}`;
  if (p.id === "chatgpt-plan") return `Through Codex, signed in with your ChatGPT account. ${s.codex_binary ? "Found on this computer."
    : `Install it (<code>npm install -g @openai/codex</code>), then run <code>codex login</code> once.`}`;
  if (p.group === "key") return `Get a key at ${link(KEY_PAGES[p.id])}${p.id === "gemini" ? " (free tier)" : ""}, paste it, then pick a model.`;
  if (p.group === "local") return `Free and private. Install ${p.id === "ollama" ? link("ollama.com") : link("lmstudio.ai")}, get a model, keep it running.`;
  return `Any OpenAI-compatible server: its address (ending in <code>/v1</code>) and key if it needs one.`;
}


const bytes = (n) => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`;
// The reader's view switch shows Original and Guide; the Text view only when it's switched on here.
const textViewOn = () => { try { return localStorage.getItem("papers.textView") === "on"; } catch { return false; } };
// Reading time counts only while you're really there; you can turn it off (what you've read still counts).
// The theme's three looks, each with its picture: the sun, half a moon (dim), the moon.
const THEME_SVG = (inner) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const THEME_ICONS = {
  light: THEME_SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  dim: THEME_SVG('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
  dark: THEME_SVG('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
};
// The daily goal counts reading time or papers finished (papers/streak.py); its choices follow what it counts.
const GOAL_CHOICES = { time: [0, 10, 15, 20, 30, 45, 60], papers: [0, 1, 2, 3, 5] };
const goalLabel = (kind, g) => (!g ? "No goal" : kind === "papers" ? `${g} paper${g === 1 ? "" : "s"} a day` : `${g} minutes a day`);
const goalHint = (kind) => (kind === "papers"
  ? "A paper counts the day you mark it read. No reading time is counted."
  : "Only while you're really reading: after two quiet minutes the reader asks if you're still there, and nothing counts until you are.");
// An on/off switch with its explanation under it.
const toggle = (id, on, title, text) => `<label class="switch-row" for="${id}">
    <span class="switch-text"><strong>${title}</strong><span class="hint">${text}</span></span>
    <input type="checkbox" role="switch" id="${id}" ${on ? "checked" : ""}><span class="toggle-switch" aria-hidden="true"></span></label>`;

// Everything saves as you change it; each section says "Saved" for a moment, so there is no Save button to forget.
export async function settingsPage(stale) {
  app.innerHTML = `<div class="container page">${loading()}</div>`;
  const [s, store] = await Promise.all([api("/settings"), api("/storage")]);
  if (stale()) return;
  const head = (title) => `<h2>${title}<span class="saved-note" role="status"></span></h2>`;
  app.innerHTML = `<div class="container page narrow settings-page">
    <div class="page-head"><h1 class="page-title">Settings</h1></div>
    <p class="tip">Changes are saved as you make them.</p>
    <nav class="set-nav" aria-label="Sections">${[["name-form", "You"], ["ai-form", "AI"], ["features-form", "What the AI can do"],
      ["meaning-form", "Passages by meaning"], ["parts-form", "For each paper"],
      ["search-form", "Finding papers"], ["storage-form", "Storage"]].map(([id, label]) => `<button type="button" data-to="${id}">${label}</button>`).join("")}</nav>
    <form class="sheet form" id="name-form">
      ${head("You")}
      <div class="set-row"><label for="name">Name</label>
        <div><input id="name" value="${esc(s.name)}" autocomplete="given-name" maxlength="60" placeholder="For the greeting"></div></div>
      <div class="set-row" id="lang-form"><span class="label" id="lang-label">First language</span>
        <div><div id="lang" aria-labelledby="lang-label"></div><p class="hint">For translations and word meanings.</p></div></div>
      <div class="set-row"><span class="label" id="theme-label">Theme</span>
        <div><div class="segmented small theme-pick" role="radiogroup" aria-labelledby="theme-label">${[["light", "Light"], ["dim", "Dim"], ["dark", "Dark"]]
          .map(([t, label]) => `<button type="button" role="radio" data-theme-pick="${t}" class="${currentTheme() === t ? "active" : ""}" aria-pressed="${currentTheme() === t}">${THEME_ICONS[t]}<span>${label}</span></button>`).join("")}</div>
          <p class="hint">Dim is a soft dark, easier on the eyes in a lit room.</p></div></div>
      <div class="set-row"><span class="label" id="goal-label">Daily goal</span>
        <div class="goal-set" aria-labelledby="goal-label">
          <div class="segmented small" role="radiogroup" aria-label="What the goal counts" id="goal-kind">
            <button type="button" role="radio" data-kind="time">Reading time</button><button type="button" role="radio" data-kind="papers">Papers finished</button></div>
          <select id="daily-goal" aria-label="How much a day"></select>
          <p class="hint" id="goal-hint"></p></div></div>
      ${toggle("text-view", textViewOn(), "The Text view in the reader", "Besides Original and Guide: the paper's text set like a book, at the size you like. A paper without its PDF always has it.")}
    </form>
    <form class="sheet form" id="ai-form">
      ${head("AI")}
      <p class="hint">The model that writes the answers, explanations and notes.</p>
      <div class="ai-state" id="ai-state"></div>
      <div class="set-row"><label for="ai-provider">Provider</label><div>
      <select id="ai-provider">${AI_GROUPS.map(([group, label]) => `<optgroup label="${label}">${s.providers.filter((p) => p.group === group)
        .map((p) => `<option value="${p.id}" ${p.id === s.ai_provider ? "selected" : ""}>${esc(p.name)}${s.keys_saved?.[p.id] ? " · key saved" : ""}</option>`).join("")}</optgroup>`).join("")}</select>
      <p class="hint" id="ai-about"></p></div></div>
      <div class="ai-field" id="ai-base-slot"></div>
      <div class="ai-field" id="ai-key-field">
        <label for="ai-key" id="ai-key-label">API key</label>
        <input id="ai-key" class="secret" type="text" name="papers-ai-key" autocomplete="off" autocapitalize="off" autocorrect="off"
          spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other">
        <p class="hint" id="ai-key-where"></p>
      </div>
      <div class="set-row"><label for="ai-model">Model</label>
      <div class="model-row"><input id="ai-model" list="ai-models" value="${esc(s.ai_model)}" autocomplete="off" spellcheck="false">
        <button type="button" class="button secondary small" id="list-models">List models</button></div></div>
      <datalist id="ai-models"></datalist>
      <details class="advanced"><summary>More options</summary>
        <div id="ai-base-home"><div class="ai-field" id="ai-base-field">
          <label for="ai-base">Server address</label>
          <input id="ai-base" value="${esc(s.ai_base_url)}" placeholder="https://…/v1">
          <p class="hint" id="ai-base-hint">Filled in for the provider you picked. Change it only for another server or port.</p>
        </div></div>
        <div class="set-row"><label for="ai-context">How much of a paper</label><div>
        <select id="ai-context">
          <option value="full" ${s.ai_context === "full" ? "selected" : ""}>The whole paper (large models)</option>
          <option value="32k" ${s.ai_context === "32k" ? "selected" : ""}>About 32k tokens (most local models)</option>
          <option value="8k" ${s.ai_context === "8k" ? "selected" : ""}>About 8k tokens (small local models)</option>
        </select>
        <p class="hint">Models with a small memory can't read a whole paper at once; they get its beginning.</p></div></div>
      </details>
      <div class="check-row"><button type="button" class="button secondary small" id="ai-test">Check it works</button>
        <p id="ai-status" class="hint" role="status"></p></div>
    </form>
    <form class="sheet form" id="features-form">
      ${head("What the AI can do")}
      <p class="hint"><strong>Deep</strong> mode works in steps (searches, reads, looks at figures, saves notes) and needs a model that uses tools.</p>
      <div class="ai-can" id="ai-can"></div>
      ${toggle("ai-vision", s.ai_vision, "Look at figures", "See the paper's figures and point at their parts.")}
      ${toggle("ai-pages", s.ai_pages, "Interactive pages", "Let the AI write a small interactive page, in a sealed frame.")}
    </form>
    <form class="sheet form" id="meaning-form">
      ${head(`Finds passages by meaning <span class="faint">(optional)</span>`)}
      <p class="hint">Set up like the model that writes answers. Off, your library is searched by keywords.</p>
      <div id="ls-box"></div>
    </form>
    <form class="sheet form" id="parts-form">
      ${head("For each paper")}
      <p class="hint">What the AI makes for every paper you add. <strong>When I ask</strong> puts a button on the paper instead;
        <strong>Hidden</strong> leaves it out, page and all. Turned on later, a part is made for an older paper when you next open it.</p>
      <div class="parts">${(s.parts || []).map((x) => `<div class="part-row">
        <div class="part-text"><strong>${esc(x.name)}</strong><span class="hint">${esc(x.about)}</span></div>
        <div class="segmented small" role="radiogroup" aria-label="${esc(x.name)}">${[["auto", "Automatic"], ["ask", "When I ask"], ["hidden", "Hidden"]].map(([m, label]) =>
          `<button type="button" role="radio" data-part="${x.id}" data-mode="${m}" class="${x.mode === m ? "active" : ""}" aria-checked="${x.mode === m}">${label}</button>`).join("")}</div>
      </div>`).join("")}</div>
    </form>
    <form class="sheet form" id="search-form">
      ${head("Finding papers")}
      <p class="hint">Goals search Semantic Scholar and OpenAlex. They work without keys; a free key of your own avoids "too many requests".</p>
      ${[["semanticscholar", "Semantic Scholar key", "semanticscholar.org/product/api", "Free; you get it by email. Allows about one search a second."],
         ["openalex", "OpenAlex key", "openalex.org/settings/api", "Free; about 1,000 searches a day."]].map(([name, label, page, note]) => `
      <div class="ai-field"><label for="key-${name}">${label} <span class="faint">(optional)</span></label>
        <input id="key-${name}" class="secret" type="text" data-search-key="${name}" autocomplete="off" autocapitalize="off" autocorrect="off"
          spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          placeholder="${s.search_keys?.[name] ? `Key ${s.search_keys[name] === "saved" ? "" : `ending in ${esc(s.search_keys[name].slice(1))} `}saved. Paste a new one to replace it.` : "Paste your key"}">
        <p class="hint">${note} Get one at <a href="https://${page}" target="_blank" rel="noopener">${page}</a>.
          ${s.search_keys?.[name] ? `<button type="button" class="link-button" data-forget-key="${name}">Forget this key</button>` : ""}</p></div>`).join("")}
    </form>
    <form class="sheet form" id="storage-form">
      ${head("Where everything is kept")}
      <h3>Data folder</h3>
      <p class="hint">Everything Papers knows is in this folder. Back it up to keep your library safe.</p>
      <div class="folder-row"><input id="data-dir" value="${esc(store.data_dir)}" readonly spellcheck="false">
        <button type="button" class="button secondary" id="data-copy">Copy</button>
        ${store.can_move ? `<button type="button" class="button secondary" id="data-move">Move…</button>` : ""}</div>
      <table class="store-parts">${store.parts.map((p) => `<tr><td><code>${esc(p.name)}</code></td><td>${esc(p.what)}</td>
        <td class="num">${bytes(p.bytes)}</td></tr>`).join("")}</table>
      <p class="hint">API keys are not in this folder: they're kept in ${esc(store.keys_where)}.</p>
      <h3>Library folder <span class="faint">(optional)</span></h3>
      <p class="hint">A browsable copy: a folder per goal, each paper's PDF and a Markdown notes file (Obsidian shows the links as a graph).</p>
      <div class="folder-row"><input id="folder" value="${esc(s.library_dir)}" placeholder="${esc(s.suggested)}" spellcheck="false">
        <button type="button" class="button secondary" id="folder-choose">Choose…</button></div>
      <div id="folder-status"></div>
    </form></div>`;
  const q = (sel) => app.querySelector(sel);
  // "Saved" next to a section's title for a moment.
  const saved = (form, text = "Saved") => {
    const note = q(`${form} .saved-note`);
    note.textContent = text;
    note.classList.add("on");
    clearTimeout(note.timer);
    note.timer = setTimeout(() => note.classList.remove("on"), 1800);
  };
  // Enter in a field saves it rather than submitting the page.
  app.querySelectorAll("form").forEach((f) => (f.onsubmit = (e) => { e.preventDefault(); document.activeElement?.blur?.(); }));
  // Search by meaning: set up like the model above it (components/library-search-settings.js)
  import("../components/library-search-settings.js").then(({ drawLibrarySearch }) =>
    drawLibrarySearch(q("#ls-box"), (note) => saved("#meaning-form", note)));
  if (location.hash === "#library-search") q("#meaning-form")?.scrollIntoView({ block: "start" });

  // ----- Name and language -----
  q("#parts-form").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-part]");
    if (!b) return;
    const group = b.parentElement;
    group.querySelectorAll("button").forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-checked", x === b); });
    await api("/settings/parts", { method: "PUT", json: { parts: { [b.dataset.part]: b.dataset.mode } } });
    saved("#parts-form");
  });
  // the sections, from the row at the top: a glide to each
  q(".set-nav").onclick = (e) => {
    const b = e.target.closest("[data-to]");
    if (b) q(`#${b.dataset.to}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  q("#name").onchange = async (e) => {
    await api("/settings", { method: "PUT", json: { name: e.target.value } });
    saved("#name-form");
  };
  // The goal: what it counts, then how much a day (the choices follow what it counts). The reader learns it too.
  let goalKind = s.goal_kind === "papers" ? "papers" : "time";
  const drawGoal = () => {
    const now = goalKind === "papers" ? s.papers_goal ?? 1 : s.daily_goal ?? 20;
    q("#goal-kind").querySelectorAll("[data-kind]").forEach((b) => { b.classList.toggle("active", b.dataset.kind === goalKind); b.setAttribute("aria-checked", String(b.dataset.kind === goalKind)); });
    q("#daily-goal").innerHTML = GOAL_CHOICES[goalKind].map((g) => `<option value="${g}" ${g === now ? "selected" : ""}>${goalLabel(goalKind, g)}</option>`).join("");
    q("#goal-hint").textContent = goalHint(goalKind);
    try { localStorage.setItem("papers.goalKind", goalKind); } catch { /* this visit */ }
  };
  drawGoal();
  q("#goal-kind").onclick = async (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b || b.dataset.kind === goalKind) return;
    goalKind = b.dataset.kind;
    drawGoal();
    const r = await api("/streak/goal", { method: "PUT", json: { kind: goalKind } });
    saved("#name-form", r.goal ? goalLabel(goalKind, r.goal) : "No daily goal");
    dispatchEvent(new Event("goal-changed"));
  };
  q("#text-view").onchange = (e) => {
    try { localStorage.setItem("papers.textView", e.target.checked ? "on" : ""); } catch { /* this visit */ }
    saved("#name-form", e.target.checked ? "The Text view shows in the reader" : "Original and Guide only");
  };
  q("#daily-goal").onchange = async (e) => {
    const value = Number(e.target.value);
    if (goalKind === "papers") s.papers_goal = value; else s.daily_goal = value;
    const r = await api("/streak/goal", { method: "PUT", json: goalKind === "papers" ? { papers: value } : { minutes: value } });
    saved("#name-form", r.goal ? goalLabel(goalKind, r.goal) : "No daily goal");
    dispatchEvent(new Event("goal-changed"));
  };
  combobox(q("#lang"), {
    options: LANGUAGES, value: s.language, placeholder: "English only", allowCustom: true,
    onPick: async (language) => {
      const r = await api("/settings", { method: "PUT", json: { language } });
      saved("#name-form", r.language ? `Translations in ${r.language}` : "Translations off");
    },
  });

  // ----- AI model: one list of providers, each set up the same way -----
  const aiStatus = q("#ai-status");
  const say = (text, ok = true) => { aiStatus.className = ok ? "hint" : "error"; aiStatus.textContent = text; };
  let ai = s;
  const provider = () => ai.providers.find((x) => x.id === ai.ai_provider);
  // At the top of the section: ready or not, and if not, what is missing.
  const showState = () => {
    const p = provider();
    const missing = ai.ai_ready ? "" : p.group === "subscription" ? "its app isn't installed yet (see below)"
      : p.key && !ai.keys_saved?.[p.id] ? "paste an API key" : !ai.ai_model ? "choose a model" : "finish setting it up";
    q("#ai-state").className = `ai-state ${ai.ai_ready ? "ready" : "todo"}`;
    q("#ai-state").innerHTML = ai.ai_ready
      ? `<span class="ai-ok">Ready</span> ${esc(ai.ai_model || "The default model")} through ${esc(p.name)}.`
      : `<strong>Not ready:</strong> ${missing}.`;
    showCan();
  };
  const showProvider = () => {
    const p = provider();
    const subscription = p.group === "subscription";
    q("#ai-about").innerHTML = aboutProvider(p, ai);
    q("#ai-key-field").hidden = !p.key && !p.key_optional;
    q("#ai-key-label").textContent = p.key_optional ? "API key (if the server needs one)" : "API key";
    // The custom server's address is what it most needs, so it sits up here instead of under More options.
    const baseField = q("#ai-base-field");
    (p.id === "custom" ? q("#ai-base-slot") : q("#ai-base-home")).append(baseField);
    q("#ai-base-slot").hidden = p.id !== "custom";
    q("#ai-base-hint").textContent = p.id === "custom" ? "The server's address, as its documentation gives it (it usually ends in /v1)."
      : "Filled in for the provider you picked. Change it only for another server or port.";
    q("#ai-key").value = "";
    const key = ai.keys_saved?.[p.id];
    q("#ai-key").placeholder = key ? `Key ${key === "saved" ? "" : `ending in ${key.slice(1)} `}saved. Paste a new one to replace it.` : "Paste your key";
    q("#ai-key-where").innerHTML = key
      ? `Kept in ${esc(ai.keys_where)}, so you don't need to paste it again. <button type="button" class="link-button" id="ai-key-forget">Forget this key</button>`
      : `Kept in ${esc(ai.keys_where || "this computer")}, never sent anywhere but ${p.id === "custom" ? "that server" : esc(p.name.split(" (")[0])}.`;
    q("#ai-key-forget")?.addEventListener("click", async () => {
      ai = await api("/settings", { method: "PUT", json: { ai_api_key: "" } });
      showProvider();
      saved("#ai-form", "Key forgotten");
    });
    q("#ai-model").value = ai.ai_model;
    q("#ai-model").placeholder = subscription ? "Leave empty for the default model" : "Pick from the list or type its name";
    q("#list-models").hidden = subscription;
    // the suggestions are this provider's own (a subscription's models, at once; others after "List models"), never
    // names typed for another provider
    q("#ai-models").innerHTML = "";
    if (subscription) api("/ai/models").then(({ models }) => { q("#ai-models").innerHTML = models.map((m) => `<option value="${esc(m)}">`).join(""); }).catch(() => {});
    q("#ai-base-field").hidden = p.kind !== "openai";
    q("#ai-base").value = ai.ai_base_url;
    q(`#ai-provider option[value="${p.id}"]`).textContent = p.name + (key ? " · key saved" : "");
    showState();
  };
  showProvider();
  const put = async (json, note = "Saved") => {
    ai = await api("/settings", { method: "PUT", json });
    saved("#ai-form", note);
    say("");
    return ai;
  };
  // Picking a provider switches to it at once; its own key and model come back as you left them.
  q("#ai-provider").onchange = async (e) => { await put({ ai_provider: e.target.value }, "Switched"); showProvider(); };
  q("#ai-key").onchange = async (e) => {
    if (!e.target.value.trim()) return;
    await put({ ai_api_key: e.target.value.trim() }, "Key saved");
    showProvider();
  };
  q("#ai-model").onchange = async (e) => { await put({ ai_model: e.target.value }); showState(); };
  // ----- Keys for finding papers: saved when pasted, forgotten on request -----
  const searchForm = q("#search-form");
  const saveSearchKey = async (name, value, note) => {
    const now = await api("/settings", { method: "PUT", json: { [`search_key_${name}`]: value } });
    const input = q(`#key-${name}`);
    const hint = now.search_keys?.[name];
    input.value = "";
    input.placeholder = hint ? `Key ${hint === "saved" ? "" : `ending in ${hint.slice(1)} `}saved. Paste a new one to replace it.` : "Paste your key";
    input.closest(".ai-field").querySelector("[data-forget-key]")?.toggleAttribute("hidden", !hint);
    saved("#search-form", note);
  };
  searchForm.addEventListener("change", (e) => {
    const name = e.target.dataset.searchKey;
    if (name && e.target.value.trim()) saveSearchKey(name, e.target.value.trim(), "Key saved");
  });
  searchForm.addEventListener("click", (e) => {
    const forget = e.target.closest("[data-forget-key]");
    if (forget) saveSearchKey(forget.dataset.forgetKey, "", "Key forgotten");
  });
  q("#ai-base").onchange = async (e) => { await put({ ai_base_url: e.target.value }); showState(); };
  q("#ai-context").onchange = (e) => put({ ai_context: e.target.value });
  // Ask the provider which models it has, so you pick a real name instead of guessing one.
  q("#list-models").onclick = (e) => busy(e.currentTarget, "Asking…", async () => {
    try {
      const { models } = await api("/ai/models");
      q("#ai-models").innerHTML = models.map((m) => `<option value="${esc(m)}">`).join("");
      say(models.length ? `${models.length} models available: click the Model box to pick one.` : "The provider listed no models.");
      q("#ai-model").focus();
    } catch (err) { say(err.message, false); }
  });
  q("#ai-test").onclick = (e) => busy(e.currentTarget, "Asking the model…", async () => {
    say("Waiting for an answer…");
    const r = await api("/ai/test", { method: "POST" });
    say(r.message, r.ok);
    if (r.ok && ai.ai_backend === "openai") await checkCan();
  });

  // ----- What this model can do (images, tools, clean JSON, pointing), found out by asking it; what it fails is turned off -----
  function showCan(can = ai.ai_can, asking = false) {
    const row = (name, c) => `<li class="${c?.ok ? "yes" : c?.ok === false ? "no" : "unknown"}"><span class="ai-can-mark" aria-hidden="true">${c?.ok ? "✓" : c?.ok === false ? "✕" : "?"}</span>
      <span><strong>${name}</strong> ${esc(c?.note || "Not checked yet for this model.")}</span></li>`;
    q("#ai-can").innerHTML = `<ul>${row("Images.", can?.images)}${row("Tools.", can?.tools)}${row("Charts and widgets.", can?.json)}${row("Boxes on figures.", can?.pointing)}</ul>
      ${ai.ai_backend === "openai" ? `<button type="button" class="button secondary small" id="ai-can-check" ${asking || !ai.ai_ready ? "disabled" : ""}>
        ${asking ? "Asking the model…" : can ? "Check again" : "Check this model"}</button>` : ""}`;
    if (q("#ai-can-check")) q("#ai-can-check").onclick = checkCan;
    // Claude always gets the figures and the ChatGPT subscription never does, so the switch is only yours to set for the others.
    const fixed = ai.ai_backend !== "openai";
    q("#ai-vision").disabled = fixed;
    q("#ai-vision").checked = fixed ? ai.ai_backend !== "codex" : ai.ai_vision;
    q("#ai-vision").closest(".switch-row").classList.toggle("is-fixed", fixed);
  }
  async function checkCan() {
    showCan(ai.ai_can, true);
    try {
      const r = await api("/ai/capabilities", { method: "POST" });
      ai.ai_can = r;
      if (ai.ai_vision !== r.ai_vision) {
        ai.ai_vision = r.ai_vision;
        saved("#features-form", `Look at figures turned ${r.ai_vision ? "on" : "off"}`);
      }
    } catch (err) { toast(err.message); }
    showCan();
  }

  // ----- Features -----
  for (const [id, field, name] of [["#ai-vision", "ai_vision", "Figures"], ["#ai-pages", "ai_pages", "Interactive pages"]]) {
    q(id).onchange = async (e) => {
      await api("/settings", { method: "PUT", json: { [field]: e.target.checked } });
      ai[field] = e.target.checked;
      saved("#features-form", `${name} ${e.target.checked ? "on" : "off"}`);
    };
  }

  // ----- Storage -----
  q("#data-copy").onclick = async () => {
    await navigator.clipboard?.writeText(store.data_dir).catch(() => {});
    saved("#storage-form", "Path copied");
  };
  q("#data-move")?.addEventListener("click", (e) => busy(e.currentTarget, "Copying…", async () => {
    const path = await chooseFolder(store.data_dir);
    if (!path) return;
    if (!(await confirmAction({ title: "Move your library here?", action: "Copy and use it",
      body: `Your library is copied to ${path} and used from now on.\n\nThe old folder is left as it is; delete it yourself once you've checked.` }))) return;
    try {
      const moved = await api("/storage/move", { method: "POST", json: { path } });
      q("#data-dir").value = moved.data_dir;
      store.data_dir = moved.data_dir;
      saved("#storage-form", "Moved");
      toast(`Your library is now kept in ${moved.data_dir}.`);
    } catch (err) { toast(err.message); }
  }));
  const status = (folder) => folder ? `<div class="folder-preview">
      <p>Your library is copied to <strong>${esc(folder)}</strong>. Drop PDFs into the Inbox folder and they're added within a few seconds.</p>
      <pre>${esc(folder)}
  Inbox/            drop PDFs here
  Unsorted/         papers without a goal
  &lt;goal&gt;/
    Vaswani et al. 2017 - Attention Is All You Need.pdf
    Vaswani et al. 2017 - Attention Is All You Need.md</pre></div>` : "";
  q("#folder-status").innerHTML = status(s.library_dir);
  const saveFolder = async (library_dir) => {
    try {
      const r = await api("/settings", { method: "PUT", json: { library_dir } });
      q("#folder").value = r.library_dir;
      q("#folder-status").innerHTML = status(r.library_dir);
      saved("#storage-form", r.library_dir ? "Library folder saved" : "No longer copying");
    } catch (err) { toast(err.message); }
  };
  q("#folder-choose").onclick = (e) => busy(e.currentTarget, "Choosing…", async () => {
    const path = await chooseFolder(q("#folder").value || q("#folder").placeholder);
    if (path) await saveFolder(path);
  });
  q("#folder").onchange = (e) => saveFolder(e.target.value);
}
