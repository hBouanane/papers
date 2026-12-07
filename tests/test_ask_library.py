"""Ask your whole library: papers cut into passages with pages, found by keywords (always) and by meaning (when it's
on), blended, and answered from with citations; optional, with nothing more to install for keyword search."""
import json
import re

from papers import ai
from papers.ai import providers
from papers.rag import embed, passages, search

TRANSFORMER = ("The Transformer relies entirely on self-attention to compute representations of its input and output. "
               "Each token attends to every other token in the sequence. Multi-head attention runs several attention "
               "functions in parallel. Positional encodings add information about word order, because attention alone "
               "ignores the order of the tokens. ") * 4
RESNET = ("Deep residual learning makes very deep networks easier to train. Shortcut connections add the input of a block "
          "to its output, so each block learns a residual function. Without these shortcuts, deeper plain networks get a "
          "higher training error, the degradation problem. ") * 4


def add(client, title, text, **more):
    p = client.post("/api/papers", json={"title": title, **more}).json()
    from papers.store import update_paper
    update_paper(p["id"], text=text)
    passages.index_paper(p["id"])
    return p


def test_passages_are_short_cut_at_sentences_and_overlap():
    text = " ".join(f"Sentence number {i} says one thing about the subject." for i in range(60))
    parts = passages.split(text, size=300, overlap=60)
    assert len(parts) > 5 and all(len(p) <= 300 for p in parts)
    assert all(p.startswith("Sentence") and p.endswith(".") for p in parts)  # whole sentences
    last = parts[0].rsplit(". ", 1)[-1]
    assert parts[1].startswith(last)  # the next passage starts with the last sentence of the one before


def test_a_paper_is_cut_again_only_when_its_text_changes(client):
    p = add(client, "Attention Is All You Need", TRANSFORMER)
    with __import__("papers").db.connect() as conn:
        first = [r["id"] for r in conn.execute("select id from passages where paper_id = ?", (p["id"],))]
    assert first and passages.index_paper(p["id"]) == len(first)
    with __import__("papers").db.connect() as conn:
        assert [r["id"] for r in conn.execute("select id from passages where paper_id = ?", (p["id"],))] == first


def test_keyword_search_finds_the_right_papers_passages(client):
    t = add(client, "Attention Is All You Need", TRANSFORMER, year=2017)
    r = add(client, "Deep Residual Learning", RESNET, year=2016)
    found = client.get("/api/library/search", params={"q": "why do shortcut connections help deep networks"}).json()
    assert found["passages"][0]["paper_id"] == r["id"] and found["meaning"] is False
    found = client.get("/api/library/search", params={"q": "positional encodings word order"}).json()
    assert found["passages"][0]["paper_id"] == t["id"] and found["passages"][0]["how"] == "words"
    assert len([x for x in found["passages"] if x["paper_id"] == t["id"]]) <= 3  # a few per paper at most


def test_archived_and_deleted_papers_are_left_out(client):
    t = add(client, "Attention Is All You Need", TRANSFORMER)
    client.patch(f"/api/papers/{t['id']}", json={"archived": True})
    assert client.get("/api/library/search", params={"q": "self-attention tokens"}).json()["passages"] == []
    client.delete(f"/api/papers/{t['id']}")
    assert passages.status()["passages"] == 0


def fake_vectors(texts):
    """A pretend embedding: words mapped to a few 'meanings', so 'shortcut' and 'skip' are close."""
    import array
    import math
    topics = [("attention", "attend", "token", "transformer", "focus"), ("shortcut", "residual", "skip", "deep", "degradation")]
    out = []
    for t in texts:
        v = [sum(t.lower().count(w) for w in group) + 0.01 for group in topics]
        n = math.sqrt(sum(x * x for x in v))
        out.append(array.array("f", [x / n for x in v]).tobytes())
    return out


def test_search_by_meaning_finds_other_words_and_blends_with_keywords(client, monkeypatch):
    monkeypatch.setattr(embed, "vectors", fake_vectors)
    t = add(client, "Attention Is All You Need", TRANSFORMER)
    r = add(client, "Deep Residual Learning", RESNET)
    s = client.put("/api/library/index", json={"meaning": "openai"}).json()
    assert s["meaning"] == "openai" and s["model"] == "openai:text-embedding-3-small"
    for p in (t, r):
        embed.embed_paper(p["id"])
    assert passages.status()["vectors"] == passages.status()["passages"]
    found = search.search("skip links")  # no passage says "skip links": found by meaning
    assert found["meaning"] and found["passages"][0]["paper_id"] == r["id"] and found["passages"][0]["how"] == "meaning"


def test_meaning_search_failing_still_answers_by_keywords(client, monkeypatch):
    add(client, "Deep Residual Learning", RESNET)
    client.put("/api/library/index", json={"meaning": "openai"})

    def broken(texts):
        raise ai.AIError("OpenAI refused the API key.")
    monkeypatch.setattr(embed, "vectors", broken)
    found = search.search("shortcut connections")
    assert found["passages"] and "only keywords" in found["note"]


