"""Work that goes on without the page: the in-depth guide is written on the server (it doesn't stop when the page is
left, and a failed one leaves no conversation behind); figures are found ahead of time, the most wanted first; and
a paper's preparation says what went wrong instead of loading forever."""
import json
import threading
import time

from papers import figure_queue, figures, ingest, llm
from papers.ai import providers
from papers.chat import jobs, store
from papers.store import get_paper, update_paper


def make(client, **more):
    return client.post("/api/papers", json={"title": "Attention", "abstract": "transformers", "text": "Some text.", **more}).json()


def events(response) -> list[dict]:
    return [json.loads(x) for x in response.text.splitlines() if x.strip()]


def wait_done(paper_id: int, seconds: float = 10) -> jobs.Job:
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        job = jobs.last(paper_id)
        if job and job.done:
            return job
        time.sleep(0.05)
    raise AssertionError("the guide job didn't finish")


def test_the_guide_goes_on_after_the_page_stops_following(client, monkeypatch):
    go_on = threading.Event()

    def stream(paper, turns, language="", figures=None):
        yield "## The paper in brief\nIt"
        go_on.wait(5)  # the page has left by now
        yield " teaches attention."
    monkeypatch.setattr(llm, "conversation_stream", stream)
    monkeypatch.setattr(providers, "backend", lambda: "codex")  # no tools: written the Quick way
    p = make(client)
    job = jobs.start_guide(get_paper(p["id"]), "Write it.", depth="quick")
    follower = job.follow(idle=0.05)
    assert json.loads(next(follower))["type"] == "conversation"
    follower.close()  # the page left
    assert client.get(f"/api/papers/{p['id']}/guide/status").json()["writing"] is True
    go_on.set()
    job = wait_done(p["id"])
    guides = client.get(f"/api/papers/{p['id']}/guides").json()
    assert [g["id"] for g in guides] == [job.message_id]
    saved = client.get(f"/api/papers/{p['id']}/messages/{job.message_id}").json()
    assert saved["content"] == "## The paper in brief\nIt teaches attention."


def test_following_a_guide_replays_it_from_the_start(client, monkeypatch):
    monkeypatch.setattr(llm, "conversation_stream", lambda paper, turns, language="", figures=None: iter(["## A\nDone."]))
    monkeypatch.setattr(providers, "backend", lambda: "codex")
    p = make(client)
    lines = events(client.post(f"/api/papers/{p['id']}/guide", json={"depth": "quick"}))
    assert lines[0]["type"] == "conversation" and lines[-1]["type"] == "done"
    assert client.get(f"/api/papers/{p['id']}/guide/live").status_code == 404  # nothing being written now


def test_a_failed_guide_leaves_only_its_error(client, monkeypatch):
    def broken(paper, turns, language="", figures=None):
        raise llm.AIError("The AI service is overloaded right now.")
        yield  # a generator
    monkeypatch.setattr(llm, "conversation_stream", broken)
    monkeypatch.setattr(providers, "backend", lambda: "codex")
    p = make(client)
    lines = events(client.post(f"/api/papers/{p['id']}/guide", json={"depth": "quick"}))
    assert lines[-1]["type"] == "error"
    job = wait_done(p["id"])
    assert store.list_for(p["id"]) == [] and job.error  # no conversation left behind
    status = client.get(f"/api/papers/{p['id']}/guide/status").json()
    assert status["writing"] is False and status["last"]["error"]


def test_guides_that_never_finished_are_cleared_on_start(client):
    p = make(client)
    c = store.create(p["id"])
    store.add_message(c["id"], "user", kind="guide", content="Write it.")
    ok = store.create(p["id"])
    store.add_message(ok["id"], "user", kind="ask", content="Hi")
    assert jobs.drop_failed_guides() == 1
    assert [x["id"] for x in store.list_for(p["id"])] == [ok["id"]]


def test_figures_are_found_the_most_wanted_first(monkeypatch):
    found = []
    monkeypatch.delenv("PAPERS_BACKGROUND_FIGURES", raising=False)
    monkeypatch.setattr(figures, "known", lambda pid: [])
    monkeypatch.setattr(figure_queue.db, "pdf_path", lambda pid: type("P", (), {"exists": lambda self: True})())
    monkeypatch.setattr(figure_queue, "_start", lambda: None)  # no thread: the order is checked by hand
    monkeypatch.setattr(figure_queue, "_heap", [])
    monkeypatch.setattr(figure_queue, "_best", {})
    figure_queue.want(1, figure_queue.BACKLOG)
    figure_queue.want(2, figure_queue.NEW)
    figure_queue.want(1, figure_queue.OPEN)  # opened: jumps ahead
    import heapq
    while figure_queue._heap:
        priority, _, pid = heapq.heappop(figure_queue._heap)
        if figure_queue._best.get(pid) == priority:
            found.append(pid)
            figure_queue._best.pop(pid)
    assert found == [1, 2]


def test_a_paper_that_couldnt_be_prepared_says_why(client, monkeypatch):
    monkeypatch.setattr(providers, "configured", lambda: True)

    def broken(*a, **kw):
        raise llm.AIError("401 Unauthorized: invalid x-api-key")
    for name in ("skim", "glossary", "quiz"):
        monkeypatch.setattr(llm, name, broken)
    monkeypatch.setattr(ingest, "find_references", lambda p: [])
    p = make(client)
    update_paper(p["id"], text="Attention lets every word look at every other word.")
    ingest.prepare_paper(p["id"])
    paper = client.get(f"/api/papers/{p['id']}").json()
    assert paper["preparing"] is False and set(paper["prepare_errors"]) >= {"skim", "glossary"}
    assert "x-api-key" not in paper["prepare_errors"]["skim"]  # in plain words
