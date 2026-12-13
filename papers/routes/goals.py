"""Goals (stored as "topics"): what you're working on, papers found for it, and BibTeX exports."""
from fastapi import APIRouter, BackgroundTasks, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel

from papers import bibtex, db, library, llm, roadmap, roadmap_share, scholar
from papers.store import get_paper

router = APIRouter(prefix="/api", tags=["goals"])


class TopicIn(BaseModel):
    goal: str


@router.post("/topics")
def create_topic(body: TopicIn):
    with db.connect() as conn:
        cur = conn.execute("insert into topics (goal) values (?)", (body.goal,))
        return dict(conn.execute("select * from topics where id = ?", (cur.lastrowid,)).fetchone())


@router.get("/topics")
def list_topics():
    with db.connect() as conn:
        return [dict(r) for r in conn.execute("select * from topics order by id desc")]


@router.patch("/topics/{topic_id}")
def rename_topic(topic_id: int, body: TopicIn):
    goal = body.goal.strip()
    if not goal:
        raise HTTPException(400, "A goal needs a few words.")
    with db.connect() as conn:
        conn.execute("update topics set goal = ? where id = ?", (goal, topic_id))
        row = conn.execute("select * from topics where id = ?", (topic_id,)).fetchone()
    if not row:
        raise HTTPException(404, "This goal doesn't exist.")
    return dict(row)


@router.delete("/topics/{topic_id}")
def delete_topic(topic_id: int):
    """Remove a goal. Its papers stay in the library, in no goal; its roadmap goes with it."""
    with db.connect() as conn:
        if not conn.execute("select 1 from topics where id = ?", (topic_id,)).fetchone():
            raise HTTPException(404, "This goal doesn't exist.")
        members = [r["paper_id"] for r in conn.execute("select paper_id from paper_goals where topic_id = ?", (topic_id,))]
        conn.execute("delete from paper_goals where topic_id = ?", (topic_id,))
        for pid in members:  # their first goal is now another one, or none
            conn.execute("update papers set topic_id = (select topic_id from paper_goals where paper_id = ? order by"
                         " added_at, rowid limit 1) where id = ?", (pid, pid))
        kept = len(members)
        conn.execute("delete from settings where key = ?", (f"roadmap:{topic_id}",))
        conn.execute("delete from topics where id = ?", (topic_id,))
    return {"papers_kept": kept}


class GoalPapersIn(BaseModel):
    paper_ids: list[int]


@router.post("/topics/{topic_id}/papers")
def add_papers_to_goal(topic_id: int, body: GoalPapersIn):
    """Put papers you already have in this goal too (they stay in their other goals: one paper, several goals)."""
    from papers.store import add_to_goal, get_paper
    topic_or_404(topic_id)
    for pid in dict.fromkeys(body.paper_ids):
        get_paper(pid)  # 404 for one that doesn't exist
        add_to_goal(pid, topic_id)
    return {"added": len(set(body.paper_ids))}


@router.delete("/topics/{topic_id}/papers/{paper_id}", status_code=204)
def remove_paper_from_goal(topic_id: int, paper_id: int):
    """Take a paper out of this goal; it stays in your library and its other goals."""
    from papers.store import get_paper, remove_from_goal
    topic_or_404(topic_id)
    get_paper(paper_id)
    remove_from_goal(paper_id, topic_id)


@router.get("/topics/{topic_id}/search")
def search_topic(topic_id: int):
    """Papers for a goal: the classics the AI names, the papers the results cite most, then the keyword results."""
    with db.connect() as conn:
        topic = conn.execute("select * from topics where id = ?", (topic_id,)).fetchone()
    if not topic:
        raise HTTPException(404, "Topic not found")
    try:
        queries = llm.search_queries(topic["goal"])
    except Exception:
        queries = [scholar.keywords(topic["goal"])]  # no AI: the goal's own words, without the filler
    try:
        titles = llm.landmark_titles(topic["goal"])  # the classics first: keyword searches tend to miss them
    except Exception:
        titles = []
    return scholar.gather(queries, titles)


