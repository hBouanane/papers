"""A paper is stored once and can be in several goals: a roadmap shared from one goal and imported into another
points at the same papers, and each goal shows them."""
from papers import db
from papers.store import get_paper


def goal(client, text):
    return client.post("/api/topics", json={"goal": text}).json()["id"]


def in_goal(client, tid):
    return [p["id"] for p in client.get(f"/api/papers?topic_id={tid}").json()]


def test_one_paper_in_two_goals(client):
    a, b = goal(client, "A"), goal(client, "B")
    p = client.post("/api/papers", json={"title": "Shared paper", "topic_id": a}).json()
    r = client.patch(f"/api/papers/{p['id']}", json={"topic_ids": [a, b]}).json()
    assert r["topic_ids"] == [a, b] and r["topic_id"] == a
    assert in_goal(client, a) == in_goal(client, b) == [p["id"]]
    assert len(client.get("/api/papers").json()) == 1  # stored once
    listed = client.get("/api/papers").json()[0]
    assert listed["topic_ids"] == [a, b]
    assert "Shared paper" in client.get(f"/api/bibtex?topic_id={b}").text


def test_choosing_one_goal_moves_it_and_none_takes_it_out(client):
    a, b = goal(client, "A"), goal(client, "B")
    p = client.post("/api/papers", json={"title": "P", "topic_id": a}).json()
    assert client.patch(f"/api/papers/{p['id']}", json={"topic_id": b}).json()["topic_ids"] == [b]
    assert client.patch(f"/api/papers/{p['id']}", json={"topic_id": None}).json()["topic_ids"] == []


def test_deleting_a_goal_keeps_the_paper_in_its_other_goals(client):
    a, b = goal(client, "A"), goal(client, "B")
    p = client.post("/api/papers", json={"title": "P", "topic_id": a}).json()
    client.patch(f"/api/papers/{p['id']}", json={"topic_ids": [a, b]})
    client.delete(f"/api/topics/{a}")
    after = client.get(f"/api/papers/{p['id']}").json()
    assert (after["topic_ids"], after["topic_id"]) == ([b], b)


def test_an_imported_roadmap_shares_the_papers_you_already_have(client, monkeypatch):
    from papers import roadmap
    monkeypatch.setattr(roadmap, "fetch_pdfs", lambda ids: None)
    mine = goal(client, "Attention")
    p = client.post("/api/papers", json={"title": "Attention Is All You Need", "external_id": "arXiv:1706.03762",
                                         "topic_id": mine}).json()
    item = {"title": p["title"], "external_id": "arXiv:1706.03762"}
    client.put(f"/api/topics/{mine}/roadmap", json={"stages": [{"title": "Basics", "items": [item]}]})
    page = client.get(f"/api/topics/{mine}/roadmap/share").text
    new = client.post("/api/roadmaps/import", files={"file": ("r.html", page.encode(), "text/html")}).json()["topic_id"]
    assert in_goal(client, new) == [p["id"]] and in_goal(client, mine) == [p["id"]]  # the same paper in both
    assert len(client.get("/api/papers").json()) == 1


def test_a_library_from_before_keeps_each_papers_goal(client):
    a = goal(client, "A")
    p = client.post("/api/papers", json={"title": "Old paper"}).json()
    with db.connect() as conn:  # as an older Papers left it: the goal only on the paper
        conn.execute("update papers set topic_id = ? where id = ?", (a, p["id"]))
        conn.execute("delete from paper_goals")
    db.init()
    assert get_paper(p["id"])["topic_ids"] == [a]


def test_a_roadmap_imported_before_gets_its_papers(client):
    """Imported when a paper could be in one goal only: on the next start, its papers are in its goal too."""
    import json
    a, b = goal(client, "A"), goal(client, "B (imported)")
    p = client.post("/api/papers", json={"title": "P", "topic_id": a}).json()
    with db.connect() as conn:
        conn.execute("insert or replace into settings (key, value) values (?, ?)", (f"roadmap:{b}", json.dumps(
            {"goal": "B", "shared_by": "Sam", "stages": [{"title": "S", "items": [{"title": "P", "paper_id": p["id"]}]}], "others": []})))
        conn.execute("delete from settings where key = 'imported_roadmaps_linked'")
    db.init()
    assert get_paper(p["id"])["topic_ids"] == [a, b]


def test_adding_papers_you_have_to_a_goal_and_taking_one_out(client):
    a, b = goal(client, "A"), goal(client, "B")
    p1 = client.post("/api/papers", json={"title": "One", "topic_id": a}).json()
    p2 = client.post("/api/papers", json={"title": "Two"}).json()
    assert client.post(f"/api/topics/{b}/papers", json={"paper_ids": [p1["id"], p2["id"]]}).json() == {"added": 2}
    assert sorted(in_goal(client, b)) == sorted([p1["id"], p2["id"]]) and in_goal(client, a) == [p1["id"]]
    assert client.delete(f"/api/topics/{b}/papers/{p1['id']}").status_code == 204
    assert in_goal(client, b) == [p2["id"]] and get_paper(p1["id"])["topic_ids"] == [a]
    assert client.post(f"/api/topics/{b}/papers", json={"paper_ids": [999]}).status_code == 404
