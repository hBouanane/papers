"""The in-depth guide is written by the server, not by the page that asked for it: it goes on when you leave the page,
reload it, or open another paper, for as long as Papers runs. A page watches a job (from its first line, so a page
opened later catches up) and can stop watching without stopping it.

One job per paper at a time. A guide that fails, or is stopped, leaves no conversation behind: only its error, shown
by the guide view with a way to try again."""
import threading
import time
from collections.abc import Iterator

from papers.chat import answer, store


class Job:
    def __init__(self, paper_id: int, conversation_id: int):
        self.paper_id, self.conversation_id = paper_id, conversation_id
        self.lines: list[str] = []
        self.done = False
        self.error = ""
        self.message_id: int | None = None
        self.started = time.time()
        self._changed = threading.Condition()

    def add(self, line: str) -> None:
        with self._changed:
            self.lines.append(line)
            self._changed.notify_all()

    def finish(self) -> None:
        with self._changed:
            self.done = True
            self._changed.notify_all()

    def follow(self, idle: float = 15) -> Iterator[str]:
        """Every line so far, then each new one as it comes; a blank line now and then keeps the connection open."""
        at = 0
        while True:
            with self._changed:
                if at >= len(self.lines) and not self.done:
                    self._changed.wait(idle)
                new, finished = self.lines[at:], self.done
            at += len(new)
            if new:
                yield from new
            elif not finished:
                yield "\n"  # still writing
            if finished and at >= len(self.lines):
                return

    def summary(self) -> dict:
        return {"conversation_id": self.conversation_id, "started": self.started, "done": self.done,
                "error": self.error, "message_id": self.message_id}


_jobs: dict[int, Job] = {}  # paper id -> its guide job (running, or the last one, for its result)
_lock = threading.Lock()


def running(paper_id: int) -> Job | None:
    job = _jobs.get(paper_id)
    return job if job and not job.done else None


def last(paper_id: int) -> Job | None:
    return _jobs.get(paper_id)


def start_guide(paper: dict, content: str, depth: str = "deep") -> Job:
    """Start writing a guide for this paper, or return the one already being written."""
    with _lock:
        if job := running(paper["id"]):
            return job
        c = store.create(paper["id"])
        mine = store.add_message(c["id"], "user", kind="guide", content=content, meta={"attachments": [], "depth": depth})
        job = _jobs[paper["id"]] = Job(paper["id"], c["id"])
    job.add(answer.line(type="conversation", conversation={"id": c["id"], "paper_id": paper["id"]}))
    job.add(answer.line(type="user", message=mine))
    threading.Thread(target=_write, args=(job, paper), name=f"guide-{paper['id']}", daemon=True).start()
    return job


def _write(job: Job, paper: dict) -> None:
    import json
    try:
        for line in answer.reply(job.conversation_id, paper):
            job.add(line)
            event = json.loads(line)
            if event.get("type") == "done":
                job.message_id = event["message"]["id"]
            elif event.get("type") == "error":
                job.error = event.get("error") or "The guide couldn't be written."
    except Exception as e:  # noqa: BLE001  (whatever it is, the page must hear about it)
        from papers.ai.errors import plain
        job.error = plain(str(e))
        job.add(answer.line(type="error", error=job.error))
    finally:
        if job.message_id is None:  # failed or stopped: no conversation left behind, only the error on the job
            store.delete(job.conversation_id)
        job.finish()


def drop_failed_guides() -> int:
    """Conversations left by guides that never finished (before jobs, or when Papers stopped mid-way). On start."""
    from papers import db
    with db.connect() as conn:
        ids = [r["id"] for r in conn.execute(
            "select c.id from conversations c where exists (select 1 from messages m where m.conversation_id = c.id"
            " and m.role = 'user' and m.kind = 'guide') and not exists (select 1 from messages m where"
            " m.conversation_id = c.id and m.role = 'assistant' and m.status = 'done')"
            " and (select count(*) from messages m where m.conversation_id = c.id) <= 2").fetchall()]
    for cid in ids:
        store.delete(cid)
    return len(ids)
