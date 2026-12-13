"""Search by meaning (optional): each passage becomes a vector, and a question finds the passages closest to it, even
when they use other words ("attention" finds "each token weighs the others").

Settings chooses where vectors are made (setting rag_embed). Not chosen yet: Papers' own model when it's installed,
keywords only otherwise (never a provider: that's only by choice). Keyword search always works, with nothing more.
    "off"       keywords only, chosen
    "local"     a small model on this computer (BAAI/bge-small-en-v1.5, about 70 MB, downloaded once), through the
                optional fastembed package: `uv tool install "papers-app[local-search]"` (or pip). Private, offline.
    a provider  an AI provider's embeddings, through its OpenAI-compatible /embeddings: OpenAI, Gemini, Mistral,
                Ollama, LM Studio, or any compatible server, with the key already saved for it in Settings.
The model can be changed (rag_embed_model). Vectors are kept per model (passage_vectors: one per passage and model):
switching back to a model, or turning search by meaning off and on, reuses what was made; nothing is made twice.
`stored()` says what's kept for which model; `forget_model()` frees the space of one you won't use again.

Vectors are stored as float32, normalised, so closeness is a dot product: with numpy when it's there (it comes with
Papers' own model; tens of thousands of passages in milliseconds), in plain Python otherwise (a few thousand in a
fraction of a second). No separate vector database: they live in the library's SQLite file.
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
# The models Papers' own search can run on this computer (all through fastembed, downloaded once when chosen), from the
# smallest to the best. Each works as is for both passages and questions (no prefixes to add).
LOCAL_MODELS = [
    {"id": "BAAI/bge-small-en-v1.5", "mb": 67, "group": "English", "note": "Small and good. The default."},
    {"id": "sentence-transformers/all-MiniLM-L6-v2", "mb": 90, "group": "English", "note": "The fastest; a little less exact."},
    {"id": "jinaai/jina-embeddings-v2-small-en", "mb": 120, "group": "English", "note": "Small, and reads long passages whole."},
    {"id": "BAAI/bge-base-en-v1.5", "mb": 210, "group": "English", "note": "Better matches, still quick."},
    {"id": "mixedbread-ai/mxbai-embed-large-v1", "mb": 640, "group": "English", "note": "Among the best; slower to read a paper."},
    {"id": "BAAI/bge-large-en-v1.5", "mb": 1200, "group": "English", "note": "Large and exact; slower to read a paper."},
    {"id": "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2", "mb": 220, "group": "Many languages",
     "note": "About 50 languages: ask in yours, find it in English."},
    {"id": "sentence-transformers/paraphrase-multilingual-mpnet-base-v2", "mb": 1000, "group": "Many languages",
     "note": "About 50 languages, more exact."},
]
BATCH = 64


def mode() -> str:
    """Where vectors are made now: "local", a provider id, or "" for keywords only."""
    chosen = db.setting("rag_embed")
    if chosen == "off":
        return ""
    if chosen:
        return chosen
    return "local" if local_available() else ""  # not chosen yet: Papers' own model when it's there


def model_name() -> str:
    """The embedding model in use, prefixed by where it runs (vectors from another model aren't comparable)."""
    m = mode()
    if not m:
        return ""
    return f"{m}:{db.setting('rag_embed_model') or DEFAULT_MODEL.get(m, '')}"


def local_available() -> bool:
    import importlib.util
    if os.environ.get("PAPERS_LOCAL_EMBED") == "off":  # tests: never download a model
        return False
    return importlib.util.find_spec("fastembed") is not None


_local_model = None, ""  # the model loaded, and its name (choosing another loads that one)


def _local(texts: list[str]) -> list[list[float]]:
    global _local_model
    if not local_available():
        raise AIError('Search by meaning on this computer needs one more package: run  uv tool install "papers-app[local-search]"'
                      '  (or  pip install "papers-app[local-search]"), then start Papers again.')
    name = db.setting("rag_embed_model") or DEFAULT_MODEL["local"]
    if _local_model[1] != name:
        from fastembed import TextEmbedding
        _local_model = TextEmbedding(name, cache_dir=str(config.data_dir() / "models")), name
    return [list(map(float, v)) for v in _local_model[0].embed(texts)]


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
        todo = conn.execute("select p.id, p.text from passages p left join passage_vectors v on v.passage_id = p.id and v.model = ?"
                            " where p.paper_id = ? and v.passage_id is null order by p.pos", (model, paper_id)).fetchall()
    made = 0
    for i in range(0, len(todo), BATCH):
        chunk = todo[i:i + BATCH]
        vecs = vectors([r["text"] for r in chunk])
        with db.connect() as conn:
            conn.executemany("insert or ignore into passage_vectors (passage_id, model, vec) values (?, ?, ?)",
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
    if not rows:
        return []
    try:  # numpy: all the vectors at once
        import numpy as np
        qv = np.frombuffer(q.tobytes(), dtype=np.float32)
        same = [r for r in rows if len(r["vec"]) == len(qv) * 4]
        if not same:
            return []
        m = np.frombuffer(b"".join(r["vec"] for r in same), dtype=np.float32).reshape(len(same), len(qv))
        sims = m @ qv
        best = np.argsort(-sims)[:limit]
        return [(same[i]["passage_id"], float(sims[i])) for i in best]
    except ImportError:
        pass
    scored = []
    for r in rows:
        v = array.array("f")
        v.frombytes(r["vec"])
        if len(v) == len(q):
            scored.append((r["passage_id"], sum(a * b for a, b in zip(q, v))))
    scored.sort(key=lambda x: -x[1])
    return scored[:limit]


def stored() -> list[dict]:
    """What's kept, per model: how many passages have its vectors, and the space they take."""
    with db.connect() as conn:
        rows = conn.execute("select model, count(*) as passages, sum(length(vec)) as bytes from passage_vectors group by model").fetchall()
    return [{"model": r["model"], "passages": r["passages"], "bytes": r["bytes"] or 0} for r in rows]


def forget_model(model: str) -> int:
    """Delete one model's vectors (to free their space). Returns how many went."""
    with db.connect() as conn:
        return conn.execute("delete from passage_vectors where model = ?", (model,)).rowcount


def install_local() -> tuple[bool, str]:
    """Install Papers' own small model's package (fastembed) into this Papers: (it worked, why not in plain words)."""
    import importlib
    import shutil
    import subprocess
    import sys
    tries = [[sys.executable, "-m", "pip", "install", "fastembed>=0.4"]]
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
            importlib.invalidate_caches()
            return True, ""
        last = (r.stderr or r.stdout)[-300:]
    return False, (f"It couldn't be installed here: {last.strip() or 'no installer found'}. "
                   'Run: uv tool install "papers-app[local-search]"')