def test_the_answer_cites_the_passages_it_was_given(client, monkeypatch):
    r = add(client, "Deep Residual Learning", RESNET, year=2016)
    monkeypatch.setattr(providers, "configured", lambda: True)
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setattr(ai, "parse", lambda *a, **k: type("T", (), {"terms": ["residual", "shortcut"]})())
    seen = {}

    def stream(system, content):
        seen["content"] = content
        yield "Shortcuts let each block learn a change [1]."
    monkeypatch.setattr(ai, "stream", stream)
    lines = [json.loads(x) for x in client.post("/api/library/ask", json={"question": "Why do skip links help?"}).text.splitlines()]
    sources = lines[0]["sources"]
    assert lines[0]["type"] == "sources" and sources[0]["paper_id"] == r["id"] and sources[0]["n"] == 1
    assert "".join(x.get("text", "") for x in lines) == "Shortcuts let each block learn a change [1]."
    assert lines[-1]["type"] == "done" and re.search(r"\[1\] Deep Residual Learning \(2016\)", seen["content"])


def test_nothing_found_says_so_plainly(client):
    lines = [json.loads(x) for x in client.post("/api/library/ask", json={"question": "quantum gravity"}).text.splitlines()]
    assert lines[0]["sources"] == [] and "couldn't find" in lines[1]["text"]


def test_the_choices_say_whats_ready(client):
    s = client.get("/api/library/index").json()
    local = next(c for c in s["choices"] if c["id"] == "local")
    assert "papers-app[local-search]" in local["install"] and s["meaning"] == ""
    assert {c["id"] for c in s["choices"]} >= {"local", "openai", "gemini", "mistral", "ollama"}
    assert client.put("/api/library/index", json={"meaning": "anthropic"}).status_code == 400  # no embeddings there


def test_references_and_number_soup_are_left_out():
    assert passages.noise("0 1 2 3 4 5 60 10 20 iter. (1e4) training error (%) 56-layer 20-layer 0 1 2 3 4 5 60 10 20")
    assert passages.noise("[10] A. Graves. Generating sequences. arXiv preprint arXiv:1308.0850, 2013. [11] K. He et al. "
                          "Deep residual learning. In Proceedings of CVPR, 2016. [12] S. Hochreiter, 1997. [13] Y. Kim et al., 2017.")
    assert not passages.noise(RESNET[:600])
    pages = [(1, "Intro text about the method."), (2, "More method.\nReferences\n[1] A. B. A paper, 2019."), (3, "[2] C. D., 2020.")]
    assert passages._main_text(pages) == [(1, "Intro text about the method."), (2, "More method.\n")]


def test_a_follow_up_is_searched_and_answered_in_the_light_of_the_conversation(client, monkeypatch):
    add(client, "Deep Residual Learning", RESNET, year=2016)
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setattr(ai, "parse", lambda *a, **k: type("T", (), {"terms": []})())
    seen = {}

    def stream(system, content):
        seen["content"] = content
        yield "Yes [1]."
    monkeypatch.setattr(ai, "stream", stream)
    history = [{"q": "Why do shortcut connections help?", "a": "They let each block learn a residual [1]."}]
    lines = [json.loads(x) for x in client.post("/api/library/ask", json={"question": "and deeper ones?", "history": history}).text.splitlines()]
    assert lines[0]["sources"]  # "and deeper ones?" alone finds nothing; with the question before it, it does
    assert "<earlier_question>Why do shortcut connections help?</earlier_question>" in seen["content"]


def test_vectors_are_kept_per_model_so_coming_back_costs_nothing(client, monkeypatch):
    made = []

    def counting(texts):
        made.extend(texts)
        return fake_vectors(texts)
    monkeypatch.setattr(embed, "vectors", counting)
    r = add(client, "Deep Residual Learning", RESNET)
    client.put("/api/library/index", json={"meaning": "openai"})
    embed.embed_paper(r["id"])
    first = len(made)
    client.put("/api/library/index", json={"meaning": "openai", "model": "text-embedding-3-large"})
    embed.embed_paper(r["id"])
    assert len(made) == 2 * first  # another model: made again
    client.put("/api/library/index", json={"meaning": "openai", "model": ""})  # back to the first one
    assert embed.embed_paper(r["id"]) == 0 and len(made) == 2 * first  # nothing made twice
    client.put("/api/library/index", json={"meaning": ""})  # off, then on again
    client.put("/api/library/index", json={"meaning": "openai"})
    assert embed.embed_paper(r["id"]) == 0
    kept = {m["model"]: m["passages"] for m in client.get("/api/library/index").json()["stored"]}
    assert kept == {"openai:text-embedding-3-small": first, "openai:text-embedding-3-large": first}
    assert client.delete("/api/library/index/models/openai:text-embedding-3-large").json()["forgotten"] == first


def test_papers_own_model_is_the_default_when_installed_and_keywords_when_chosen(client, monkeypatch):
    monkeypatch.setattr(embed, "local_available", lambda: True)
    assert embed.mode() == "local"  # nothing chosen yet: Papers' own model, never a provider
    client.put("/api/library/index", json={"meaning": ""})
    assert embed.mode() == ""  # keywords only, chosen: it stays so
    monkeypatch.setattr(embed, "local_available", lambda: False)
    from papers import db
    db.set_setting("rag_embed", "")
    assert embed.mode() == ""  # not installed: keywords


