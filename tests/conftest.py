import httpx
import pytest
from fastapi.testclient import TestClient


@pytest.fixture(autouse=True)
def own_database(tmp_path, monkeypatch):
    """Every test gets an empty database of its own, never the real library (even tests without `client`)."""
    monkeypatch.delenv("PAPERS_DATA", raising=False)
    monkeypatch.setenv("PAPERS_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("PAPERS_KEYRING", "off")  # tests never touch the real system keychain
    monkeypatch.setenv("PAPERS_CONFIG", str(tmp_path / "config.json"))  # nor the real config.json
    monkeypatch.setenv("PAPERS_BACKGROUND_FIGURES", "off")  # figures found only when a test asks (figure_queue.py)
    monkeypatch.setenv("PAPERS_BACKGROUND_INDEX", "off")
    monkeypatch.setenv("PAPERS_PREPARE_ON_OPEN", "off")  # opening a paper doesn't start the AI (tests/test_parts.py turns it on)
    monkeypatch.setenv("PAPERS_LOCAL_EMBED", "off")  # Papers' own embedding model never loads in tests  # library passages indexed only when a test asks (rag/passages.py)
    from papers import db, keys
    monkeypatch.setattr(keys, "_backend", None)
    db.init()


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Tests must never reach Semantic Scholar, arXiv or PDF hosts; fake what you need."""
    def blocked(*args, **kwargs):
        raise httpx.ConnectError("network disabled in tests")

    monkeypatch.setattr(httpx, "get", blocked)
    monkeypatch.setattr(httpx, "post", blocked)
    from papers import scholar
    scholar.forget()  # no search results or busy marks carried over from another test
    monkeypatch.setattr(scholar, "GAP", 0)  # no spacing between fake calls


def pytest_configure(config):
    config.addinivalue_line("markers", "llm_plumbing: tests of the Claude call layer itself (they fake its transport)")


@pytest.fixture(autouse=True)
def no_real_claude(request, monkeypatch):
    """Tests fake the llm functions they need; anything that would reach Claude fails instead."""
    from papers import llm
    from papers.ai import anthropic_api, claude_code, openai_compat
    if request.node.get_closest_marker("llm_plumbing"):
        return

    def blocked(*args, **kwargs):
        raise llm.AIError("Claude is not available in tests")

    monkeypatch.setattr(anthropic_api, "request", blocked)
    monkeypatch.setattr(claude_code, "run", blocked)
    monkeypatch.setattr(openai_compat, "send", blocked)
    from papers.ai import research
    monkeypatch.setattr(research, "search", blocked)  # (each provider's web search, and Papers' own)
    from papers import websearch
    monkeypatch.setattr(websearch, "TRANSPORT", httpx.MockTransport(lambda r: httpx.Response(599)))


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PAPERS_DB", str(tmp_path / "test.db"))
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)  # never call the real API from tests
    monkeypatch.setenv("PAPERS_INBOX_POLL", "0")  # tests call import_inbox() themselves
    from papers.main import app

    with TestClient(app) as c:
        yield c
