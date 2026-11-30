"""Roadmaps you design and share: edit a roadmap (or start one empty), add papers from your library or a link, share
it as one file (a page anyone can read, with the roadmap inside), and import someone's file as a new goal."""
from papers import roadmap_share, scholar

PAPER = {"external_id": "arXiv:1706.03762", "title": "Attention Is All You Need", "authors": "Ashish Vaswani, Noam Shazeer",
         "year": 2017, "abstract": "abs", "url": "https://arxiv.org/abs/1706.03762", "pdf_url": "https://arxiv.org/pdf/1706.03762"}


def goal(client, text="Learn transformers"):
    return client.post("/api/topics", json={"goal": text}).json()["id"]


def test_a_roadmap_can_be_designed_from_empty(client):
    tid = goal(client)
    mine = client.post("/api/papers", json={"title": "My own notes paper"}).json()
    item = client.post("/api/roadmap-paper", json={"paper_id": mine["id"]}).json()
    plan = client.put(f"/api/topics/{tid}/roadmap", json={"intro": "Start simple.", "stages": [
        {"title": "Basics", "why": "First", "items": [{**PAPER, "reason": "The classic", "minutes": 999}, item]},
        {"title": "", "items": [PAPER]}]}).json()  # the same paper twice: kept once
    assert plan["intro"] == "Start simple." and [s["title"] for s in plan["stages"]] == ["Basics", "Stage 2"]
    first = plan["stages"][0]["items"]
    assert [i["title"] for i in first] == ["Attention Is All You Need", "My own notes paper"]
    assert first[0]["minutes"] == 240 and first[1]["paper_id"] == mine["id"] and plan["stages"][1]["items"] == []
    assert client.get(f"/api/topics/{tid}/roadmap").json()["stages"][0]["title"] == "Basics"


def test_a_paper_from_a_link(client, monkeypatch):
    monkeypatch.setattr(scholar, "lookup", lambda ident: dict(PAPER) if ident == "arXiv:1706.03762" else None)
    assert client.post("/api/roadmap-paper", json={"link": "https://arxiv.org/abs/1706.03762"}).json()["title"] == PAPER["title"]
    r = client.post("/api/roadmap-paper", json={"link": "hello"})
    assert r.status_code == 400 and "arXiv" in r.json()["detail"]


def test_sharing_gives_one_page_with_the_roadmap_inside_and_nothing_private(client):
    tid = goal(client, "Comprendre l'attention")  # any language, in the page and the file's name
    mine = client.post("/api/papers", json={"title": "Attention Is All You Need", "external_id": "arXiv:1706.03762"}).json()
    client.put("/api/settings", json={"name": "Sam"})
    client.put(f"/api/topics/{tid}/roadmap", json={"stages": [{"title": "Basics", "items": [{**PAPER, "reason": "Start <here>"}]}]})
    r = client.get(f"/api/topics/{tid}/roadmap/share")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    page = r.text
    assert "Comprendre l&#x27;attention" in page and "Start &lt;here&gt;" in page and "Shared by Sam" in page
    data = roadmap_share.read(page)
    item = data["stages"][0]["items"][0]
    assert data["goal"] == "Comprendre l'attention" and item["reason"] == "Start <here>"
    assert "paper_id" not in page and str(mine["id"]) not in str(item.get("paper_id", ""))


def test_importing_a_shared_roadmap_sets_up_the_goal_with_its_papers(client, monkeypatch):
    from papers import roadmap
    monkeypatch.setattr(roadmap, "fetch_pdfs", lambda ids: None)  # no downloads in tests
    tid = goal(client)
    client.put(f"/api/topics/{tid}/roadmap", json={"intro": "Path", "stages": [{"title": "Basics", "items": [PAPER]}]})
    page = client.get(f"/api/topics/{tid}/roadmap/share").text
    r = client.post("/api/roadmaps/import", files={"file": ("roadmap.html", page.encode(), "text/html")}).json()
    plan = client.get(f"/api/topics/{r['topic_id']}/roadmap").json()
    assert r["goal"] == "Learn transformers" and plan["intro"] == "Path" and (r["papers"], r["added"]) == (1, 1)
    pid = plan["stages"][0]["items"][0]["paper_id"]
    assert pid and client.get(f"/api/papers/{pid}").json()["topic_id"] == r["topic_id"]  # the goal is set up, papers in it


def test_the_json_imports_too_and_junk_is_refused(client, monkeypatch):
    from papers import roadmap
    monkeypatch.setattr(roadmap, "fetch_pdfs", lambda ids: None)
    tid = goal(client)
    client.put(f"/api/topics/{tid}/roadmap", json={"stages": [{"title": "Basics", "items": [PAPER]}]})
    data = client.get(f"/api/topics/{tid}/roadmap/share?format=json").content
    assert client.post("/api/roadmaps/import", files={"file": ("r.json", data, "application/json")}).status_code == 200
    bad = client.post("/api/roadmaps/import", files={"file": ("x.html", b"<html>hello</html>", "text/html")})
    assert bad.status_code == 400 and "isn't a roadmap" in bad.json()["detail"]


def test_an_empty_roadmap_cant_be_shared(client):
    tid = goal(client)
    client.put(f"/api/topics/{tid}/roadmap", json={"stages": [{"title": "Basics", "items": []}]})
    assert client.get(f"/api/topics/{tid}/roadmap/share").status_code == 400
