"""A goal's reading roadmap: searched papers ordered into stages by the AI, chosen ones added to the goal."""
import pytest

from papers import llm, roadmap, scholar, websearch


def pick(number, reason="", minutes=20, learn=(), essential=False):
    return roadmap.Pick(number=number, reason=reason, minutes=minutes, learn=list(learn), essential=essential)


def stage(title, papers, why="", concepts=(), practice=""):
    return roadmap.Stage(title=title, why=why, papers=papers, concepts=list(concepts), practice=practice)


def plan_of(stages, intro="", shortlist=(), advice="", resources=()):
    return roadmap.Plan(intro=intro, stages=stages, shortlist=list(shortlist), advice=advice, resources=list(resources))


def found(n):
    return [{"external_id": f"s2-{i}", "title": f"Paper {i}", "authors": "A. Author", "year": 2020 + i,
             "abstract": "About it.", "url": "", "pdf_url": f"https://example.org/{i}.pdf" if i % 2 else "",
             "citations": 100 * i} for i in range(1, n + 1)]


@pytest.fixture
def goal(client, monkeypatch):
    monkeypatch.setattr(llm, "search_queries", lambda goal: ["dense retrieval"])
    monkeypatch.setattr(scholar, "search", lambda q, limit=10: found(5))
    return client.post("/api/topics", json={"goal": "Understand dense retrieval"}).json()["id"]


def test_the_ai_orders_papers_into_stages(client, goal, monkeypatch):
    plan = plan_of(intro="Start broad, then go deep.", stages=[
        stage("The basics", [pick(3, "A survey.", 40)], why="First"),
        stage("Core", [pick(1, "The method.", 30), pick(99, "not a candidate", 1)], why="Then"),
    ])
    monkeypatch.setattr(roadmap, "plan_with_ai", lambda goal, found, sketch=None, web=None: plan)
    r = client.post(f"/api/topics/{goal}/roadmap").json()
    assert [s["title"] for s in r["stages"]] == ["The basics", "Core"]
    assert [i["title"] for i in r["stages"][1]["items"]] == ["Paper 1"]  # number 99 is dropped
    assert {p["title"] for p in r["others"]} == {"Paper 2", "Paper 4", "Paper 5"}
    assert client.get(f"/api/topics/{goal}/roadmap").json()["intro"] == "Start broad, then go deep."


def test_without_an_ai_the_most_cited_are_suggested(client, goal, monkeypatch):
    def no_ai(goal, found, sketch=None, web=None):
        raise llm.AIError("no model")
    monkeypatch.setattr(roadmap, "plan_with_ai", no_ai)
    r = client.post(f"/api/topics/{goal}/roadmap").json()
    assert r["by_ai"] is False and r["stages"][0]["items"][0]["title"] == "Paper 5"


def test_adding_puts_papers_in_the_goal_and_fetches_their_pdfs(client, goal, monkeypatch):
    monkeypatch.setattr(roadmap, "plan_with_ai", lambda goal, found, sketch=None, web=None: plan_of([stage("All", [pick(1), pick(2)])]))
    fetched = []
    monkeypatch.setattr(scholar, "fetch_pdf", lambda url: fetched.append(url) or b"not a pdf")
    client.post(f"/api/topics/{goal}/roadmap")
    fetched.clear()  # (the covers' copies, fetched once the roadmap is made)
    r = client.post(f"/api/topics/{goal}/roadmap/add", json={"papers": ["s2-1", "s2-2"]}).json()
    assert r["added"] == 2
    papers = client.get(f"/api/papers?topic_id={goal}").json()
    assert {p["title"] for p in papers} == {"Paper 1", "Paper 2"}
    assert fetched == ["https://example.org/1.pdf"]  # only Paper 1 has a free PDF
    assert all(i["paper_id"] for i in r["stages"][0]["items"])
    # Adding again doesn't make copies.
    assert client.post(f"/api/topics/{goal}/roadmap/add", json={"papers": ["s2-1"]}).json()["added"] == 0


def test_a_goal_can_be_renamed_and_removed_keeping_its_papers(client):
    g = client.post("/api/topics", json={"goal": "Old words"}).json()
    p = client.post("/api/papers", json={"title": "P", "topic_id": g["id"]}).json()
    assert client.patch(f"/api/topics/{g['id']}", json={"goal": " New words "}).json()["goal"] == "New words"
    assert client.patch(f"/api/topics/{g['id']}", json={"goal": "  "}).status_code == 400
    assert client.delete(f"/api/topics/{g['id']}").json() == {"papers_kept": 1}
    assert client.get(f"/api/papers/{p['id']}").json()["topic_id"] is None
    assert client.get("/api/topics").json() == []
    assert client.delete(f"/api/topics/{g['id']}").status_code == 404


