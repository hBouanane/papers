"""The daily reading goal and streaks (papers/streak.py)."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from papers import db, streak

router = APIRouter(prefix="/api/streak", tags=["streak"])


class GoalIn(BaseModel):
    minutes: int | None = None  # a goal of time: minutes a day
    papers: int | None = None  # a goal of papers: finished a day
    kind: str | None = None  # "time" or "papers": what the goal counts


@router.get("")
def read_streak():
    """Your goal, today's reading, your streak and best, and the last seven days."""
    return streak.summary()


@router.put("/goal")
def set_goal(body: GoalIn):
    """What the goal counts (time or papers finished) and how much a day (0: no goal, no streaks)."""
    if body.kind is not None:
        if body.kind not in ("time", "papers"):
            raise HTTPException(400, "A goal counts time or papers.")
        db.set_setting("goal_kind", body.kind)
    if body.minutes is not None:
        if body.minutes not in streak.GOALS:
            raise HTTPException(400, "Choose one of the goals offered.")
        db.set_setting("daily_goal", str(body.minutes))
    if body.papers is not None:
        if body.papers not in streak.PAPER_GOALS:
            raise HTTPException(400, "Choose one of the goals offered.")
        db.set_setting("papers_goal", str(body.papers))
    return streak.summary()
