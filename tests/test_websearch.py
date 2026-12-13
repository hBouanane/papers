"""Searching the web: subscriptions with their own tools, every other provider with Papers' own (papers/websearch.py)."""
import json

import httpx
import pytest

from papers import roadmap, websearch
from papers.ai import providers, research

BRAVE = {"web": {"results": [
    {"title": "A Survey on <strong>Mixture</strong> of Experts", "url": "https://arxiv.org/abs/2407.06204",
     "description": "The <strong>mixture of experts</strong> &amp; more."},
    {"title": "Mixture of Experts Explained", "url": "https://huggingface.co/blog/moe"},
    {"title": "not a web page", "url": "javascript:alert(1)"}]}}

PAGE = "<html><head><title>MoE Explained</title><script>var x=1</script></head><body><p>Experts &amp; routers.</p></body></html>"


@pytest.fixture
def web(monkeypatch):
    asked = []

    def answer(request: httpx.Request):
        asked.append(str(request.url))
        if request.url.host == "api.search.brave.com":
            assert request.headers["X-Subscription-Token"] == "brave-key"
            return httpx.Response(200, json=BRAVE)
        if request.url.host == "api.tavily.com":
            return httpx.Response(200, json={"results": [{"title": "T", "url": "https://t.org", "content": "c"}]})
        if request.url.path == "/moved":
            return httpx.Response(302, headers={"location": "http://192.168.1.1/admin"})
        return httpx.Response(200, text=PAGE, headers={"content-type": "text/html"})
    monkeypatch.setattr(websearch, "TRANSPORT", httpx.MockTransport(answer))
    monkeypatch.setattr(websearch, "public", lambda url: not ("192.168." in url or "127.0.0.1" in url))
    monkeypatch.setenv("BRAVE_API_KEY", "brave-key")
    return asked


def test_a_search_gives_titles_addresses_and_snippets(web, monkeypatch):
    got = websearch.search("mixture of experts")
    assert got == [{"title": "A Survey on Mixture of Experts", "url": "https://arxiv.org/abs/2407.06204",
                    "snippet": "The mixture of experts & more."},
                   {"title": "Mixture of Experts Explained", "url": "https://huggingface.co/blog/moe", "snippet": ""}]
    monkeypatch.delenv("BRAVE_API_KEY")
    monkeypatch.setenv("TAVILY_API_KEY", "t-key")  # the other service, the same results
    assert websearch.search("moe") == [{"title": "T", "url": "https://t.org", "snippet": "c"}]
    monkeypatch.delenv("TAVILY_API_KEY")
    assert not websearch.available()
    with pytest.raises(websearch.WebError):  # no key: no search
        websearch.search("moe")


def test_a_page_is_read_as_text_and_never_from_the_local_network(web):
    page = websearch.read("https://huggingface.co/blog/moe")
    assert page["title"] == "MoE Explained" and page["text"] == "Experts & routers." and "var x" not in page["text"]
    with pytest.raises(websearch.WebError):
        websearch.read("http://127.0.0.1:8031/api/settings")
    with pytest.raises(websearch.WebError):  # a public page that redirects to a local one
        websearch.read("https://example.org/moved")
    assert not any("192.168" in u or "127.0.0.1" in u for u in web)


def test_other_providers_search_with_papers_own_tools(web, monkeypatch):
    monkeypatch.setattr(providers, "backend", lambda: "openai")
    assert research.can_search()  # a key is saved (here, in the environment)
    monkeypatch.setattr(research.openai_compat, "_ready", lambda: {"name": "Test"})
    replies = iter([
        {"tool_calls": [{"id": "1", "type": "function", "function": {"name": "web_search", "arguments": json.dumps({"query": "moe"})}}]},
        {"tool_calls": [{"id": "2", "type": "function", "function": {"name": "read_page", "arguments": json.dumps({"url": "https://huggingface.co/blog/moe"})}}]},
        {"content": "Start with the survey."},
    ])
    sent = []
    monkeypatch.setattr(research.openai_compat, "send", lambda body: sent.append(body) or {"choices": [{"message": next(replies)}]})
    monkeypatch.setattr(research, "search", research.__dict__["search"])  # (the real one, not the tests' block)
    found = research._openai("What should I read on MoE?")
    assert found.notes == "Start with the survey."
    assert [s.url for s in found.sources] == ["https://arxiv.org/abs/2407.06204", "https://huggingface.co/blog/moe"]  # once each
    assert [t["function"]["name"] for t in sent[0]["tools"]] == ["web_search", "read_page"]
    assert "Experts & routers." in sent[2]["messages"][-1]["content"]  # the page it read went back to it


def test_the_subscriptions_use_their_own_web_tools(monkeypatch):
    from papers.ai import codex
    monkeypatch.setattr(providers, "backend", lambda: "codex")
    monkeypatch.setattr(providers, "codex_binary", lambda: "codex")
    got = {}
    monkeypatch.setattr(codex, "run", lambda prompt, system="", schema=None, extra=(): got.update(extra=list(extra)) or
                        {"notes": "n", "sources": [{"title": "T", "url": "https://a.org"}, {"title": "x", "url": "javascript:1"}]})
    found = research._codex("q")
    assert got["extra"] == ["-c", 'web_search="live"'] and [s.url for s in found.sources] == ["https://a.org"]


def test_a_roadmap_adds_the_web_pages_it_found(client, monkeypatch):
    from papers import scholar
    from tests.test_roadmap import found, pick, plan_of, stage
    monkeypatch.setattr(scholar, "search", lambda q, limit=10: found(3))
    web = research.Found(notes="People start with the survey.", sources=[
        research.Source(title="MoE Explained", url="https://huggingface.co/blog/moe"),
        research.Source(title="Awesome MoE", url="https://github.com/x/awesome-moe")])
    monkeypatch.setattr(roadmap, "web_research", lambda goal: (web, ""))
    seen = {}

    def plan(goal, found, sketch=None, web=None):
        seen["web"] = web
        return plan_of([stage("All", [pick(1)])], resources=[
            roadmap.Resource(source=2, kind="Reading list", note="Every MoE paper."),
            roadmap.Resource(source=9, kind="?", note="not a page it found")])
    monkeypatch.setattr(roadmap, "plan_with_ai", plan)
    goal = client.post("/api/topics", json={"goal": "MoE"}).json()["id"]
    r = client.post(f"/api/topics/{goal}/roadmap").json()
    assert seen["web"] is web
    assert r["resources"] == [{"title": "Awesome MoE", "url": "https://github.com/x/awesome-moe", "kind": "Reading list",
                               "note": "Every MoE paper."}]
    assert r["web"] == {"searched": True, "pages": 2, "note": ""}


def test_without_web_search_the_roadmap_says_so(client, monkeypatch):
    from papers import scholar
    from tests.test_roadmap import found
    monkeypatch.setattr(scholar, "search", lambda q, limit=10: found(2))
    goal = client.post("/api/topics", json={"goal": "MoE"}).json()["id"]
    r = client.post(f"/api/topics/{goal}/roadmap").json()  # in tests every search fails
    assert r["web"]["searched"] is False and "paper databases only" in r["web"]["note"]