# ---------- A reading roadmap: the best papers for the goal, in order ----------
class RoadmapAdd(BaseModel):
    papers: list[str]  # the external_id (or title) of each chosen paper
    open: bool = False  # to read one now: its PDF is in before the answer


def topic_or_404(topic_id: int) -> dict:
    with db.connect() as conn:
        topic = conn.execute("select * from topics where id = ?", (topic_id,)).fetchone()
    if not topic:
        raise HTTPException(404, "Goal not found")
    return dict(topic)


@router.get("/topics/{topic_id}/roadmap")
def read_roadmap(topic_id: int, background: BackgroundTasks):
    topic_or_404(topic_id)
    plan = roadmap.saved(topic_id)
    if plan:
        background.add_task(roadmap.warm_covers, topic_id)  # (first pages not fetched yet: fetched now, for the covers)
    return plan


@router.post("/topics/{topic_id}/roadmap")
def make_roadmap(topic_id: int, background: BackgroundTasks):
    """Search for the goal and have the AI order the best papers into stages (takes a little while)."""
    topic = topic_or_404(topic_id)
    made = roadmap.build(topic_id, topic["goal"])
    background.add_task(roadmap.warm_covers, topic_id)  # (every first page, ready to draw)
    return made


@router.get("/topics/{topic_id}/roadmap/pdf")
def roadmap_pdf(topic_id: int, key: str):
    """The PDF of a paper in this goal's roadmap, not added yet, so its cover can show its first page."""
    from fastapi import Response
    try:
        data = roadmap.item_pdf(topic_id, key)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except Exception as e:  # noqa: BLE001  (unreachable, not a PDF, ...): it keeps its typeset cover
        raise HTTPException(502, f"Couldn't get that PDF: {e}")
    return Response(data, media_type="application/pdf", headers={"Cache-Control": "private, max-age=86400"})


@router.post("/topics/{topic_id}/roadmap/add")
def add_from_roadmap(topic_id: int, body: RoadmapAdd, background: BackgroundTasks):
    """Add the chosen papers to the goal now; their PDFs download in the background."""
    topic_or_404(topic_id)
    try:
        plan, to_fetch = roadmap.add(topic_id, body.papers)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if body.open:  # the reader opens next: the PDF first (from the cover's copy, so it's quick), then the AI's work
        roadmap.download_pdfs(to_fetch)
        from papers.ingest import prepare_paper
        for paper_id in to_fetch:
            background.add_task(prepare_paper, paper_id)
        plan = roadmap.saved(topic_id)
    else:
        background.add_task(roadmap.fetch_pdfs, to_fetch)
    return {**plan, "added": len(to_fetch)}


class RoadmapEdit(BaseModel):
    intro: str = ""
    stages: list[dict] = []  # [{title, why, items: [paper, ...]}], in order


class RoadmapPaperIn(BaseModel):
    link: str = ""
    paper_id: int | None = None


@router.put("/topics/{topic_id}/roadmap")
def edit_roadmap(topic_id: int, body: RoadmapEdit):
    """Keep the roadmap as you designed it: its intro, stages and papers, in this order."""
    topic = topic_or_404(topic_id)
    return roadmap_share.edit(topic_id, topic["goal"], body.model_dump())


@router.post("/roadmap-paper")
def roadmap_paper(body: RoadmapPaperIn):
    """A paper to put in a roadmap you're designing: one of yours, or found from a link."""
    try:
        return roadmap_share.paper_for(body.link, body.paper_id)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.get("/topics/{topic_id}/roadmap/share")
def share_roadmap(topic_id: int, format: str = "page"):
    """The roadmap as a file to share: a page anyone can open, which Papers can import (or its JSON)."""
    topic_or_404(topic_id)
    try:
        data = roadmap_share.shared(topic_id, db.setting("name") or "")
    except ValueError as e:
        raise HTTPException(400, str(e))
    from urllib.parse import quote
    name = (library.safe_name(data["goal"])[:80] or "Reading") + " - roadmap." + ("json" if format == "json" else "html")
    # Any language in the file's name: the plain one for old browsers, the UTF-8 one for the rest.
    disposition = {"Content-Disposition": f"attachment; filename=\"roadmap.{name.rsplit('.', 1)[1]}\"; filename*=UTF-8''{quote(name)}"}
    if format == "json":
        return JSONResponse(data, headers=disposition)
    return HTMLResponse(roadmap_share.page(data), headers=disposition)


