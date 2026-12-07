"""Each paper cut into short passages, each with the page it's on, for keyword and meaning search.

A passage is about 900 characters, cut at sentence ends, with a little overlap so an idea split across two still
reads whole in one. Pages come from the PDF (each page read on its own); a paper without one gets its abstract and
text, without pages. A paper is cut again only when its text changes (the text's hash is kept).

`index_soon(paper_id)` asks for it in the background (one paper at a time); `index_all()` does every paper, on start.
"""
import hashlib
import io
import re
import threading

from papers import db

SIZE, OVERLAP = 900, 150


def _pages(paper: dict) -> list[tuple[int | None, str]]:
    """The paper's text page by page: [(page number, text)]; one block without a page when there's no PDF."""
    path = db.pdf_path(paper["id"])
    if path.exists():
        try:
            from pypdf import PdfReader

            from papers.pdf import reflow
            reader = PdfReader(io.BytesIO(path.read_bytes()))
            pages = [(n, reflow((page.extract_text() or "").replace("\x00", ""))) for n, page in enumerate(reader.pages, 1)]
            if sum(len(t) for _, t in pages) > 200:
                return pages
        except Exception:  # noqa: BLE001  (a PDF pypdf can't read page by page: the stored text, without pages)
            pass
    text = "\n\n".join(x for x in (paper.get("abstract") or "", paper.get("text") or "") if x.strip())
    return [(None, text)] if text.strip() else []


def split(text: str, size: int = SIZE, overlap: int = OVERLAP) -> list[str]:
    """Passages of about `size` characters, cut at sentence ends, each starting with the end of the one before."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n{2,}", re.sub(r"[ \t]+", " ", text)) if s.strip()]
    pieces = []
    for s in sentences:  # one huge "sentence" (a table, a list without full stops): cut it plainly
        while len(s) > size:
            pieces.append(s[:size])
            s = s[size:]
        pieces.append(s)
    out, current = [], []
    for s in pieces:
        if current and sum(len(x) + 1 for x in current) + len(s) > size:
            out.append(" ".join(current))
            carry = []  # the next passage starts with the last whole sentences, up to `overlap` characters
            for x in reversed(current):
                if sum(len(y) + 1 for y in carry) + len(x) > overlap:
                    break
                carry.insert(0, x)
            current = carry
        current.append(s)
    if current and (not out or " ".join(current) != out[-1]):
        out.append(" ".join(current))
    return [p for p in out if len(p) > 40]


REFERENCES = re.compile(r"(?m)^\s*(?:\d+\.?\s*)?(references|bibliography|works cited|literature cited)\s*$", re.I)


def _main_text(pages: list[tuple[int | None, str]]) -> list[tuple[int | None, str]]:
    """The pages up to the reference list (references answer nothing, and crowd out the passages that do)."""
    out = []
    for n, (page, text) in enumerate(pages):
        m = REFERENCES.search(text)
        if m and n > 0:  # a heading "References" after the first page: the rest is the bibliography (and appendices)
            out.append((page, text[:m.start()]))
            break
        out.append((page, text))
    return out


def noise(text: str) -> bool:
    """A passage that's mostly numbers or citations (a figure's axis labels, a table, a stray bit of references)."""
    letters = sum(c.isalpha() for c in text)
    digits = sum(c.isdigit() for c in text)
    cites = len(re.findall(r"arXiv|preprint|In Proceedings|et al\.|\b(?:19|20)\d\d\b", text))
    return letters < 0.6 * len(text) or digits > 0.12 * len(text) or cites >= 6


def _hash(paper: dict) -> str:
    has_pdf = db.pdf_path(paper["id"]).exists()
    return hashlib.sha1(f"{has_pdf}|{paper.get('abstract') or ''}|{paper.get('text') or ''}".encode()).hexdigest()[:16]


def index_paper(paper_id: int, force: bool = False) -> int:
    """Cut the paper into passages (when its text changed), then give them vectors if search by meaning is on.
    Returns how many passages it has."""
    with db.connect() as conn:
        paper = db.row_to_dict(conn.execute("select id, title, abstract, text from papers where id = ?", (paper_id,)).fetchone())
    if not paper:
        return 0
    key = f"rag_hash:{paper_id}"
    digest = _hash(paper)
    if force or db.setting(key) != digest:
        rows = [(page, text) for page, block in _main_text(_pages(paper)) for text in split(block) if not noise(text)]
        with db.connect() as conn:
            old = [r["id"] for r in conn.execute("select id from passages where paper_id = ?", (paper_id,))]
            if old:
                marks = ",".join("?" * len(old))
                conn.execute(f"delete from passages_fts where rowid in ({marks})", old)
                conn.execute(f"delete from passage_vectors where passage_id in ({marks})", old)
                conn.execute("delete from passages where paper_id = ?", (paper_id,))
            for pos, (page, text) in enumerate(rows):
                pid = conn.execute("insert into passages (paper_id, page, pos, text) values (?, ?, ?, ?)",
                                   (paper_id, page, pos, text)).lastrowid
                conn.execute("insert into passages_fts (rowid, text) values (?, ?)", (pid, text))
        db.set_setting(key, digest)
    from papers.rag import embed
    embed.embed_paper(paper_id)
    with db.connect() as conn:
        return conn.execute("select count(*) from passages where paper_id = ?", (paper_id,)).fetchone()[0]


def forget(paper_id: int) -> None:
    """A deleted paper's passages go with it."""
    with db.connect() as conn:
        ids = [r["id"] for r in conn.execute("select id from passages where paper_id = ?", (paper_id,))]
        if ids:
            marks = ",".join("?" * len(ids))
            conn.execute(f"delete from passages_fts where rowid in ({marks})", ids)
            conn.execute(f"delete from passage_vectors where passage_id in ({marks})", ids)
        conn.execute("delete from passages where paper_id = ?", (paper_id,))
        conn.execute("delete from settings where key = ?", (f"rag_hash:{paper_id}",))


