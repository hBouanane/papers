"""A daily reading goal, and streaks: how many days in a row you reached it.

Reading time is what the reader counts as real reading (tracker.js): the page visible, you there (you touched it in
the last two minutes), not skimming, not racing through it. The reader sends it with each progress save; it's added
up per day (reading_days). Your goal (setting daily_goal, in minutes; 0 turns it off) is met on a day when that day's
reading reaches it. Today not met yet doesn't break the streak: it's still yours to keep until the day ends.
"""
from datetime import date, timedelta

from papers import db

DEFAULT_GOAL = 20  # minutes a day
GOALS = [0, 10, 15, 20, 30, 45, 60]


def goal() -> int:
    raw = db.setting("daily_goal")
    try:
        return max(0, int(raw)) if raw not in (None, "") else DEFAULT_GOAL
    except ValueError:
        return DEFAULT_GOAL


def record(seconds: int, slices: int = 0, day: date | None = None) -> None:
    """Add reading time (and the slices newly read) to a day, today by default."""
    seconds = max(0, min(int(seconds or 0), 600))  # one save never counts more than ten minutes
    if not seconds and not slices:
        return
    with db.connect() as conn:
        conn.execute("insert into reading_days (day, seconds, slices) values (?, ?, ?) on conflict(day) do update set"
                     " seconds = seconds + excluded.seconds, slices = slices + excluded.slices",
                     ((day or date.today()).isoformat(), seconds, slices))


def summary(today: date | None = None) -> dict:
    """Your goal, today's reading, the streak (and your best), and the last seven days."""
    today = today or date.today()
    target = goal()
    with db.connect() as conn:
        days = {r["day"]: r["seconds"] for r in conn.execute("select day, seconds from reading_days")}
    minutes = lambda d: round(days.get(d.isoformat(), 0) / 60)  # noqa: E731
    met = lambda d: bool(target) and days.get(d.isoformat(), 0) >= target * 60  # noqa: E731
    streak, d = 0, today if met(today) else today - timedelta(days=1)
    while met(d):
        streak += 1
        d -= timedelta(days=1)
    best, run, previous = 0, 0, None
    for day in sorted(days):
        current = date.fromisoformat(day)
        if met(current):
            run = run + 1 if previous and current - previous == timedelta(days=1) else 1
            previous = current
            best = max(best, run)
    week = [{"day": (today - timedelta(days=i)).isoformat(), "minutes": minutes(today - timedelta(days=i)),
             "met": met(today - timedelta(days=i))} for i in range(6, -1, -1)]
    return {"goal": target, "today": minutes(today), "met_today": met(today), "streak": streak, "best": max(best, streak),
            "week": week, "goals": GOALS, "total": round(sum(days.values()) / 60)}  # total: minutes read, all days
