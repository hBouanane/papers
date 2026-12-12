// Your daily reading goal and streak (papers/streak.py): a ring that fills as you read today, the days in a row you
// reached your goal (with your best), the last seven days as dots, and the goal itself, changed right there.
//
//   todayCard(s)            the Library's card;  bindToday(box)  makes its goal changeable
//   todayRing(s)            a small ring for the reader's bar
import { api, esc, toast } from "../core.js";
import { icon } from "../icons.js";

const FLAME = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><path d="M12 21c4 0 7-2.7 7-6.6 0-3.1-1.7-5.2-3.3-6.8.1 1.6-.6 3-1.9 3.6.3-3.2-1.4-6.4-4.3-8.2.3 2.6-.8
  4.4-2.3 6C5.8 10.5 5 12.2 5 14.4 5 18.3 8 21 12 21z"/><path d="M12 21c-1.7 0-3-1.2-3-2.9 0-1.6 1.2-2.6 2-3.5.3 1 1 1.6 1.8 1.8.4-.8.6-1.7.4-2.6 1.3.9 1.8
  2.3 1.8 3.6C15 19.8 13.7 21 12 21z"/></svg>`;
const DAY = ["S", "M", "T", "W", "T", "F", "S"];

const ring = (today, goal, size, stroke) => {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, part = goal ? Math.min(1, today / goal) : 0;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" class="ring-track"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" class="ring-fill" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - part)}" style="--c:${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
};

// What the goal counts, in words: "min", or "papers" (a goal of papers finished, papers/streak.py).
const unitOf = (s, n) => (s.unit === "papers" ? (n === 1 ? "paper" : "papers") : "min");

export function todayCard(s) {
  const goalPicker = `<label class="today-goal">Goal
    <select data-goal data-kind="${s.kind || "time"}" aria-label="Daily goal">${s.goals.map((g) => `<option value="${g}" ${g === s.goal ? "selected" : ""}>${g ? `${g} ${unitOf(s, g)} a day` : "None"}</option>`).join("")}</select></label>`;
  if (!s.goal) {
    return `<div class="sheet desk-box today is-off"><h2>Daily reading</h2>
      <p class="hint">A little every day goes far. Set a goal and keep a streak.</p>${goalPicker}</div>`;
  }
  const left = Math.max(0, s.goal - s.today);
  return `<div class="sheet desk-box today${s.met_today ? " is-met" : ""}">
    <div class="today-top">
      <span class="today-ring">${ring(s.today, s.goal, 64, 6)}<span class="today-num"><strong class="num" data-count="${s.today}">${s.today}</strong><span>/${s.goal} ${unitOf(s, s.goal)}</span></span></span>
      <div class="today-text">
        <span class="today-streak${s.streak ? "" : " is-zero"}">${FLAME}<strong class="num" data-count="${s.streak}">${s.streak}</strong> day${s.streak === 1 ? "" : "s"} in a row</span>
        <span class="hint">${s.met_today ? "Today's goal reached. See you tomorrow." : s.today ? `${left} ${unitOf(s, left)} to go today` : s.streak ? (s.unit === "papers" ? "Finish one today to keep it going" : "Read today to keep it going") : s.unit === "papers" ? "Finish a paper today to start a streak" : "Read today to start a streak"}</span>
        ${s.best > s.streak ? `<span class="today-best">Best: ${s.best} days</span>` : ""}
      </div>
    </div>
    <div class="today-week" aria-label="The last seven days">${s.week.map((d, i) => {
      // each day a small bar: how far it got toward the goal (full and in ink when the goal was reached)
      const day = new Date(`${d.day}T12:00`), part = s.goal ? Math.min(1, d.minutes / s.goal) : 0;
      return `<span class="today-day${d.met ? " is-met" : ""}${i === 6 ? " is-today" : ""}" style="--h:${part.toFixed(3)};--i:${i}"
        title="${esc(day.toLocaleDateString(undefined, { weekday: "long" }))}: ${d.minutes} ${unitOf(s, d.minutes)}"><i><b></b></i><span>${DAY[day.getDay()]}</span></span>`;
    }).join("")}</div>
    ${goalPicker}</div>`;
}

// The card coming in: its numbers count up while the ring fills and the week's bars grow (the CSS does those).
export function animateToday(box) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  box.querySelectorAll("[data-count]").forEach((el) => {
    const to = Number(el.dataset.count), start = performance.now(), ms = 900;
    if (!to) return;
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms), eased = 1 - (1 - t) ** 3;
      el.textContent = Math.round(to * eased);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

export function bindToday(box, redraw) {
  box.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-goal]");
    if (!sel) return;
    try {
      const value = Number(sel.value);
      const s = await api("/streak/goal", { method: "PUT", json: sel.dataset.kind === "papers" ? { papers: value } : { minutes: value } });
      toast(s.goal ? `Goal: ${s.goal} ${unitOf(s, s.goal)} a day.` : "No daily goal.");
      redraw(s);
    } catch (err) { toast(err.message); }
  });
}

// Minutes as people say them: "12 min", "1 h 5 min".
export const spoken = (min) => (min < 60 ? `${Math.max(0, Math.round(min))} min` : `${Math.floor(min / 60)} h${Math.round(min % 60) ? ` ${Math.round(min % 60)} min` : ""}`);

// Reading time, in the reader's bar: a clock and today's minutes (apart from how much of the paper you've read, which
// sits beside it as "% read"). Open it for today against your goal, your streak, this paper and all your reading.
export function todayRing(s, paperMinutes = 0) {
  if (!s || s.kind === "papers") return ""; // a goal of papers counts no time: no clock in the bar
  const row = (label, value, extra = "") => `<div class="bar-time-row"><span>${label}</span><strong class="num">${value}</strong>${extra}</div>`;
  return `<details class="menu bar-time${s.met_today ? " is-met" : ""}">
    <summary class="bar-time-btn" title="Reading time" aria-label="Reading time: ${s.today} minutes today">${icon("clock", 15)}<span class="num">${spoken(s.today)}</span></summary>
    <div class="menu-list sheet bar-time-list">
      <p class="bar-time-head">Reading time</p>
      ${row("Today", s.goal ? `${s.today} of ${s.goal} min` : spoken(s.today), s.goal ? ring(s.today, s.goal, 18, 3) : "")}
      ${s.goal ? row("Days in a row", s.streak ? `${s.streak}` : "0", s.streak ? icon("flame", 14) : "") : ""}
      ${row("This paper", spoken(paperMinutes))}
      ${row("All your reading", spoken(s.total || 0))}
      <p class="bar-time-note">Only time you're really reading counts.</p>
    </div></details>`;
}
