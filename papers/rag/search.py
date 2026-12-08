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


# The words a question is made of rather than about ("how do my papers explain...")
QUESTION_WORDS = STOPWORDS | set("""how what why when which who whom whose does did can could would should will may might
about into onto over under than then them they their there these those this that have has had been being make makes made
help helps helped use uses used using work works way ways paper papers my our your mine its it's very much many more most
some any each other also just only like say says said tell explain explains described describe""".split())


def _keywords(question: str, limit: int, paper_ids: list[int] | None) -> list[int]:
    tokens = [w for w in re.findall(r"\w+", question.lower()) if len(w) > 2]
    words = [w for w in tokens if w not in QUESTION_WORDS]
    if not words:
        return []
    # Each word, and each pair of words that stand together in the question ("residual connections"): a passage with
    # the pair counts it twice, so it beats one that merely has both words somewhere, or only the common one.
    pairs = [f'"{a} {b}"' for a, b in zip(tokens, tokens[1:]) if a not in QUESTION_WORDS and b not in QUESTION_WORDS]
    query = " OR ".join([*(f'"{w}"' for w in dict.fromkeys(words)), *dict.fromkeys(pairs)])
    where, args = "passages_fts match ?", [query]
    if paper_ids:
        where += f" and p.paper_id in ({','.join('?' * len(paper_ids))})"
        args += paper_ids
    with db.connect() as conn:
        rows = conn.execute(f"select passages_fts.rowid as id from passages_fts join passages p on p.id = passages_fts.rowid"
                            f" join papers pa on pa.id = p.paper_id where {where} and coalesce(pa.archived, 0) = 0"
                            f" order by bm25(passages_fts) limit ?", (*args, limit)).fetchall()
    return [r["id"] for r in rows]


def search(question: str, limit: int = 10, per_paper: int | None = None, paper_ids: list[int] | None = None) -> dict:
    """The passages that best answer the question: {"passages": [{id, paper_id, title, year, page, text, how}],
    "meaning": whether search by meaning was used, "note": a plain-words note when it couldn't be}.
    At most `per_paper` from one paper, so other papers get a say: 5 by default (evals/: with 3, the right page was
    among those found for 81% of the questions; with 5, 93%), and no limit when asking about one paper."""
    if per_paper is None:
        per_paper = limit if paper_ids and len(paper_ids) == 1 else 5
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
