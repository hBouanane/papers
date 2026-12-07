"""Reading and writing papers. Every change goes through `update_paper`/`insert_paper`, which also keep the
search index and the library folder up to date, so callers never have to remember to."""
import re

from fastapi import HTTPException

from papers import db, figures, index, library, pdf, scholar

PREPARING: set[int] = set()  # papers the AI is reading ahead of time right now (see ingest.prepare_paper)
PREPARE_ERRORS: dict[int, dict[str, str]] = {}  # what went wrong preparing a paper, by part, in plain words
DESCRIBING: set[int] = set()  # uploaded papers whose title, authors... are being looked up (ingest.describe_later)


def get_paper(paper_id: int) -> dict:
    """The paper with everything the pages need; 404 if there is none."""
    with db.connect() as conn:
        paper = db.row_to_dict(conn.execute("select * from papers where id = ?", (paper_id,)).fetchone())
    if not paper:
        raise HTTPException(404, "Paper not found")
    paper["has_pdf"] = db.pdf_path(paper_id).exists()
    paper["preparing"] = paper_id in PREPARING
    paper["prepare_errors"] = PREPARE_ERRORS.get(paper_id, {})
    paper["describing"] = paper_id in DESCRIBING
    from papers import figure_queue
    paper["figures_state"] = figure_queue.state(paper_id) if paper["has_pdf"] else "none"
    paper["main_end"] = main_text_end(paper["text"] or "")
    own = pdf.abstract_from(paper["text"] or "")
    paper["paper_abstract"], paper["abstract_from_paper"] = (own, True) if own else (paper["abstract"] or "", False)
    paper["can_fetch_pdf"] = not paper["has_pdf"] and pdf_source(paper) is not None
    paper["topic_ids"] = goals_of(paper_id)
    from papers.rag import passages
    paper["search_state"] = passages.paper_state(paper_id)  # in the library's index (Ask), for its readiness list
    return paper


# ---------- Goals: a paper is stored once and can be in several goals ----------
def goals_of(paper_id: int) -> list[int]:
    with db.connect() as conn:
        return [r["topic_id"] for r in conn.execute(
            "select topic_id from paper_goals where paper_id = ? order by added_at, rowid", (paper_id,))]


def _first_goal(conn, paper_id: int) -> None:
    """papers.topic_id is the paper's first goal (or none), for what shows a single goal."""
    conn.execute("update papers set topic_id = (select topic_id from paper_goals where paper_id = ? order by added_at,"
                 " rowid limit 1), updated_at = current_timestamp where id = ?", (paper_id, paper_id))


def set_goals(paper_id: int, topic_ids: list[int]) -> None:
    """The paper is in exactly these goals (none: in no goal)."""
    with db.connect() as conn:
        conn.execute("delete from paper_goals where paper_id = ?", (paper_id,))
        for tid in dict.fromkeys(t for t in topic_ids if t):
            conn.execute("insert or ignore into paper_goals (paper_id, topic_id) select ?, id from topics where id = ?",
                         (paper_id, tid))
        _first_goal(conn, paper_id)


def add_to_goal(paper_id: int, topic_id: int | None) -> None:
    """Put the paper in this goal too (it stays in its others). The same paper, not a copy."""
    if not topic_id:
        return
    with db.connect() as conn:
        conn.execute("insert or ignore into paper_goals (paper_id, topic_id) select ?, id from topics where id = ?",
                     (paper_id, topic_id))
        _first_goal(conn, paper_id)
    library.sync_paper(paper_id)


def remove_from_goal(paper_id: int, topic_id: int) -> None:
    with db.connect() as conn:
        conn.execute("delete from paper_goals where paper_id = ? and topic_id = ?", (paper_id, topic_id))
        _first_goal(conn, paper_id)
    library.sync_paper(paper_id)


