"""Figures brought to life: the AI first says whether a live version is worth it; it's built only then, or when the
reader asks anyway; the work goes on in the background and is kept."""
import time

import pytest

from papers import figures, live_figures
from papers.agent import loop as agent
from papers.ai import capabilities, providers

PAGE = "<div id='app'><svg viewBox='0 0 100 100'><rect width='40' height='20'/></svg></div>" + "<p>part</p>" * 30


@pytest.fixture
def paper(client, monkeypatch):
    monkeypatch.setenv("PAPERS_LIVE_FIGURES", "on")  # in beta: off unless turned on
    p = client.post("/api/papers", json={"title": "Attention", "text": "Some text."}).json()
    folder = figures.folder(p["id"])
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "figure-1.png").write_bytes(b"png")
    monkeypatch.setattr(providers, "backend", lambda: "api")
    monkeypatch.setattr(providers, "configured", lambda: True)
    monkeypatch.setattr(capabilities, "known", lambda: None)  # nothing found against it: allowed
    return p


def fake_agent(monkeypatch, answers: list[str], looks: bool = True):
    asked = []

    def run(paper, turns, language="", figures=None):
        asked.append(turns[-1]["content"])
        if looks:
            yield agent.Step("1", "look_at_figure", "Looking", "done", summary="Looked at Figure 1")
        yield answers[len(asked) - 1]
    monkeypatch.setattr(agent, "run", run)
    return asked


def wait(client, pid, until=("ready", "not_worth", "failed")):
    for _ in range(200):
        s = client.get(f"/api/papers/{pid}/figures/figure-1/live").json()
        if s["state"] in until:
            return s
        time.sleep(0.02)
    raise AssertionError(f"still {s['state']}")


def test_a_figure_worth_it_is_checked_then_built_and_kept(client, paper, monkeypatch):
    asked = fake_agent(monkeypatch, [
        '```json\n{"worth_it": true, "what_it_shows": "a pipeline", "why": "You can step through it.", "plan": "Step through the stages."}\n```',
        f"```page\n{PAGE}\n```"])
    assert client.get(f"/api/papers/{paper['id']}/figures/figure-1/live").json()["state"] == "none"
    client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={})
    s = wait(client, paper["id"])
    assert s["state"] == "ready" and "<svg" in s["html"] and s["verdict"]["worth_it"]
    assert "Step through the stages." in asked[1]  # the plan goes into the build
    # kept: asking again doesn't ask the AI again
    client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={})
    assert len(asked) == 2 and wait(client, paper["id"])["state"] == "ready"


def test_not_worth_it_waits_for_the_reader_then_builds_anyway(client, paper, monkeypatch):
    asked = fake_agent(monkeypatch, [
        '```json\n{"worth_it": false, "what_it_shows": "a photo of cells", "why": "It is a photograph.", "plan": "Label the cells."}\n```',
        f"```page\n{PAGE}\n```"])
    client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={})
    s = wait(client, paper["id"])
    assert s["state"] == "not_worth" and s["verdict"]["why"] == "It is a photograph." and len(asked) == 1
    client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={"anyway": True})
    assert wait(client, paper["id"])["state"] == "ready" and len(asked) == 2  # not checked twice


def test_an_ai_that_never_looked_fails_in_plain_words(client, paper, monkeypatch):
    fake_agent(monkeypatch, ['```json\n{"worth_it": true}\n```'], looks=False)
    client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={})
    s = wait(client, paper["id"])
    assert s["state"] == "failed" and "didn't look" in s["error"]


def test_a_model_that_cant_see_figures_is_told_why(client, paper, monkeypatch):
    monkeypatch.setattr(providers, "backend", lambda: "codex")
    r = client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={})
    assert r.status_code == 409 and "see figures" in r.json()["detail"]


def test_an_unknown_figure_is_404(client, paper):
    assert client.get(f"/api/papers/{paper['id']}/figures/figure-9/live").status_code == 404


def test_the_prompts_are_for_every_field():
    for word in ("reaction", "pathway", "supply-and-demand", "photograph", "timeline"):
        assert word in live_figures.CHECK
    assert "No green" in live_figures.BUILD and "var(--text)" in live_figures.BUILD
    for kit in ('class="part" data-part', 'class="wire" data-wire', 'id="live"', "liveDemo", "predict", "really computes"):
        assert kit in live_figures.BUILD


def test_scripts_are_checked_for_updates(client):
    """After an update the browser never runs old scripts with new pages (it caught the live figures out once)."""
    assert client.get("/js/components/live-kit.js").headers["cache-control"] == "no-cache"
    assert client.get("/papers/1").headers["cache-control"] == "no-cache"


def test_maps_photos_and_measured_data_are_never_redrawn():
    """A rough outline of a country or a sketched noise curve explains nothing (seen on the LIGO figure)."""
    for rule in ("redraw a map", "plot of measured data", "Leave those panels out"):
        assert rule in live_figures.BUILD
    assert '"focus"' in live_figures.CHECK and "{focus}" in live_figures.BUILD


def test_off_by_default_so_a_release_shows_nothing(client, paper, monkeypatch):
    monkeypatch.delenv("PAPERS_LIVE_FIGURES")
    assert client.get(f"/api/papers/{paper['id']}/figures/figure-1/live").status_code == 404
    assert client.post(f"/api/papers/{paper['id']}/figures/figure-1/live", json={}).status_code == 404
