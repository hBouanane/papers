"""Conversations about a paper: list them (History), open one, send a message (the answer streams back), retry,
rename, delete. Selecting text and pressing Explain, Simplify or Translate starts a new conversation."""
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, model_validator

from papers import db
from papers.chat import answer, jobs, store
from papers.store import get_paper

router = APIRouter(prefix="/api", tags=["chat"])
STREAM_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


class Attachment(BaseModel):
    kind: Literal["passage"] = "passage"
    text: str = Field(min_length=1, max_length=20000)
    label: str = ""  # where it's from, e.g. "Page 4" or "§3.4"


class MessageIn(BaseModel):
    kind: Literal["ask", "explain", "simplify", "translate", "guide"] = "ask"
    depth: Literal["quick", "deep"] = "quick"  # deep: the agent uses tools while it answers
    content: str = Field("", max_length=8000)
    attachments: list[Attachment] = []

    @model_validator(mode="after")
    def has_something(self):
        self.content = self.content.strip()
        if not self.content and not self.attachments:
            raise ValueError("Write a question or attach a passage.")
        return self


class RenameIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)


def conversation_or_404(conversation_id: int) -> dict:
    c = store.get(conversation_id)
    if not c:
        raise HTTPException(404, "Conversation not found")
    return c


def check_language(body: MessageIn) -> None:
    if body.kind == "translate" and not db.setting("language"):
        raise HTTPException(400, "Set your language in Settings first, so the AI knows what to translate into.")


def send(conversation: dict, body: MessageIn, first: dict | None = None) -> StreamingResponse:
    """Save the reader's message, then stream the answer (after a line with the saved message)."""
    paper = get_paper(conversation["paper_id"])
    mine = store.add_message(conversation["id"], "user", kind=body.kind, content=body.content,
                             meta={"attachments": [a.model_dump() for a in body.attachments], "depth": body.depth})

    def lines():
        if first:
            yield answer.line(type="conversation", conversation=first)
        yield answer.line(type="user", message=mine)
        yield from answer.reply(conversation["id"], paper)

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers=STREAM_HEADERS)


@router.get("/papers/{paper_id}/conversations")
def list_conversations(paper_id: int, limit: int = 1000, offset: int = 0):
    """History, newest first; `limit` and `offset` page through it."""
    get_paper(paper_id)
    return store.list_for(paper_id, limit=min(max(limit, 1), 1000), offset=max(offset, 0))


@router.get("/papers/{paper_id}/guides")
def list_guides(paper_id: int):
    """The paper's in-depth guides, newest first."""
    get_paper(paper_id)
    return store.guides_for(paper_id)


@router.get("/papers/{paper_id}/messages/{message_id}")
def read_message(paper_id: int, message_id: int):
    """One answer, to show in the guide reader (an in-depth guide, or any long answer opened there)."""
    m = store.get_message(message_id)
    if not m or m["role"] != "assistant" or store.paper_of(message_id) != paper_id:
        raise HTTPException(404, "That answer isn't on this paper.")
    return m


class GuideIn(BaseModel):
    content: str = "Write the in-depth guide to this paper."
    depth: Literal["quick", "deep"] = "deep"


@router.post("/papers/{paper_id}/guide")
def write_guide(paper_id: int, body: GuideIn):
    """Start writing the paper's in-depth guide on the server (or join the one being written), and follow it. Leaving
    stops only the following: the guide goes on (chat/jobs.py)."""
    job = jobs.start_guide(get_paper(paper_id), body.content, body.depth)
    return StreamingResponse(job.follow(), media_type="application/x-ndjson", headers=STREAM_HEADERS)


@router.get("/papers/{paper_id}/guide/live")
def follow_guide(paper_id: int):
    """Follow the guide being written for this paper, from its start; 404 when none is."""
    job = jobs.running(paper_id)
    if not job:
        raise HTTPException(404, "No guide is being written for this paper.")
    return StreamingResponse(job.follow(), media_type="application/x-ndjson", headers=STREAM_HEADERS)


@router.get("/papers/{paper_id}/guide/status")
def guide_status(paper_id: int):
    """Is a guide being written, and how did the last attempt end (its error, when it failed)."""
    job = jobs.last(paper_id)
    return {"writing": bool(jobs.running(paper_id)), "last": job.summary() if job else None}


@router.post("/papers/{paper_id}/conversations/start")
def start_conversation(paper_id: int, body: MessageIn):
    """A new conversation with this first message; streams {"conversation"}, {"user"}, then the answer."""
    get_paper(paper_id)
    check_language(body)
    c = store.create(paper_id)
    return send(c, body, first={"id": c["id"], "paper_id": paper_id})


@router.get("/conversations/{conversation_id}")
def read_conversation(conversation_id: int, last: int | None = None, before: int | None = None):
    """A conversation; `last=40` gives only the latest messages (with how many are `earlier`), `before` the ones
    before a message (for "Show earlier messages")."""
    c = store.get(conversation_id, last=last, before=before)
    if not c:
        raise HTTPException(404, "Conversation not found")
    return c


@router.post("/conversations/{conversation_id}/messages")
def send_message(conversation_id: int, body: MessageIn):
    c = conversation_or_404(conversation_id)
    check_language(body)
    return send(c, body)


@router.post("/conversations/{conversation_id}/retry")
def retry(conversation_id: int):
    """Answer the last message again: the answer that failed (or that you want redone) is replaced."""
    c = conversation_or_404(conversation_id)
    while c["messages"] and c["messages"][-1]["role"] == "assistant":
        store.delete_message(c["messages"].pop()["id"])
    if not c["messages"]:
        raise HTTPException(400, "Nothing to answer.")
    paper = get_paper(c["paper_id"])
    return StreamingResponse(answer.reply(conversation_id, paper), media_type="application/x-ndjson", headers=STREAM_HEADERS)


@router.patch("/conversations/{conversation_id}")
def rename(conversation_id: int, body: RenameIn):
    conversation_or_404(conversation_id)
    store.rename(conversation_id, body.title)
    return store.get(conversation_id)


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete(conversation_id: int):
    c = conversation_or_404(conversation_id)
    store.delete(conversation_id)
    from papers import index, library
    paper = get_paper(c["paper_id"])
    index.index_paper(paper)
    library.sync_paper(paper["id"])
    return Response(status_code=204)


class UndoIn(BaseModel):
    index: int = Field(ge=0)


@router.post("/messages/{message_id}/undo")
def undo(message_id: int, body: UndoIn):
    """Undo something the AI did in Deep mode (a note, a highlight, a word, a paper it added)."""
    import json

    from papers import notes as notes_db
    from papers.routes import notes as notes_routes
    from papers.routes.papers import delete_paper
    from papers.store import update_paper
    m = store.get_message(message_id)
    actions = (m or {}).get("meta", {}).get("actions") or []
    if not m or body.index >= len(actions):
        raise HTTPException(404, "Nothing to undo there")
    action = actions[body.index]
    if action.get("undone"):
        return m
    kind, paper_id = action.get("kind"), action.get("paper_id")
    if kind in ("note", "highlight") and notes_db.get(action["id"]):
        notes_db.delete(action["id"])
        notes_routes.notes_changed(paper_id)
    elif kind == "word":
        paper = get_paper(paper_id)
        words = [w for w in paper["glossary"] or [] if w["term"].lower() != action["term"].lower()]
        update_paper(paper_id, glossary=json.dumps(words))
    elif kind == "paper":
        try:
            delete_paper(action["id"])
        except HTTPException:
            pass  # already deleted
    action["undone"] = True
    store.set_meta(message_id, m["meta"])
    return store.get_message(message_id)