def update_paper(paper_id: int, **fields) -> dict:
    """Change a paper. topic_id puts it in that one goal (none: in no goal); topic_ids, in exactly those goals."""
    if "topic_ids" in fields:
        set_goals(paper_id, fields.pop("topic_ids") or [])
    if "topic_id" in fields:
        tid = fields.pop("topic_id")
        set_goals(paper_id, [tid] if tid else [])
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        with db.connect() as conn:
            conn.execute(f"update papers set {sets}, updated_at = current_timestamp where id = ?", (*fields.values(), paper_id))
    index.index_paper(get_paper(paper_id))
    library.sync_paper(paper_id)
    if "text" in fields or "abstract" in fields:
        from papers.rag import passages
        passages.index_soon(paper_id)  # Ask your library: its passages, again
    return get_paper(paper_id)


def insert_paper(fields: dict) -> int:
    """Save a new paper. Lookups bring extra facts (a citation count, where it was found, ...): only the fields the
    papers table has are kept, so a paper found by its DOI can't fail to save over one of those."""
    with db.connect() as conn:
        columns = {row["name"] for row in conn.execute("pragma table_info(papers)")}
        fields = {k: v for k, v in fields.items() if k in columns}
        topic_id = fields.pop("topic_id", None)
        cur = conn.execute(f"insert into papers ({', '.join(fields)}) values ({', '.join('?' * len(fields))})",
                           tuple(fields.values()))
    if topic_id:
        set_goals(cur.lastrowid, [topic_id])
    index.index_paper(get_paper(cur.lastrowid))
    library.sync_paper(cur.lastrowid)
    from papers.rag import passages
    passages.index_soon(cur.lastrowid)  # Ask your library: its passages
    return cur.lastrowid


def save_pdf(paper_id: int, data: bytes) -> None:
    figures.forget(paper_id)  # cut out again from the new file
    path = db.pdf_path(paper_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")  # whole or not there: a cover drawn from a half-written file stays blank
    part.write_bytes(data)
    part.replace(path)
    library.sync_paper(paper_id)
    from papers import figure_queue
    figure_queue.want(paper_id, figure_queue.NEW)  # its figures, found in the background before anyone asks
    from papers.rag import passages
    passages.index_soon(paper_id)  # its passages, with pages from the new PDF


def find_existing(meta: dict) -> int | None:
    """The paper already in the library with this id or title, if any."""
    with db.connect() as conn:
        rows = conn.execute("select id, external_id, title from papers").fetchall()
    return next((r["id"] for r in rows if (meta.get("external_id") and r["external_id"] == meta["external_id"])
                 or scholar.norm_title(r["title"]) == scholar.norm_title(meta["title"])), None)


def goal_of(paper: dict) -> str:
    with db.connect() as conn:
        row = conn.execute("select goal from topics where id = ?", (paper["topic_id"],)).fetchone()
    return row["goal"] if row else ""


def pdf_source(p: dict) -> str | None:
    """Where the original PDF can be downloaded from, if we know."""
    if p.get("pdf_url"):
        return p["pdf_url"]
    if (p.get("external_id") or "").startswith("arXiv:"):
        return f"https://arxiv.org/pdf/{p['external_id'][6:]}"
    if m := re.search(r"arxiv\.org/abs/(\S+)", p.get("url") or ""):
        return f"https://arxiv.org/pdf/{m[1]}"
    return None


def main_text_end(text: str) -> float:
    """Where the main text ends (the references start), as a fraction of the paper."""
    heads = list(re.finditer(r"(?m)^(\d+\s+)?(references|bibliography)\s*$", text, re.IGNORECASE))
    return heads[-1].start() / len(text) if heads and text else 1


def references_section(text: str) -> str:
    """The bibliography at the end of a paper (or its tail if there is no heading)."""
    heads = list(re.finditer(r"(?m)^(references|bibliography)\s*$", text, re.IGNORECASE))
    section = text[heads[-1].start():] if heads else text[-15000:]
    return section[:40000]


def ai_wrote(paper_id: int, *fields: str) -> None:
    """Remember which model wrote these parts of the paper (skim, glossary, quiz), for the paper page's note."""
    import json

    from papers.ai import providers
    with db.connect() as conn:
        row = conn.execute("select made_by from papers where id = ?", (paper_id,)).fetchone()
        made = json.loads(row["made_by"]) if row and row["made_by"] else {}
        made.update({f: providers.describe() for f in fields})
        conn.execute("update papers set made_by = ? where id = ?", (json.dumps(made), paper_id))
