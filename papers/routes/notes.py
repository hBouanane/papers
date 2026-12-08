"""A paper's notes and highlights."""
import json
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from papers import library, llm, notes
from papers.store import get_paper

router = APIRouter(prefix="/api", tags=["notes"])

Color = Literal["yellow", "green", "blue", "pink"]


class NoteIn(BaseModel):
    kind: Literal["note", "highlight"] = "note"
    body: str = ""
    quote: str = ""
    color: Color = "yellow"
    page: int | None = None
    position: float = Field(0, ge=0, le=1)
    anchor: dict | None = None  # where a highlight sits in the PDF, so it can be drawn again

    @field_validator("body", "quote", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @model_validator(mode="after")
    def has_text(self):
        if self.kind == "note" and not self.body:
            raise ValueError("A note needs some text")
        if self.kind == "highlight" and not self.quote:
            raise ValueError("A highlight needs the highlighted text")
        return self


class NoteEdit(BaseModel):
    body: str | None = None
    color: Color | None = None

    @field_validator("body", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v


def notes_changed(paper_id: int) -> None:
    library.refresh_notes_text(paper_id)
    library.sync_paper(paper_id, follow_parent=False)


def existing_note(note_id: int) -> dict:
    note = notes.get(note_id)
    if not note:
        raise HTTPException(404, "Note not found")
    return note


@router.get("/papers/{paper_id}/notes")
def list_notes(paper_id: int):
    get_paper(paper_id)
    return notes.list_for(paper_id)


@router.post("/papers/{paper_id}/notes", status_code=201)
def add_note(paper_id: int, body: NoteIn):
    get_paper(paper_id)
    note = notes.add(paper_id, **body.model_dump())
    notes_changed(paper_id)
    return note


@router.patch("/notes/{note_id}")
def edit_note(note_id: int, body: NoteEdit):
    note = existing_note(note_id)
    fields = body.model_dump(exclude_unset=True, exclude_none=True)
    if note["kind"] == "note" and fields.get("body") == "":
        raise HTTPException(422, "A note needs some text (delete it instead)")
    if fields:
        note = notes.edit(note_id, **fields)
        notes_changed(note["paper_id"])
    return note


@router.delete("/notes/{note_id}", status_code=204)
def delete_note(note_id: int):
    note = existing_note(note_id)
    notes.delete(note_id)
    notes_changed(note["paper_id"])
    return Response(status_code=204)



# ---------- The paper's notes page: one document you write freely, with headings, lists, links ----------
class NotesDocIn(BaseModel):
    html: str = Field("", max_length=400_000)


@router.get("/papers/{paper_id}/notes-doc")
def read_notes_doc(paper_id: int):
    return {"html": get_paper(paper_id).get("notes_doc") or ""}


@router.put("/papers/{paper_id}/notes-doc")
def save_notes_doc(paper_id: int, body: NotesDocIn):
    """Kept as the page's HTML (the page cleans it when it shows it); its text goes into search and Recall."""
    from papers import db
    get_paper(paper_id)
    with db.connect() as conn:
        conn.execute("update papers set notes_doc = ? where id = ?", (body.html, paper_id))
    library.refresh_notes_text(paper_id)
    return {"ok": True}

# ---------- Comments on the notes page: threads anchored to words in it (the page keeps the anchors) ----------
class NotesCommentsIn(BaseModel):
    comments: list[dict] = Field(default_factory=list, max_length=500)


@router.get("/papers/{paper_id}/notes-comments")
def read_notes_comments(paper_id: int):
    raw = get_paper(paper_id).get("notes_comments") or ""
    try:
        return {"comments": json.loads(raw) if raw else []}
    except ValueError:
        return {"comments": []}


@router.put("/papers/{paper_id}/notes-comments")
def save_notes_comments(paper_id: int, body: NotesCommentsIn):
    from papers import db
    get_paper(paper_id)
    text = json.dumps(body.comments)
    if len(text) > 400_000:
        raise HTTPException(413, "Too many comments to keep on one page")
    with db.connect() as conn:
        conn.execute("update papers set notes_comments = ? where id = ?", (text, paper_id))
    return {"ok": True}


# ---------- The AI in the notes: writes or changes a part of the page, as it goes (NDJSON: {"text"}, {"done"}) ----------
class NotesAskIn(BaseModel):
    action: Literal["write", "improve", "shorten", "explain", "table", "chart", "diagram", "fill", "change", "comment"] = "write"
    instruction: str = Field("", max_length=4000)
    notes: str = Field("", max_length=60_000)  # the page as it is (plain text and Markdown), for context
    selection: str = Field("", max_length=20_000)  # the part to change or comment on, when there is one

    @model_validator(mode="after")
    def has_something(self):
        if not (self.instruction.strip() or self.selection.strip()):
            raise ValueError("Say what to write, or select the part to change")
        return self


@router.post("/papers/{paper_id}/notes-ai")
def ask_in_notes(paper_id: int, body: NotesAskIn):
    from papers import db
    paper = get_paper(paper_id)
    language = db.setting("language")

    def lines():
        try:
            for piece in llm.notes_stream(paper, body.action, body.instruction, body.notes, body.selection, language=language):
                if isinstance(piece, str) and piece:
                    yield json.dumps({"text": piece}) + "\n"
            yield json.dumps({"done": True}) + "\n"
        except llm.AIError as e:
            yield json.dumps({"error": str(e)}) + "\n"
    return StreamingResponse(lines(), media_type="application/x-ndjson")
