"""The notes editor's server side: comments kept with a paper, and Papers writing in the notes (streamed)."""
import json

from papers import llm


def make(client):
    return client.post("/api/papers", json={"title": "A paper"}).json()


def lines(r):
    return [json.loads(line) for line in r.text.splitlines() if line.strip()]


def test_comments_are_kept_with_the_paper(client):
    p = make(client)
    assert client.get(f"/api/papers/{p['id']}/notes-comments").json() == {"comments": []}
    thread = [{"id": "c1", "quote": "residual", "at": 1, "items": [{"who": "you", "text": "Same as highway nets?", "at": 2}]}]
    assert client.put(f"/api/papers/{p['id']}/notes-comments", json={"comments": thread}).json() == {"ok": True}
    assert client.get(f"/api/papers/{p['id']}/notes-comments").json() == {"comments": thread}
    assert client.get("/api/papers/999/notes-comments").status_code == 404


def test_papers_writes_in_the_notes_as_it_goes(client, monkeypatch):
    seen = {}

    def fake(paper, action, instruction="", notes="", selection="", language=""):
        seen.update(action=action, instruction=instruction, notes=notes, selection=selection, title=paper["title"])
        yield "## Summary\n\n"
        yield "Shortcuts let layers learn the change [p. 2]."

    monkeypatch.setattr(llm, "notes_stream", fake)
    p = make(client)
    r = client.post(f"/api/papers/{p['id']}/notes-ai", json={"action": "write", "instruction": "Summarize it", "notes": "# My notes"})
    out = lines(r)
    assert "".join(x.get("text", "") for x in out) == "## Summary\n\nShortcuts let layers learn the change [p. 2]."
    assert out[-1] == {"done": True}
    assert seen == {"action": "write", "instruction": "Summarize it", "notes": "# My notes", "selection": "", "title": "A paper"}


def test_a_change_needs_something_to_work_on(client):
    p = make(client)
    assert client.post(f"/api/papers/{p['id']}/notes-ai", json={"action": "improve"}).status_code == 422
    assert client.post(f"/api/papers/{p['id']}/notes-ai", json={"action": "dance", "instruction": "x"}).status_code == 422


def test_a_failing_model_says_so_in_the_stream(client, monkeypatch):
    def broken(*a, **kw):
        raise llm.AIError("No AI is set up")
        yield  # pragma: no cover

    monkeypatch.setattr(llm, "notes_stream", broken)
    p = make(client)
    out = lines(client.post(f"/api/papers/{p['id']}/notes-ai", json={"action": "shorten", "selection": "A long part."}))
    assert out == [{"error": "No AI is set up"}]


def test_the_notes_prompt_has_every_task():
    for action in ("write", "improve", "shorten", "explain", "table", "chart", "diagram", "fill", "change", "comment"):
        assert action in llm.NOTES_TASKS
        llm.NOTES_TASKS[action].format(instruction="x", selection="y")  # every placeholder is filled


def test_a_request_to_papers_changes_the_part_as_asked(client, monkeypatch):
    p = make(client)
    seen = {}

    def fake(paper, action, instruction="", notes="", selection="", language=""):
        seen.update(action=action, instruction=instruction, selection=selection)
        return iter(["Shorter."])

    monkeypatch.setattr(llm, "notes_stream", fake)
    r = client.post(f"/api/papers/{p['id']}/notes-ai", json={"action": "change", "instruction": "Add the numbers", "selection": "Plain nets get worse."})
    assert r.status_code == 200
    assert "".join(x.get("text", "") for x in lines(r)) == "Shorter."
    assert seen == {"action": "change", "instruction": "Add the numbers", "selection": "Plain nets get worse."}
    assert "<ask>" in llm.NOTES_TASKS["change"]
