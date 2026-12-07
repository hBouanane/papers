"""Adding papers (from a PDF, a link or the library folder's Inbox) and having the AI prepare them ahead of
time, so nothing makes the reader wait later."""
import json

import httpx
from fastapi import HTTPException

from papers import db, library, llm, pdf, scholar
from papers.ai import providers
from papers.ai.errors import plain
from papers.store import (
    DESCRIBING,
    PREPARE_ERRORS,
    PREPARING,
    add_to_goal,
    ai_wrote,
    find_existing,
    get_paper,
    goal_of,
    insert_paper,
    references_section,
    save_pdf,
    update_paper,
)


def read_pdf(data: bytes) -> str:
    """The PDF's text; "" when it has no readable text layer (scanned), since it can still be viewed."""
    if not pdf.is_pdf(data):
        raise HTTPException(400, "That file isn't a PDF. Choose a .pdf file.")
    try:
        return pdf.extract_text(data)
    except Exception:
        return ""


def describe_pdf_here(data: bytes, text: str, filename: str | None) -> dict:
    """What a PDF says about itself, without the internet or the AI (so an upload never waits): its title from the
    first page's layout, its metadata or the file name. describe_later finds the rest."""
    title = pdf.title_from_spans(pdf.first_page_spans(data))
    fallback = (filename or "Untitled paper").removesuffix(".pdf")
    return {"title": title or pdf.guess_title(pdf.metadata(data), text, fallback)}


def describe_later(paper_id: int) -> None:
    """After an upload, in the background: the paper's real title, authors, year and abstract, from the identifier
    printed in it (a DOI, an arXiv id) or else from the AI reading its first page."""
    paper = get_paper(paper_id)
    text = paper["text"] or ""
    DESCRIBING.add(paper_id)
    try:
        better = None
        for identifier in pdf.find_ids(text):
            try:
                found = scholar.lookup(identifier)
            except Exception:  # noqa: BLE001  (offline, busy, or not found: the AI may still know)
                found = None
            if found:
                better = found
                break
        if not better and text:
            try:
                better = llm.paper_metadata(text[:3000])
            except llm.AIError:
                better = None
        fields = {k: v for k, v in (better or {}).items() if k in paper and k not in ("id", "text", "pdf_url") and v}
        if fields:
            update_paper(paper_id, **fields)
    finally:
        DESCRIBING.discard(paper_id)


def after_upload(paper_id: int) -> None:
    """Everything an upload doesn't wait for: the paper's details, then the AI reading it (its figures are found by
    figure_queue meanwhile)."""
    try:
        describe_later(paper_id)
    finally:
        prepare_paper(paper_id)


def describe_pdf(data: bytes, text: str, filename: str | None) -> dict:
    """Title and friends for an uploaded PDF, from the most to the least reliable source."""
    for identifier in pdf.find_ids(text):
        if found := scholar.lookup(identifier):
            return {k: v for k, v in found.items() if k != "pdf_url"}
    if text:
        try:
            if meta := {k: v for k, v in llm.paper_metadata(text[:3000]).items() if v}:
                return meta
        except llm.AIError:
            pass  # no AI configured: fall back to the layout
    title = pdf.title_from_spans(pdf.first_page_spans(data))
    fallback = (filename or "Untitled paper").removesuffix(".pdf")
    return {"title": title or pdf.guess_title(pdf.metadata(data), text, fallback)}


def store_pdf_paper(data: bytes, text: str, fields: dict, topic_id: int | None) -> int:
    """Add a paper from a PDF, or attach the PDF to the matching paper already in the library."""
    existing = find_existing(fields)
    if existing is None:
        paper_id = insert_paper({**fields, "topic_id": topic_id, "text": text})
        save_pdf(paper_id, data)
        return paper_id
    paper = get_paper(existing)
    if text and not paper["text"]:
        update_paper(existing, text=text)
    add_to_goal(existing, topic_id)  # already in the library: in this goal too, the same paper
    if not paper["has_pdf"]:
        save_pdf(existing, data)
    return existing


