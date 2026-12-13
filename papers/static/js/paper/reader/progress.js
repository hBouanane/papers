// Reading progress: what you've actually read (the strip under the bar and the percentage), skimming,
// and saving it to the server as you go.
import { api, pct, toast } from "../../core.js";
import { SLICES, startTracker, stripBackground } from "../../tracker.js";
import { todayRing } from "../../components/streak.js";
import { celebrate } from "../shared.js";

// The part of the paper on screen, as a box on the strip.
export const paintView = (r) => {
  const { scroller } = r;
  const height = Math.max(1, scroller.scrollHeight);
  const marker = r.$("#strip-view");
  marker.style.left = pct(scroller.scrollTop / height);
  marker.style.width = pct(Math.min(1, scroller.clientHeight / height));
};

export function setupProgress(r) {
  const { id, paper: p, $, scroller } = r;
  const words = p.text ? p.text.split(/\s+/).length : (r.pdf?.pageCount || 10) * 400;
  // Reading time counts only while you're really there (tracker.js), and not at all if you turned it off in Settings.
  // (in a split, only the side you're using counts time: you read one at a time)
  // a goal of papers finished counts no time at all (no clock, no "are you still here?"); Settings remembers which
  let timeOn = (() => { try { return localStorage.getItem("papers.goalKind") !== "papers"; } catch { return true; } })();
  const countTime = () => timeOn && !document.body.classList.contains("is-unfocused");
  const tracker = startTracker({ scroller, paper: p, words, onRead: () => paintStrip(), countTime });
  // Papers tracked the old way keep their percentage until real reading overtakes it (same rule as the server).
  const legacy = p.read_slices ? 0 : p.progress;
  const paintStrip = () => {
    const read = Math.max(legacy, tracker.bits.filter((b) => b === "1").length / SLICES);
    $("#strip").style.background = stripBackground(tracker.bits);
    $("#pct").textContent = tracker.mode === "skim" ? "Skimming, not counted" : `${pct(read)} read`;
  };
  // Skimming: jump around freely; nothing counts until you switch it off.
  const setSkimming = (on) => {
    flush();
    tracker.setMode(on ? "skim" : "read");
    $("#skim").setAttribute("aria-checked", on);
    document.body.classList.toggle("skimming", on);
    paintStrip();
    if (on && p.status === "new") {
      p.status = "skimmed";
      api(`/papers/${id}/progress`, { method: "PUT", json: { position: r.saved, mode: "skim" } }).catch(() => {});
    }
  };
  const toggleSkimming = () => setSkimming(tracker.mode !== "skim");
  $("#skim").onclick = toggleSkimming;
  paintStrip();
  paintView(r);

  const flush = (keepalive = false) => {
    const update = tracker.take();
    if (!update) return;
    if (update.position !== null) r.saved = update.position;
    p.read_seconds = (p.read_seconds || 0) + (update.seconds || 0); // this paper's time, shown in the bar
    const body = JSON.stringify({ position: r.saved, slices: update.slices, seconds: update.seconds });
    fetch(`/api/papers/${id}/progress`, { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive }).catch(() => {});
  };
  const flushTimer = setInterval(flush, 4000);
  // Today's goal, in the bar; reaching it while reading is celebrated (once a day).
  let metBefore = null;
  const showToday = async () => {
    const s = await api("/streak").catch(() => null);
    if (!s || !$("#today-ring")) return;
    timeOn = s.kind !== "papers";
    try { localStorage.setItem("papers.goalKind", s.kind || "time"); } catch { /* this visit */ }
    if (!$("#today-ring .bar-time[open]")) $("#today-ring").innerHTML = timeOn ? todayRing(s, (p.read_seconds || 0) / 60) : "";
    if (metBefore === false && s.met_today) {
      celebrate();
      toast(`Today's goal reached: ${s.goal} minutes.${s.streak > 1 ? ` ${s.streak} days in a row!` : " A streak begins."}`);
    }
    metBefore = s.met_today;
  };
  showToday();
  const todayTimer = setInterval(showToday, 30000);

  // Away for a while (nothing moved for two minutes while reading): the page softens and asks if you're still there.
  // Nothing counts meanwhile; "I'm here" (or any key, or a scroll) carries on.
  let away = null;
  // (in the reader host, split.js, the whole page asks, not this paper's frame alone)
  const hosted = document.body.classList.contains("is-beside") && !!parent.__splitAway;
  const backHere = () => {
    if (!away) return;
    if (hosted) { tracker.here(); away = null; parent.__splitAway(window, false); return; }
    tracker.here();
    away.classList.add("is-going");
    const el = away;
    away = null;
    document.body.classList.remove("reader-away");
    setTimeout(() => el.remove(), 260);
  };
  const checkAway = () => {
    if (away || !countTime() || tracker.mode !== "read" || document.hidden || !tracker.away()) return;
    if (hosted) { away = true; window.__backHere = backHere; parent.__splitAway(window, true); return; }
    away = document.createElement("div");
    away.className = "reader-away-card";
    away.setAttribute("role", "dialog");
    away.setAttribute("aria-live", "polite");
    away.innerHTML = `<p class="reader-away-title">Are you still here?</p>
      <p class="reader-away-text">Reading time stopped counting while you were away.</p>
      <button type="button" class="button">I'm here</button>`;
    document.body.append(away);
    document.body.classList.add("reader-away");
    away.querySelector("button").onclick = backHere;
    away.querySelector("button").focus({ preventScroll: true });
  };
  const awayTimer = setInterval(checkAway, 5000);
  const wake = () => away && backHere();
  ["keydown", "wheel", "pointerdown", "touchstart"].forEach((t) => addEventListener(t, wake, { passive: true }));
  const onHide = () => flush(true);
  addEventListener("pagehide", onHide);

  scroller.addEventListener("scroll", () => paintView(r), { passive: true });
  $("#strip").onclick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    scroller.scrollTop = ((e.clientX - box.left) / box.width) * scroller.scrollHeight - scroller.clientHeight / 3;
  };

  return {
    flush,
    toggleSkimming,
    cleanup() {
      flush(true);
      tracker.stop();
      clearInterval(flushTimer);
      clearInterval(todayTimer);
      clearInterval(awayTimer);
      ["keydown", "wheel", "pointerdown", "touchstart"].forEach((t) => removeEventListener(t, wake));
      if (hosted) parent.__splitAway?.(window, false); else away?.remove?.();
      document.body.classList.remove("reader-away");
      removeEventListener("pagehide", onHide);
      document.body.classList.remove("skimming");
    },
  };
}
