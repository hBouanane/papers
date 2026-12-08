"""What the AI makes for each paper, and when: per part, automatic, when asked, or hidden; a part turned on later is
made for an older paper when that paper is opened, not for the whole library at once."""

from papers import ai, ingest, llm
from papers.ai import providers


def setup_ai(monkeypatch, calls):
    monkeypatch.setattr(providers, "configured", lambda: True)
    monkeypatch.setattr(llm, "skim", lambda p, goal="": calls.append("skim") or {"tldr": "short"})
    monkeypatch.setattr(llm, "glossary", lambda p, language="": calls.append("glossary") or [{"term": "x", "meaning": "y"}])
    monkeypatch.setattr(llm, "quiz", lambda p: calls.append("quiz") or [])
    monkeypatch.setattr(ingest, "find_references", lambda p: calls.append("refs") or [])
    monkeypatch.setattr(ai, "configured", lambda: True)


def paper(client):
    p = client.post("/api/papers", json={"title": "A paper"}).json()
    from papers.store import update_paper
    update_paper(p["id"], text="Some text about residual networks. " * 20)
    return p["id"]


def test_the_defaults_and_saving_a_choice(client):
    parts = {x["id"]: x["mode"] for x in client.get("/api/settings").json()["parts"]}
    assert parts == {"skim": "auto", "glossary": "auto", "quiz": "auto", "refs": "auto", "guide": "ask"}
    saved = client.put("/api/settings/parts", json={"parts": {"glossary": "hidden", "quiz": "ask", "nonsense": "auto", "refs": "maybe"}}).json()
    modes = {x["id"]: x["mode"] for x in saved["parts"]}
    assert modes["glossary"] == "hidden" and modes["quiz"] == "ask" and modes["refs"] == "auto" and "nonsense" not in modes


def test_only_automatic_parts_are_made_and_one_asked_for_is_made_alone(client, monkeypatch):
    calls = []
    setup_ai(monkeypatch, calls)
    client.put("/api/settings/parts", json={"parts": {"glossary": "ask", "quiz": "hidden"}})
    pid = paper(client)
    ingest.prepare_paper(pid)
    assert calls == ["skim", "refs"]
    calls.clear()
    client.post(f"/api/papers/{pid}/prepare", json={"only": ["glossary"]})  # its button on the paper's page
    assert calls == ["glossary"]


def test_a_part_turned_on_later_is_made_when_an_older_paper_is_opened(client, monkeypatch):
    monkeypatch.setenv("PAPERS_PREPARE_ON_OPEN", "on")
    calls = []
    setup_ai(monkeypatch, calls)
    client.put("/api/settings/parts", json={"parts": {"glossary": "ask", "quiz": "ask", "refs": "ask"}})
    old, other = paper(client), paper(client)
    ingest.prepare_paper(old)
    ingest.prepare_paper(other)
    assert calls == ["skim", "skim"]
    calls.clear()
    client.put("/api/settings/parts", json={"parts": {"glossary": "auto"}})
    assert calls == []  # nothing happens to the whole library at once
    client.get(f"/api/papers/{old}")  # opening one paper makes it for that paper
    assert calls == ["glossary"]
    assert client.get(f"/api/papers/{old}").json()["glossary"][0]["term"] == "x"
    client.get(f"/api/papers/{old}")
    assert calls == ["glossary"]  # once