def find_references(paper: dict) -> list[dict]:
    """The paper's reference list: from Semantic Scholar when it knows the paper, else read from its PDF."""
    if paper["external_id"]:
        try:
            return scholar.references(paper["external_id"])
        except httpx.HTTPError:
            if not paper["text"]:
                raise
    if not paper["text"]:
        raise HTTPException(400, "This paper has no text to read references from. Upload its PDF.")
    return [{**r, "external_id": ""} for r in llm.extract_references(references_section(paper["text"]))]


def prepare_paper(paper_id: int, only: list[str] | None = None) -> None:
    """Have the AI read a paper ahead of time: the parts set to "auto" in Settings (papers/parts.py), or just `only`
    (a part asked for on the paper's page). Each is saved once; steps that fail are left for later."""
    from papers import parts
    wanted = set(only) if only is not None else set(parts.auto())
    if not providers.configured() or paper_id in PREPARING or not wanted:
        return
    PREPARING.add(paper_id)
    PREPARE_ERRORS.pop(paper_id, None)
    try:
        steps = [
            ("skim", lambda p: p["text"] and json.dumps(llm.skim(p, goal=goal_of(p)))),
            ("glossary", lambda p: p["text"] and json.dumps(llm.glossary(p, language=db.setting("language")))),
            ("quiz", lambda p: p["text"] and json.dumps(llm.quiz(p))),
            ("refs", lambda p: (p["text"] or p["external_id"]) and json.dumps(find_references(p))),
        ]
        for field, make in steps:
            paper = get_paper(paper_id)
            if paper[field] is not None or field not in wanted:
                continue
            try:
                if value := make(paper):
                    update_paper(paper_id, **{field: value})
                    if field != "refs":
                        ai_wrote(paper_id, field)
            except (llm.AIError, httpx.HTTPError, HTTPException) as e:
                # kept so the paper's page can say what happened, instead of waiting for nothing
                PREPARE_ERRORS.setdefault(paper_id, {})[field] = plain(str(getattr(e, "detail", "") or e))
            except Exception as e:  # anything else: say so too, and go on with the next part
                PREPARE_ERRORS.setdefault(paper_id, {})[field] = plain(str(e))
        if "guide" in wanted:
            start_guide_if_none(paper_id)
    finally:
        PREPARING.discard(paper_id)


def start_guide_if_none(paper_id: int) -> None:
    """Start the in-depth guide on the server, unless the paper has one or one is being written."""
    from papers.chat import jobs
    from papers.chat import store as chat_store
    paper = get_paper(paper_id)
    if paper["text"] and not chat_store.guides_for(paper_id) and not jobs.running(paper_id):
        jobs.start_guide(paper, "Write the in-depth guide to this paper.", "deep")


def missing_parts(paper: dict) -> list[str]:
    """The "auto" parts this paper doesn't have yet (and didn't fail at): made when it's opened."""
    from papers import parts
    out = [f for f in parts.auto() if f != "guide" and paper.get(f) is None and f not in PREPARE_ERRORS.get(paper["id"], {})]
    if "guide" in parts.auto() and paper.get("text"):
        from papers.chat import jobs
        from papers.chat import store as chat_store
        if not chat_store.guides_for(paper["id"]) and not jobs.running(paper["id"]) and not (jobs.last(paper["id"]) and jobs.last(paper["id"]).summary().get("error")):
            out.append("guide")
    return out


_inbox_skipped: set[tuple] = set()  # files that aren't importable; don't retry until they change


def import_inbox() -> int:
    """Import PDFs dropped into the library folder's Inbox; returns how many were added."""
    base = library.root()
    inbox = base / library.INBOX if base else None
    if not inbox or not inbox.is_dir():
        return 0
    added = 0
    for f in sorted(inbox.iterdir()):
        key = (f.name, f.stat().st_size, f.stat().st_mtime)
        if f.suffix.lower() != ".pdf" or key in _inbox_skipped:
            continue
        data = f.read_bytes()
        if not pdf.is_pdf(data):
            _inbox_skipped.add(key)
            continue
        text = read_pdf(data)
        prepare_paper(store_pdf_paper(data, text, describe_pdf(data, text, f.name), None))
        f.unlink()  # its content now lives in the library (and its folder)
        added += 1
    return added
