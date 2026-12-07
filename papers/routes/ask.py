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
    history: list[dict] = []  # the conversation so far, [{q, a}], the last few: a follow-up reads in its light


class SearchSetup(BaseModel):
    meaning: str = ""  # "" (keywords only), "local", or a provider id that has embeddings
    model: str = ""  # the embedding model; empty: the usual one for that choice
    key: str | None = None  # an API key for that provider (the same one its chat uses: one key per provider)


@router.get("/search")
def search_passages(q: str, limit: int = 10):
    """The passages that best match, instantly, without the AI."""
    return search.search(q, limit=min(max(limit, 1), 30))


@router.post("/ask")
def ask(body: AskIn):
    """An answer from your papers, citing the passages it uses (NDJSON, as it's written)."""
    history = [{"q": str(h.get("q", ""))[:500], "a": str(h.get("a", ""))[:1500]} for h in body.history[-3:] if isinstance(h, dict)]
    return StreamingResponse(answer.ask(body.question, body.paper_ids, history), media_type="application/x-ndjson")


@router.get("/index")
def index_status():
    """How far the library index is, how it searches, and the choices for search by meaning."""
    keys_saved = {p["id"] for p in providers.PROVIDERS if providers.provider_setting("ai_key", p["id"])}
    choices = [{"id": "local", "name": "Papers' own small model", "ready": embed.local_available(),
                "model": embed.DEFAULT_MODEL["local"], "install": 'uv tool install "papers-app[local-search]"'}]
    for pid in embed.CAN_EMBED:
        preset = providers.BY_ID[pid]
        ready = not preset["key"] or pid in keys_saved
        choices.append({"id": pid, "name": preset["name"], "ready": ready, "model": embed.DEFAULT_MODEL.get(pid, ""),
                        "needs_key": preset["key"]})
    return {**passages.status(), "choices": choices, "chosen_model": db.setting("rag_embed_model") or "",
            "chosen": bool(db.setting("rag_embed")), "stored": embed.stored(), "installing": _installing["state"]}


@router.put("/index")
def set_search(body: SearchSetup):
    """Choose how the library is searched; when meaning search changes, passages get new vectors in the background."""
    if body.meaning and body.meaning != "local" and body.meaning not in embed.CAN_EMBED:
        from fastapi import HTTPException
        raise HTTPException(400, "That provider can't search by meaning.")
    if body.key is not None and body.meaning and body.meaning != "local":
        from papers import keys
        keys.put(f"ai_key:{body.meaning}", body.key.strip())
    before = embed.model_name()
    db.set_setting("rag_embed", body.meaning or "off")  # chosen: keywords only stays so
    db.set_setting("rag_embed_model", body.model.strip())
    passages.state["error"] = ""  # an old error belongs to the old choice
    preset = providers.BY_ID.get(body.meaning)
    ready = body.meaning == "local" and embed.local_available() or bool(preset) and (
        not preset["key"] or bool(providers.provider_setting("ai_key", body.meaning)))
    if embed.model_name() and ready and (embed.model_name() != before or body.key):
        passages.index_all()  # vectors for every passage, in the background (not before it can work)
    return index_status()


@router.get("/index/models")
def embedding_models():
    """The models the chosen search provider offers (those that look like embedding models first)."""
    import httpx

    from papers.ai.errors import AIError
    pid = embed.mode()
    preset = providers.BY_ID.get(pid)
    if not preset:
        return {"models": [embed.DEFAULT_MODEL["local"], "BAAI/bge-base-en-v1.5", "sentence-transformers/all-MiniLM-L6-v2"] if pid == "local" else []}
    base = (providers.provider_setting("ai_base_url", pid) or preset["base_url"]).rstrip("/")
    key = providers.provider_setting("ai_key", pid)
    try:
        r = httpx.get(f"{base}/models", headers={"Authorization": f"Bearer {key}"} if key else {}, timeout=20)
        r.raise_for_status()
        names = [m.get("id") or m.get("name") for m in r.json().get("data", r.json().get("models", []))]
    except Exception as e:  # noqa: BLE001
        raise AIError(f"Couldn't list {preset['name']}'s models: {e}") from e
    names = [n.removeprefix("models/") for n in names if n]
    return {"models": sorted(names, key=lambda n: ("embed" not in n.lower(), n))}


_installing = {"state": ""}  # "", "working", "done", or an error in plain words


@router.post("/index/install-local")
def install_local():
    """Install Papers' own small model's package (fastembed) into this Papers, in the background; then it's the default."""
    import subprocess
    import sys
    import threading
    if embed.local_available():
        return index_status()

    def work():
        _installing["state"] = "working"
        tries = [[sys.executable, "-m", "pip", "install", "fastembed>=0.4"]]
        import shutil
        if uv := shutil.which("uv"):
            tries.append([uv, "pip", "install", "--python", sys.executable, "fastembed>=0.4"])
        last = ""
        for cmd in tries:
            try:
                r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
            except (OSError, subprocess.TimeoutExpired) as e:
                last = str(e)
                continue
            if r.returncode == 0:
                import importlib
                importlib.invalidate_caches()
                _installing["state"] = "done"
                if not db.setting("rag_embed") or db.setting("rag_embed") == "local":
                    passages.index_all()  # now its vectors, in the background
                return
            last = (r.stderr or r.stdout)[-300:]
        _installing["state"] = f"It couldn't be installed here: {last.strip() or 'no installer found'}. Run: uv tool install \"papers-app[local-search]\""
    threading.Thread(target=work, name="install-local-search", daemon=True).start()
    return index_status()


@router.delete("/index/models/{model:path}")
def forget_model(model: str):
    """Free the space of one model's vectors (they're made again if you choose it again)."""
    return {"forgotten": embed.forget_model(model), **index_status()}


@router.post("/index/rebuild")
def rebuild():
    """Cut every paper into passages again (and give them vectors), in the background."""
    with db.connect() as conn:
        conn.execute("delete from settings where key like 'rag_hash:%'")
    passages.index_all()
    return index_status()
