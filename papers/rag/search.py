"""Finding the passages that answer a question, across the whole library.

Two ways, blended: keywords (SQLite full-text search with BM25, always there) and meaning (vectors, when search by
meaning is on). Each gives its best 60; they're merged by reciprocal rank fusion (a passage high in both comes
first), and at most a few passages come from any one paper, so an answer can draw on several papers.
"""
import re

from papers import db
from papers.index import STOPWORDS
from papers.rag import embed

K = 60  # reciprocal rank fusion's usual constant


def _keywords(question: str, limit: int, paper_ids: list[int] | None) -> list[int]:
    words = [w for w in re.findall(r"\w+", question.lower()) if len(w) > 2 and w not in STOPWORDS]
    if not words:
        return []
    query = " OR ".join(f'"{w}"' for w in dict.fromkeys(words))
    where, args = "passages_fts match ?", [query]
    if paper_ids:
        where += f" and p.paper_id in ({','.join('?' * len(paper_ids))})"
        args += paper_ids
    with db.connect() as conn:
        rows = conn.execute(f"select passages_fts.rowid as id from passages_fts join passages p on p.id = passages_fts.rowid"
                            f" join papers pa on pa.id = p.paper_id where {where} and coalesce(pa.archived, 0) = 0"
                            f" order by bm25(passages_fts) limit ?", (*args, limit)).fetchall()
    return [r["id"] for r in rows]


def search(question: str, limit: int = 10, per_paper: int = 3, paper_ids: list[int] | None = None) -> dict:
    """The passages that best answer the question: {"passages": [{id, paper_id, title, year, page, text, how}],
    "meaning": whether search by meaning was used, "note": a plain-words note when it couldn't be}."""
    by_words = _keywords(question, K, paper_ids)
    by_meaning, note = [], ""
    if embed.mode():
        try:
            by_meaning = [pid for pid, _ in embed.closest(question, K, paper_ids)]
        except Exception as e:  # noqa: BLE001  (keyword search still answers; Settings says what's wrong)
            from papers.ai.errors import plain
            note = f"Search by meaning didn't work this time, so only keywords were used: {plain(str(e))}"
    score: dict[int, float] = {}
    for ranked in (by_words, by_meaning):
        for rank, pid in enumerate(ranked):
            score[pid] = score.get(pid, 0) + 1 / (K + rank + 1)
    order = sorted(score, key=lambda p: -score[p])
    if not order:
        return {"passages": [], "meaning": bool(by_meaning), "note": note}
    marks = ",".join("?" * len(order))
    with db.connect() as conn:
        rows = {r["id"]: dict(r) for r in conn.execute(
            f"select p.id, p.paper_id, p.page, p.text, pa.title, pa.year, pa.authors from passages p"
            f" join papers pa on pa.id = p.paper_id where p.id in ({marks})", order)}
    words, meaning = set(by_words), set(by_meaning)
    out, taken = [], {}
    for pid in order:
        r = rows.get(pid)
        if not r or taken.get(r["paper_id"], 0) >= per_paper:
            continue
        taken[r["paper_id"]] = taken.get(r["paper_id"], 0) + 1
        r["how"] = "both" if pid in words and pid in meaning else "meaning" if pid in meaning else "words"
        out.append(r)
        if len(out) >= limit:
            break
    return {"passages": out, "meaning": bool(by_meaning), "note": note}
