"""A paper's notes page: one document written freely beside the paper, kept, and found by search and Recall."""


def test_the_notes_page_is_kept_and_its_words_are_searchable(client):
    p = client.post("/api/papers", json={"title": "A paper"}).json()
    assert client.get(f"/api/papers/{p['id']}/notes-doc").json() == {"html": ""}
    html = "<h2>My take</h2><p>The <b>degradation</b> idea matters for zebrafish retinas.</p>"
    assert client.put(f"/api/papers/{p['id']}/notes-doc", json={"html": html}).json() == {"ok": True}
    assert client.get(f"/api/papers/{p['id']}/notes-doc").json()["html"] == html
    notes = client.get(f"/api/papers/{p['id']}").json()["notes"]
    assert "zebrafish retinas" in notes and "<b>" not in notes


def test_the_notes_page_of_a_paper_that_does_not_exist(client):
    assert client.get("/api/papers/999/notes-doc").status_code == 404
