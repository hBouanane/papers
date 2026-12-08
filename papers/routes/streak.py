"""The daily reading goal and streaks (papers/streak.py)."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from papers import db, streak

router = APIRouter(prefix="/api/streak", tags=["streak"])


class GoalIn(BaseModel):
    minutes: int


@router.get("")
def read_streak():
    """Your goal, today's reading, your streak and best, and the last seven days."""
    return streak.summary()


@router.put("/goal")
def set_goal(body: GoalIn):
    """Minutes of reading a day (0: no goal, no streaks)."""
    if body.minutes not in streak.GOALS:
        raise HTTPException(400, "Choose one of the goals offered.")
    db.set_setting("daily_goal", str(body.minutes))
    return streak.summary()
