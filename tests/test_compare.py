"""Comparing a goal's papers in a table: each paper's row filled from its own passages, every cell citing them,
kept per column so a new column fills only itself."""
import json

from papers import ai
from papers.ai import providers
from papers.rag import compare, passages

RESNET = ("Deep residual learning makes very deep networks easier to train. We evaluate on the ImageNet 2012 "
          "classification dataset. Shortcut connections add the input of a block to its output. ") * 5
BERT = ("BERT is pre-trained on BooksCorpus and English Wikipedia. We propose a masked language model objective. "
        "A limitation is the mismatch between pre-training and fine-tuning. ") * 5


def setup(client):
    goal = client.post("/api/topics", json={"goal": "Deep nets"}).json()
    ids = []
    for title, text in (("ResNet", RESNET), ("BERT", BERT)):
        p = client.post("/api/papers", json={"title": title, "topic_id": goal["id"]}).json()
        from papers.store import update_paper
        update_paper(p["id"], text=text)
        passages.index_paper(p["id"])
        ids.append(p["id"])
    return goal["id"], ids


def test_each_cell_cites_its_own_papers_passages_and_cells_are_kept(client, monkeypatch):
    topic, (resnet, bert) = setup(client)
    monkeypatch.setattr(providers, "configured", lambda: True)
    calls = []

    def parse(prompt, schema, **k):
        calls.append(prompt)
        cols = json.loads(prompt.rsplit("Columns: ", 1)[1])
        cells = [compare.Cell(column=c, value=f"{c} of {'BERT' if 'BERT' in prompt.split('</paper>')[0] else 'ResNet'}",
                              cites=[1], found=c != "Limitations" or "BERT" in prompt.split("</paper>")[0]) for c in cols]
        return compare.Row(cells=cells)
    monkeypatch.setattr(ai, "parse", parse)

    out = [json.loads(x) for x in client.post(f"/api/topics/{topic}/compare", json={"columns": ["Data", "Limitations"]}).text.splitlines()]
    rows = {r["paper_id"]: r["cells"] for r in out if r["type"] == "row"}
    assert out[-1]["type"] == "done" and len(calls) == 2
    assert rows[resnet]["Data"]["value"] == "Data of ResNet" and rows[resnet]["Data"]["sources"][0]["text"] in RESNET
    assert rows[resnet]["Limitations"] == {"value": "", "found": False, "sources": []}  # not in the paper: said, not made up
    assert rows[bert]["Limitations"]["found"] and rows[bert]["Limitations"]["sources"][0]["text"] in BERT

    # kept: opening it again costs nothing, and a new column fills only itself
    kept = client.get(f"/api/topics/{topic}/compare").json()
    assert kept["columns"] == ["Data", "Limitations"] and kept["cells"][str(resnet)]["Data"]["value"] == "Data of ResNet"
    client.post(f"/api/topics/{topic}/compare", json={"columns": ["Data", "Limitations", "Method"]})
    assert len(calls) == 4 and all(json.loads(c.rsplit("Columns: ", 1)[1]) == ["Method"] for c in calls[2:])
    # a column asked again
    client.delete(f"/api/topics/{topic}/compare", params={"column": "Data"})
    client.post(f"/api/topics/{topic}/compare", json={"columns": ["Data", "Limitations", "Method"]})
    assert all(json.loads(c.rsplit("Columns: ", 1)[1]) == ["Data"] for c in calls[4:])


def test_a_cell_with_no_passage_behind_it_is_not_kept(client, monkeypatch):
    topic, (resnet, _) = setup(client)
    monkeypatch.setattr(providers, "configured", lambda: True)
    monkeypatch.setattr(ai, "parse", lambda prompt, schema, **k: compare.Row(cells=[compare.Cell(column="Method", value="Magic", cites=[], found=True)]))
    out = [json.loads(x) for x in client.post(f"/api/topics/{topic}/compare", json={"columns": ["Method"]}).text.splitlines()]
    assert out[0]["cells"]["Method"]["found"] is False


def test_comparing_needs_an_ai(client):
    topic, _ = setup(client)
    r = client.post(f"/api/topics/{topic}/compare", json={"columns": ["Method"]})
    assert r.status_code == 400 and "Settings" in r.json()["detail"]
