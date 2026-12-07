"""Ask your whole library (papers/rag/): search its passages, get an answer citing them, and choose how it searches."""
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from papers import db
from papers.ai import providers
from papers.rag import answer, embed, passages, search

router = APIRouter(prefix="/api/library", tags=["ask"])


class AskIn(BaseModel):
    question: str
    paper_ids: list[int] | None = None  # only these papers (a goal's, say); all when left out


class SearchSetup(BaseModel):
    meaning: str = ""  # "" (keywords only), "local", or a provider id that has embeddings
    model: str = ""  # the embedding model; empty: the usual one for that choice


@router.get("/search")
def search_passages(q: str, limit: int = 10):
    """The passages that best match, instantly, without the AI."""
    return search.search(q, limit=min(max(limit, 1), 30))


@router.post("/ask")
def ask(body: AskIn):
    """An answer from your papers, citing the passages it uses (NDJSON, as it's written)."""
    return StreamingResponse(answer.ask(body.question, body.paper_ids), media_type="application/x-ndjson")


@router.get("/index")
def index_status():
    """How far the library index is, how it searches, and the choices for search by meaning."""
    keys_saved = {p["id"] for p in providers.PROVIDERS if providers.provider_setting("ai_key", p["id"])}
    choices = [{"id": "local", "name": "On this computer", "ready": embed.local_available(),
                "model": embed.DEFAULT_MODEL["local"], "install": 'uv tool install "papers-app[local-search]"'}]
    for pid in embed.CAN_EMBED:
        preset = providers.BY_ID[pid]
        ready = not preset["key"] or pid in keys_saved
        choices.append({"id": pid, "name": preset["name"], "ready": ready, "model": embed.DEFAULT_MODEL.get(pid, ""),
                        "needs_key": preset["key"]})
    return {**passages.status(), "choices": choices, "chosen_model": db.setting("rag_embed_model") or ""}


@router.put("/index")
def set_search(body: SearchSetup):
    """Choose how the library is searched; when meaning search changes, passages get new vectors in the background."""
    if body.meaning and body.meaning != "local" and body.meaning not in embed.CAN_EMBED:
        from fastapi import HTTPException
        raise HTTPException(400, "That provider can't search by meaning.")
    before = embed.model_name()
    db.set_setting("rag_embed", body.meaning)
    db.set_setting("rag_embed_model", body.model.strip())
    if embed.model_name() and embed.model_name() != before:
        passages.index_all()
    return index_status()


@router.post("/index/rebuild")
def rebuild():
    """Cut every paper into passages again (and give them vectors), in the background."""
    with db.connect() as conn:
        conn.execute("delete from settings where key like 'rag_hash:%'")
    passages.index_all()
    return index_status()
