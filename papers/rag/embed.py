"""Search by meaning (optional): each passage becomes a vector, and a question finds the passages closest to it, even
when they use other words ("attention" finds "each token weighs the others").

Off by default: keyword search needs nothing more. Settings chooses where vectors are made (setting rag_embed):
    ""          off
    "local"     a small model on this computer (BAAI/bge-small-en-v1.5, about 70 MB, downloaded once), through the
                optional fastembed package: `uv tool install "papers-app[local-search]"` (or pip). Private, offline.
    a provider  an AI provider's embeddings, through its OpenAI-compatible /embeddings: OpenAI, Gemini, Mistral,
                Ollama, LM Studio, or any compatible server, with the key already saved for it in Settings.
The model can be changed (rag_embed_model); vectors made by another model aren't used, and are made again.

Vectors are stored as float32, normalised, so closeness is a dot product. No numpy needed: a library of a few
thousand passages is compared in a fraction of a second.
"""
import array
import math
import os

import httpx

from papers import config, db
from papers.ai import providers
from papers.ai.errors import AIError

DEFAULT_MODEL = {"openai": "text-embedding-3-small", "gemini": "text-embedding-004", "mistral": "mistral-embed",
                 "openrouter": "openai/text-embedding-3-small", "ollama": "nomic-embed-text", "local": "BAAI/bge-small-en-v1.5"}
CAN_EMBED = ["openai", "gemini", "mistral", "openrouter", "ollama", "lmstudio", "custom"]  # providers with /embeddings
BATCH = 64


def mode() -> str:
    return db.setting("rag_embed") or ""


def model_name() -> str:
    """The embedding model in use, prefixed by where it runs (vectors from another model aren't comparable)."""
    m = mode()
    if not m:
        return ""
    return f"{m}:{db.setting('rag_embed_model') or DEFAULT_MODEL.get(m, '')}"


def local_available() -> bool:
    try:
        import fastembed  # noqa: F401
        return True
    except ImportError:
        return False


_local_model = None


def _local(texts: list[str]) -> list[list[float]]:
    global _local_model
    if not local_available():
        raise AIError('Search by meaning on this computer needs one more package: run  uv tool install "papers-app[local-search]"'
                      '  (or  pip install "papers-app[local-search]"), then start Papers again.')
    if _local_model is None:
        from fastembed import TextEmbedding
        _local_model = TextEmbedding(db.setting("rag_embed_model") or DEFAULT_MODEL["local"],
                                     cache_dir=str(config.data_dir() / "models"))
    return [list(map(float, v)) for v in _local_model.embed(texts)]


def _provider(pid: str, texts: list[str]) -> list[list[float]]:
    preset = providers.BY_ID.get(pid)
    if not preset or pid not in CAN_EMBED:
        raise AIError("Choose where search by meaning runs in Settings.")
    base = (providers.provider_setting("ai_base_url", pid) or preset["base_url"]).rstrip("/")
    key = providers.provider_setting("ai_key", pid) or (os.environ.get("OPENAI_API_KEY", "") if pid == "openai" else "")
    model = db.setting("rag_embed_model") or DEFAULT_MODEL.get(pid, "")
    if not base or not model:
        raise AIError(f"Set the address and the embedding model for {preset['name']} in Settings.")
    if preset["key"] and not key:
        raise AIError(f"Search by meaning through {preset['name']} needs its API key: paste it in Settings, AI, "
                      "Finds passages by meaning (the same key works for answers).")
    try:
        r = httpx.post(f"{base}/embeddings", json={"model": model, "input": texts},
                       headers={"Authorization": f"Bearer {key}"} if key else {}, timeout=httpx.Timeout(120, connect=10))
    except httpx.HTTPError as e:
        raise AIError(f"Couldn't reach {preset['name']} for search by meaning. Is it running? ({e})") from e
    if r.status_code >= 400:
        raise AIError(f"{preset['name']} couldn't make embeddings with {model} ({r.status_code}): {r.text[:200]}")
    data = sorted(r.json().get("data", []), key=lambda d: d.get("index", 0))
    return [d["embedding"] for d in data]


def vectors(texts: list[str]) -> list[bytes]:
    """The texts as normalised float32 vectors (bytes), made where Settings says."""
    m = mode()
    raw = _local(texts) if m == "local" else _provider(m, texts)
    out = []
    for v in raw:
        n = math.sqrt(sum(x * x for x in v)) or 1.0
        out.append(array.array("f", (x / n for x in v)).tobytes())
    return out


def embed_paper(paper_id: int) -> int:
    """Vectors for the paper's passages that don't have one from the current model. Returns how many were made."""
    model = model_name()
    if not model:
        return 0
    with db.connect() as conn:
        todo = conn.execute("select p.id, p.text from passages p left join passage_vectors v on v.passage_id = p.id"
                            " where p.paper_id = ? and (v.model is null or v.model != ?) order by p.pos", (paper_id, model)).fetchall()
    made = 0
    for i in range(0, len(todo), BATCH):
        chunk = todo[i:i + BATCH]
        vecs = vectors([r["text"] for r in chunk])
        with db.connect() as conn:
            conn.executemany("insert or replace into passage_vectors (passage_id, model, vec) values (?, ?, ?)",
                             [(r["id"], model, v) for r, v in zip(chunk, vecs)])
        made += len(chunk)
    return made


def closest(question: str, limit: int = 60, paper_ids: list[int] | None = None) -> list[tuple[int, float]]:
    """The passages closest in meaning to the question: [(passage id, similarity)], best first. Empty when off."""
    model = model_name()
    if not model:
        return []
    q = array.array("f")
    q.frombytes(vectors([question])[0])
    where, args = "v.model = ?", [model]
    if paper_ids:
        where += f" and p.paper_id in ({','.join('?' * len(paper_ids))})"
        args += paper_ids
    with db.connect() as conn:
        rows = conn.execute(f"select v.passage_id, v.vec from passage_vectors v join passages p on p.id = v.passage_id"
                            f" where {where}", args).fetchall()
    scored = []
    for r in rows:
        v = array.array("f")
        v.frombytes(r["vec"])
        if len(v) == len(q):
            scored.append((r["passage_id"], sum(a * b for a, b in zip(q, v))))
    scored.sort(key=lambda x: -x[1])
    return scored[:limit]
