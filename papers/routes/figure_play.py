"""The figure quiz (papers/figure_parts.py), and figures brought to life (papers/live_figures.py)."""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from papers import figure_parts, figures, live_figures
from papers.store import get_paper

router = APIRouter(prefix="/api", tags=["figures"])


def _parts(paper_id: int, kind: str, number: int) -> list[dict]:
    try:
        return figure_parts.parts(paper_id, kind, number)
    except figure_parts.NoParts as e:
        raise HTTPException(409, str(e))


@router.get("/papers/{paper_id}/figures/{kind}-{number}/parts")
def figure_parts_route(paper_id: int, kind: Literal["figure", "table"], number: int):
    """A figure's main parts as boxes (asked of the AI the first time, then kept)."""
    get_paper(paper_id)
    return {"parts": _parts(paper_id, kind, number)}


@router.get("/figure-quiz")
def figure_quiz(skip: str = ""):
    """A figure from a paper you're reading or have read, with its parts to find. 404 when there is none yet."""
    try:
        picked = figure_parts.pick_for_quiz(skip)
    except figure_parts.NoParts as e:
        raise HTTPException(409, str(e))
    if not picked:
        raise HTTPException(404, "No figures to be quizzed on yet: open a paper with figures and start reading it.")
    return picked




class LiveIn(BaseModel):
    anyway: bool = False  # make it even though the AI advised against it
    again: bool = False  # make a new one


def _figure_or_404(paper_id: int, kind: str, number: int) -> None:
    if not live_figures.enabled():  # in beta: not there at all unless turned on
        raise HTTPException(404, "Not found")
    get_paper(paper_id)
    if not (figures.folder(paper_id) / figures.image_name(kind, number)).exists():
        raise HTTPException(404, "No such figure")


@router.get("/papers/{paper_id}/figures/{kind}-{number}/live")
def live_status(paper_id: int, kind: Literal["figure", "table"], number: int):
    """Where this figure's live version is (none, checking, building, not_worth, ready, failed), with the page."""
    _figure_or_404(paper_id, kind, number)
    return live_figures.status(paper_id, kind, number)


@router.post("/papers/{paper_id}/figures/{kind}-{number}/live")
def live_start(paper_id: int, kind: Literal["figure", "table"], number: int, body: LiveIn):
    """Look at the figure, and bring it to life if that's worth it (or if asked anyway). Goes on in the background."""
    _figure_or_404(paper_id, kind, number)
    try:
        return live_figures.start(paper_id, kind, number, anyway=body.anyway, again=body.again)
    except live_figures.CantDo as e:
        raise HTTPException(409, str(e))