def test_each_paper_says_where_it_is_in_the_index(client, monkeypatch):
    monkeypatch.setattr(embed, "vectors", fake_vectors)
    r = add(client, "Deep Residual Learning", RESNET)
    assert client.get(f"/api/papers/{r['id']}").json()["search_state"] == "done"
    client.put("/api/library/index", json={"meaning": "openai"})
    assert client.get(f"/api/papers/{r['id']}").json()["search_state"] == "waiting"  # its vectors still to make
    embed.embed_paper(r["id"])
    assert client.get(f"/api/papers/{r['id']}").json()["search_state"] == "done"
    empty = client.post("/api/papers", json={"title": "No text yet"}).json()
    assert empty["search_state"] == "none"


def test_an_older_library_keeps_its_vectors(client):
    from papers import db
    t = add(client, "Deep Residual Learning", RESNET)
    with db.connect() as conn:
        pid = conn.execute("select id from passages where paper_id = ?", (t["id"],)).fetchone()["id"]
        conn.execute("drop table passage_vectors")
        conn.execute("create table passage_vectors (passage_id integer primary key, model text not null, vec blob not null)")
        conn.execute("insert into passage_vectors values (?, 'openai:x', x'00000000')", (pid,))
    db.init()
    with db.connect() as conn:
        assert conn.execute("select count(*) from passage_vectors where model = 'openai:x'").fetchone()[0] == 1
        assert "primary key (passage_id, model)" in conn.execute("select sql from sqlite_master where name = 'passage_vectors'").fetchone()["sql"]


def test_meaning_search_works_without_numpy(client, monkeypatch):
    """Without Papers' own model there may be no numpy: the plain comparison finds the same passages."""
    import builtins
    real_import = builtins.__import__
    monkeypatch.setattr(builtins, "__import__", lambda name, *a, **k: (_ for _ in ()).throw(ImportError()) if name == "numpy" else real_import(name, *a, **k))
    monkeypatch.setattr(embed, "vectors", fake_vectors)
    r = add(client, "Deep Residual Learning", RESNET)
    add(client, "Attention Is All You Need", TRANSFORMER)
    client.put("/api/library/index", json={"meaning": "openai"})
    for pid in (1, 2):
        embed.embed_paper(pid)
    assert embed.closest("skip links")[0][0] in {p["id"] for p in search.search("skip links")["passages"] if p["paper_id"] == r["id"]}


def test_the_answer_says_first_how_much_the_papers_cover(client, monkeypatch):
    add(client, "Deep Residual Learning", RESNET, year=2016)
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setattr(ai, "parse", lambda *a, **k: type("T", (), {"terms": []})())

    def ask(pieces):
        monkeypatch.setattr(ai, "stream", lambda system, content: iter(pieces))
        return [json.loads(x) for x in client.post("/api/library/ask", json={"question": "Why do shortcuts help?"}).text.splitlines()]

    # the verdict arrives in pieces, then the answer: the verdict is its own event, never part of the text
    lines = ask(["COVER", "AGE: par", "tial\n\nShortcuts help training [1]. ", "Nothing on speed."])
    assert [x["coverage"] for x in lines if x["type"] == "coverage"] == ["partial"]
    assert "".join(x.get("text", "") for x in lines) == "Shortcuts help training [1]. Nothing on speed."
    # a model that skips the line: the answer is kept whole, with no verdict
    lines = ask(["Shortcuts help ", "training [1]."])
    assert not [x for x in lines if x["type"] == "coverage"] and "".join(x.get("text", "") for x in lines) == "Shortcuts help training [1]."
    # bold, and on the same line as the answer
    lines = ask(["**COVERAGE: none** The papers don't discuss quantum gravity at all, only residual networks and shortcuts."])
    assert [x["coverage"] for x in lines if x["type"] == "coverage"] == ["none"]
    assert "".join(x.get("text", "") for x in lines).startswith("The papers don't")


def test_questions_about_the_library_itself_see_the_list_of_papers(client, monkeypatch):
    add(client, "Deep Residual Learning", RESNET, year=2016)
    add(client, "Attention Is All You Need", TRANSFORMER, year=2017)
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setattr(ai, "parse", lambda *a, **k: type("T", (), {"terms": []})())
    seen = {}

    def stream(system, content):
        seen["content"] = content
        yield "COVERAGE: full\n\nYou have 2 papers."
    monkeypatch.setattr(ai, "stream", stream)
    # nothing in the passages matches "what papers do I have", but the list of papers still answers it
    lines = [json.loads(x) for x in client.post("/api/library/ask", json={"question": "what papers do i have"}).text.splitlines()]
    assert "You have 2 papers." in "".join(x.get("text", "") for x in lines)
    library = seen["content"].split("<library>")[1].split("</library>")[0]
    assert "Deep Residual Learning (2016)" in library and "Attention Is All You Need (2017)" in library
