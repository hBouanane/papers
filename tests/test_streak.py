"""A daily reading goal and streaks: real reading time adds up per day; a day counts when it reaches the goal; today
not reached yet doesn't break the streak."""
from datetime import date, timedelta

from papers import streak


def test_reading_time_adds_up_and_counts_toward_today(client):
    p = client.post("/api/papers", json={"title": "P", "text": "Some text."}).json()
    client.put(f"/api/papers/{p['id']}/progress", json={"position": 0.1, "slices": [1, 2], "seconds": 300})
    client.put(f"/api/papers/{p['id']}/progress", json={"position": 0.2, "slices": [], "seconds": 600})
    s = client.get("/api/streak").json()
    assert (s["goal"], s["today"], s["met_today"], s["streak"]) == (20, 15, False, 0)
    client.put(f"/api/papers/{p['id']}/progress", json={"position": 0.2, "slices": [], "seconds": 5000})  # capped at 10 min
    s = client.get("/api/streak").json()
    assert s["today"] == 25 and s["met_today"] and s["streak"] == 1


def test_skimming_doesnt_count(client):
    p = client.post("/api/papers", json={"title": "P", "text": "Some text."}).json()
    client.put(f"/api/papers/{p['id']}/progress", json={"position": 0.1, "mode": "skim", "seconds": 600})
    assert client.get("/api/streak").json()["today"] == 0


def test_streaks_count_days_in_a_row_and_today_can_still_come(client):
    today = date(2026, 12, 10)
    for back in (1, 2, 3, 5, 6):  # yesterday and the two days before; a gap; two more
        streak.record(600, day=today - timedelta(days=back))
        streak.record(600, day=today - timedelta(days=back))
    s = streak.summary(today)
    assert s["streak"] == 3 and s["best"] == 3 and not s["met_today"]  # today isn't over: the streak holds
    assert [d["met"] for d in s["week"]] == [True, True, False, True, True, True, False]  # six days ago ... today
    assert s["week"][-1]["day"] == "2026-12-10"
    streak.record(600, day=today)
    streak.record(600, day=today)
    assert streak.summary(today)["streak"] == 4
    assert streak.summary(today + timedelta(days=2))["streak"] == 0  # a whole day missed: it starts again


def test_the_goal_can_be_changed_or_turned_off(client):
    assert client.put("/api/streak/goal", json={"minutes": 10}).json()["goal"] == 10
    assert client.get("/api/settings").json()["daily_goal"] == 10
    s = client.put("/api/streak/goal", json={"minutes": 0}).json()
    assert s["goal"] == 0 and s["streak"] == 0
    assert client.put("/api/streak/goal", json={"minutes": 7}).status_code == 400


def test_each_paper_keeps_its_reading_time_and_the_total_adds_up(client):
    a = client.post("/api/papers", json={"title": "A", "text": "Some text."}).json()
    b = client.post("/api/papers", json={"title": "B", "text": "Some text."}).json()
    client.put(f"/api/papers/{a['id']}/progress", json={"position": 0.1, "slices": [1], "seconds": 300})
    client.put(f"/api/papers/{a['id']}/progress", json={"position": 0.2, "slices": [], "seconds": 5000})  # capped at 10 min
    client.put(f"/api/papers/{b['id']}/progress", json={"position": 0.1, "slices": [], "seconds": 120})
    assert client.get(f"/api/papers/{a['id']}").json()["read_seconds"] == 900
    assert client.get(f"/api/papers/{b['id']}").json()["read_seconds"] == 120
    assert client.get("/api/streak").json()["total"] == 17  # minutes, every day and paper together


def test_a_goal_of_papers_counts_the_papers_finished_each_day(client):
    client.put("/api/streak/goal", json={"kind": "papers", "papers": 2})
    a = client.post("/api/papers", json={"title": "A", "text": "Some text."}).json()
    b = client.post("/api/papers", json={"title": "B", "text": "Some text."}).json()
    client.put(f"/api/papers/{a['id']}/progress", json={"position": 0.1, "slices": [1], "seconds": 600})  # time doesn't count
    s = client.get("/api/streak").json()
    assert (s["kind"], s["unit"], s["goal"], s["today"], s["met_today"]) == ("papers", "papers", 2, 0, False)
    client.post(f"/api/papers/{a['id']}/finish")
    client.post(f"/api/papers/{a['id']}/finish")  # finishing it again doesn't count twice
    assert client.get("/api/streak").json()["today"] == 1
    client.post(f"/api/papers/{b['id']}/finish")
    s = client.get("/api/streak").json()
    assert s["today"] == 2 and s["met_today"] and s["streak"] == 1
    assert client.put("/api/streak/goal", json={"kind": "pages"}).status_code == 400