@router.post("/roadmaps/import")
def import_roadmap(file: UploadFile, background: BackgroundTasks):
    """A roadmap someone shared (the page or its JSON) becomes a new goal, set up: the roadmap, and its papers in the
    goal (the ones you already have are moved in when they're in no goal yet). Their PDFs download in the background."""
    try:
        data = roadmap_share.read(file.file.read(2_000_000))
    except ValueError as e:
        raise HTTPException(400, str(e))
    topic_id = roadmap_share.import_shared(data)
    keys = [i["external_id"] or i["title"] for s in data["stages"] for i in s["items"]]
    _, to_fetch = roadmap.add(topic_id, keys)
    background.add_task(roadmap.fetch_pdfs, to_fetch)
    return {"topic_id": topic_id, "goal": data["goal"], "papers": len(keys), "added": len(to_fetch)}


@router.get("/papers/{paper_id}/bibtex", response_class=PlainTextResponse)
def paper_bibtex(paper_id: int):
    return bibtex.entry(get_paper(paper_id))


@router.get("/bibtex")
def bibtex_file(topic_id: int | None = None):
    """A .bib file of the whole library, or of one goal."""
    with db.connect() as conn:
        if topic_id is None:
            rows, name = conn.execute("select * from papers order by year, title").fetchall(), "library"
        else:
            rows = conn.execute("select * from papers where id in (select paper_id from paper_goals where topic_id = ?)"
                                " order by year, title", (topic_id,)).fetchall()
            goal = conn.execute("select goal from topics where id = ?", (topic_id,)).fetchone()
            name = library.safe_name(goal["goal"]) if goal else "goal"
    return PlainTextResponse("\n".join(bibtex.entry(dict(r)) for r in rows),
                             headers={"Content-Disposition": f'attachment; filename="{name}.bib"'})


# ---------- Comparing the goal's papers in a table (papers/rag/compare.py) ----------
class CompareIn(BaseModel):
    columns: list[str]


def _goal_papers(topic_id: int) -> list[dict]:
    with db.connect() as conn:
        rows = conn.execute("select p.id, p.title, p.year, p.authors from papers p join paper_goals g on g.paper_id = p.id"
                            " where g.topic_id = ? and coalesce(p.archived, 0) = 0 order by p.year, p.id", (topic_id,))
        return [dict(r) for r in rows]


@router.get("/topics/{topic_id}/compare")
def read_compare(topic_id: int):
    """The goal's table as kept, with its papers (cells not filled yet are missing)."""
    from papers.rag import compare
    topic_or_404(topic_id)
    return {**compare.saved(topic_id), "papers": _goal_papers(topic_id), "defaults": compare.DEFAULT_COLUMNS}


@router.post("/topics/{topic_id}/compare")
def fill_compare(topic_id: int, body: CompareIn):
    """Fill the cells not filled yet, a row at a time (NDJSON). Each cell cites its paper's passages."""
    from fastapi.responses import StreamingResponse

    from papers.ai import providers
    from papers.rag import compare, passages
    topic_or_404(topic_id)
    if not providers.configured():
        raise HTTPException(400, "Comparing papers needs an AI model. Set one up in Settings.")
    papers = _goal_papers(topic_id)
    for p in papers:  # papers added before the library index: cut into passages now
        if passages.paper_state(p["id"]) == "waiting":
            passages.index_paper(p["id"])
    return StreamingResponse(compare.fill(topic_id, papers, body.columns), media_type="application/x-ndjson")


@router.delete("/topics/{topic_id}/compare", status_code=204)
def redo_compare(topic_id: int, column: str | None = None, paper_id: int | None = None):
    """Fill a column, a paper's row, or the whole table again next time."""
    from papers.rag import compare
    topic_or_404(topic_id)
    compare.forget(topic_id, column, paper_id)
