"""Figures are found in the background, before anyone asks for them, so the Figures tab, the overview's figure and
the guide's boxes are ready instead of waiting: one paper at a time, the most wanted first.

    OPEN     the paper you've opened, now
    NEW      a paper just added, or given a new PDF
    BACKLOG  everything else that has a PDF but no figures yet (on start, the most recently opened first), slowly

Asking for figures that are being found waits for that one job (figures.for_paper takes a lock per paper)."""
import heapq
import itertools
import os
import threading
import time

from papers import db, figures

OPEN, NEW, BACKLOG = 0, 1, 2
PAUSE = 1.0  # seconds between backlog papers, so a library of hundreds doesn't hog the computer on start

_heap: list[tuple[int, int, int]] = []  # (priority, order, paper id)
_best: dict[int, int] = {}  # paper id -> its best priority waiting
_order = itertools.count()
_ready = threading.Condition()
_worker: threading.Thread | None = None
_current: int | None = None  # the paper whose figures are being found right now


def want(paper_id: int, priority: int = NEW) -> None:
    """Find this paper's figures soon (sooner for a smaller priority). Nothing to do if they're known already."""
    if os.environ.get("PAPERS_BACKGROUND_FIGURES") == "off" or figures.known(paper_id) or not db.pdf_path(paper_id).exists():
        return
    with _ready:
        if _best.get(paper_id, BACKLOG + 1) <= priority:
            return
        _best[paper_id] = priority
        heapq.heappush(_heap, (priority, next(_order), paper_id))
        _ready.notify()
    _start()


def state(paper_id: int) -> str:
    """Where this paper's figures are: "done" (found; maybe none), "working" (being found now), "waiting" (queued),
    or "later" (not asked for yet: found when asked, or by the backlog)."""
    if figures.known(paper_id) or figures.folder(paper_id).joinpath("index.json").exists():
        return "done"
    if _current == paper_id:
        return "working"
    return "waiting" if paper_id in _best else "later"


def backlog() -> None:
    """Every paper with a PDF but no figures yet, the most recently changed (read, opened, added) first."""
    with db.connect() as conn:
        rows = conn.execute("select id from papers order by updated_at desc, id desc").fetchall()
    for r in rows:
        want(r["id"], BACKLOG)


def _start() -> None:
    global _worker
    with _ready:
        if _worker and _worker.is_alive():
            return
        _worker = threading.Thread(target=_work, name="figures", daemon=True)
        _worker.start()


def _work() -> None:
    while True:
        with _ready:
            while not _heap:
                _ready.wait()
            priority, _, paper_id = heapq.heappop(_heap)
            if _best.get(paper_id) != priority:  # a better request for it came in: that one's turn is elsewhere
                continue
            _best.pop(paper_id, None)
        global _current
        _current = paper_id
        try:
            figures.for_paper(paper_id)
        except Exception:  # noqa: BLE001  (a PDF that can't be read: no figures for it, and on to the next)
            pass
        finally:
            _current = None
        if priority == BACKLOG:
            time.sleep(PAUSE)