# ---------- In the background: one paper at a time ----------
_wanted: list[int] = []
_ready = threading.Condition()
_worker: threading.Thread | None = None
state = {"working": None, "error": ""}  # the paper being indexed now; the last error, in plain words


def index_soon(paper_id: int) -> None:
    import os
    if os.environ.get("PAPERS_BACKGROUND_INDEX") == "off":  # tests index by hand
        return
    with _ready:
        if paper_id not in _wanted:
            _wanted.append(paper_id)
        _ready.notify()
    _start()


def index_all() -> None:
    """Every paper (on start, and after search by meaning is turned on or its model changes)."""
    with db.connect() as conn:
        ids = [r["id"] for r in conn.execute("select id from papers order by updated_at desc")]
    for pid in ids:
        index_soon(pid)


def _start() -> None:
    global _worker
    with _ready:
        if _worker and _worker.is_alive():
            return
        _worker = threading.Thread(target=_work, name="library-index", daemon=True)
        _worker.start()


def _work() -> None:
    while True:
        with _ready:
            while not _wanted:
                _ready.wait()
            paper_id = _wanted.pop(0)
        state["working"] = paper_id
        try:
            index_paper(paper_id)
            state["error"] = ""
        except Exception as e:  # noqa: BLE001  (said in Settings in plain words; keyword search still works)
            from papers.ai.errors import plain
            state["error"] = plain(str(e))
        finally:
            state["working"] = None


def status() -> dict:
    """How far the library index is: papers with passages, passages, and those with vectors (for the current model)."""
    from papers.rag import embed
    model = embed.model_name()
    with db.connect() as conn:
        papers_total = conn.execute("select count(*) from papers where coalesce(archived, 0) = 0").fetchone()[0]
        papers_done = conn.execute("select count(distinct paper_id) from passages").fetchone()[0]
        passages = conn.execute("select count(*) from passages").fetchone()[0]
        vectors = conn.execute("select count(*) from passage_vectors where model = ?", (model,)).fetchone()[0] if model else 0
    return {"papers": papers_total, "indexed": papers_done, "passages": passages, "vectors": vectors,
            "meaning": embed.mode(), "model": model, "working": state["working"] is not None or bool(_wanted),
            "waiting": len(_wanted), "error": state["error"]}


def paper_state(paper_id: int) -> str:
    """Where one paper is in the library's index, for its "Getting it ready" list: "done" (its passages, and their
    vectors when search by meaning is on), "working", "waiting", or "none" (nothing to index: no text)."""
    from papers.rag import embed
    if state["working"] == paper_id:
        return "working"
    if paper_id in _wanted:
        return "waiting"
    model = embed.model_name()
    with db.connect() as conn:
        n = conn.execute("select count(*) from passages where paper_id = ?", (paper_id,)).fetchone()[0]
        if not n:
            has_text = conn.execute("select length(coalesce(text, '')) + length(coalesce(abstract, '')) from papers where id = ?",
                                    (paper_id,)).fetchone()[0]
            return "waiting" if has_text else "none"
        if model:
            done = conn.execute("select count(*) from passage_vectors v join passages p on p.id = v.passage_id"
                                " where p.paper_id = ? and v.model = ?", (paper_id, model)).fetchone()[0]
            if done < n:
                return "waiting"
    return "done"