def test_the_classics_are_looked_up_by_title_and_come_first(monkeypatch):
    classic = {"external_id": "arXiv:1706.03762", "title": "Attention Is All You Need", "authors": "", "year": 2017,
               "abstract": "", "url": "", "pdf_url": ""}
    sketch = roadmap.Outline(focus="How attention works.", stages=[roadmap.OutlineStage(
        title="Foundations", question="What is attention?", queries=["attention mechanism"],
        papers=[roadmap.OutlinePaper(title="Attention Is All You Need", year=2017),
                roadmap.OutlinePaper(title="A Paper Nobody Wrote", year=2020)])])
    monkeypatch.setattr(roadmap, "outline", lambda goal, web=None: sketch)
    monkeypatch.setattr(scholar, "search", lambda q, limit=10: found(3))  # the keyword search misses the classic
    monkeypatch.setattr(scholar, "search_arxiv", lambda q, limit=10, title=False: [classic] if "All You Need" in q else [])
    got, outline = roadmap.candidates("attention micanism")
    assert outline is sketch
    assert got[0]["title"] == "Attention Is All You Need" and got[0]["landmark"] is True
    assert [p["title"] for p in got[1:]] == ["Paper 1", "Paper 2", "Paper 3"]  # the made-up title is dropped


def test_a_roadmap_says_what_each_paper_teaches_and_what_to_read_first(client, goal, monkeypatch):
    plan = plan_of(intro="Two steps.", advice="Start with the survey.", shortlist=[3, 99, 1, 3], stages=[
        stage("Foundations", [pick(3, "The survey.", learn=["What experts are", " ", "Gating"], essential=True)],
              concepts=["Expert layers", "Top-k"], practice="Build a two-expert layer."),
        stage("Routing", [pick(1, "The method.", learn=["Top-1 routing"])]),
    ])
    monkeypatch.setattr(roadmap, "plan_with_ai", lambda goal, found, sketch=None, web=None: plan)
    r = client.post(f"/api/topics/{goal}/roadmap").json()
    first = r["stages"][0]
    assert first["concepts"] == ["Expert layers", "Top-k"] and first["practice"] == "Build a two-expert layer."
    assert first["items"][0]["learn"] == ["What experts are", "Gating"] and first["items"][0]["essential"] is True
    assert r["shortlist"] == ["s2-3", "s2-1"]  # by key, in order, once each, only papers in the roadmap
    assert r["advice"] == "Start with the survey."
    # Editing the roadmap on the page keeps all of it.
    edited = client.put(f"/api/topics/{goal}/roadmap", json={"intro": "Mine.", "stages": r["stages"]}).json()
    assert edited["stages"][0]["practice"] == "Build a two-expert layer." and edited["stages"][0]["items"][0]["learn"]
    assert edited["shortlist"] == ["s2-3", "s2-1"] and edited["advice"] == "Start with the survey."


def test_a_cover_is_drawn_only_from_a_roadmap_paper_on_the_internet(client, goal, monkeypatch):
    monkeypatch.setattr(roadmap, "plan_with_ai", lambda goal, found, sketch=None, web=None: plan_of([stage("All", [pick(1), pick(2)])]))
    client.post(f"/api/topics/{goal}/roadmap")
    assert client.get(f"/api/topics/{goal}/roadmap/pdf", params={"key": "s2-2"}).status_code == 404  # no free PDF
    assert client.get(f"/api/topics/{goal}/roadmap/pdf", params={"key": "nope"}).status_code == 404
    monkeypatch.setattr(websearch, "public", lambda url: False)
    fetched = []
    monkeypatch.setattr(scholar, "fetch_pdf", lambda url: fetched.append(url) or b"%PDF-1.4")
    assert client.get(f"/api/topics/{goal}/roadmap/pdf", params={"key": "s2-1"}).status_code == 502
    assert not fetched  # a link to this computer or the local network is never fetched
    assert not websearch.public("http://127.0.0.1:8000/a.pdf") and not websearch.public("file:///etc/passwd")
