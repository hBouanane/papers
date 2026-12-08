"""Comparing a goal's papers in a table: one row per paper, one column per question, every cell cited.

Each paper's row is filled in one AI call, from that paper's own passages found for each column (so a cell can only
say what its paper says, and cites the passages it comes from). Cells are kept per goal and per column, so adding a
column fills only that column, and opening the table again costs nothing.

The filling streams as NDJSON lines:
    {"type": "row", "paper_id": 3, "cells": {"Method": {"value": "...", "found": true, "sources": [{page, text}]}}}
    {"type": "done"} / {"type": "error", "error": "..."}
"""
import json

from pydantic import BaseModel

from papers import ai, db
from papers.rag import search

DEFAULT_COLUMNS = ["Problem", "Method", "Data", "Main result", "Limitations"]
# What to search a paper for, for the usual columns (a column's own words are a poor search: "Limitations").
QUERIES = {
    "problem": "the problem this paper addresses, its goal and motivation",
    "method": "we propose a method approach architecture model",
    "data": "dataset data benchmark experiments evaluated on trained on",
    "main result": "results outperform accuracy improvement state of the art achieves",
    "limitations": "limitation limitations future work however fails does not drawback",
}
MAX_COLUMNS = 8


class Cell(BaseModel):
    column: str
    value: str
    cites: list[int]
    found: bool


class Row(BaseModel):
    cells: list[Cell]


PROMPT = """Fill one row of a table comparing research papers. The row is for this paper:
<paper>{title}</paper>

Its passages (numbered):
<passages>
{listing}
</passages>

For each column below, write the cell: a short phrase or one sentence (at most 25 words), with numbers and names
exactly as the paper gives them, taken only from the passages above. In `cites`, the numbers of the passages that say
it. If the passages don't say it, set found to false, the value to "", and cites to [].
Columns: {columns}"""


def _key(topic_id: int) -> str:
    return f"compare:{topic_id}"


def saved(topic_id: int) -> dict:
    """The goal's table as kept: {"columns": [...], "cells": {paper_id: {column: cell}}}."""
    try:
        data = json.loads(db.setting(_key(topic_id)) or "{}")
    except ValueError:
        data = {}
    return {"columns": data.get("columns") or DEFAULT_COLUMNS, "cells": data.get("cells") or {}}


def _save(topic_id: int, data: dict) -> None:
    db.set_setting(_key(topic_id), json.dumps(data, ensure_ascii=False))


def _passages(paper_id: int, columns: list[str]) -> list[dict]:
    """The paper's passages for these columns, each once, the paper's opening first when little is found."""
    found, seen = [], set()
    for col in columns:
        for p in search.search(QUERIES.get(col.lower().strip(), col), limit=4, paper_ids=[paper_id])["passages"]:
            if p["id"] not in seen:
                seen.add(p["id"])
                found.append(p)
    if len(found) < 3:
        with db.connect() as conn:
            for r in conn.execute("select id, page, text from passages where paper_id = ? order by pos limit 3", (paper_id,)):
                if r["id"] not in seen:
                    seen.add(r["id"])
                    found.append(dict(r))
    return found[:16]


def row(paper: dict, columns: list[str]) -> dict:
    """One paper's cells for these columns: {column: {value, found, sources: [{page, text}]}}."""
    passages = _passages(paper["id"], columns)
    if not passages:
        return {c: {"value": "", "found": False, "sources": []} for c in columns}
    listing = "\n\n".join(f"[{i}] (page {p['page'] or '?'}) {p['text']}" for i, p in enumerate(passages, 1))
    got = ai.parse(PROMPT.format(title=paper["title"], listing=listing, columns=json.dumps(columns, ensure_ascii=False)),
                   Row, effort="low")
    by_column = {c.column.strip().lower(): c for c in got.cells}
    out = {}
    for col in columns:
        c = by_column.get(col.lower())
        cites = [n for n in (c.cites if c else []) if 0 < n <= len(passages)]
        found = bool(c and c.found and c.value.strip() and cites)  # a cell with no passage behind it isn't kept
        out[col] = {"value": c.value.strip() if found else "", "found": found,
                    "sources": [{"page": passages[n - 1]["page"], "text": passages[n - 1]["text"]} for n in cites] if found else []}
    return out


def fill(topic_id: int, papers: list[dict], columns: list[str]):
    """Fill the cells not filled yet (all of them with `redo`), one row at a time, keeping each as it's done."""
    def line(**event) -> str:
        return json.dumps(event, ensure_ascii=False) + "\n"
    columns = [c.strip()[:60] for c in columns if c.strip()][:MAX_COLUMNS] or DEFAULT_COLUMNS
    data = saved(topic_id)
    data["columns"] = columns
    _save(topic_id, data)
    try:
        for paper in papers:
            have = data["cells"].get(str(paper["id"]), {})
            missing = [c for c in columns if c not in have]
            if missing:
                have = {**have, **row(paper, missing)}
                data["cells"][str(paper["id"])] = have
                _save(topic_id, data)
            yield line(type="row", paper_id=paper["id"], cells={c: have[c] for c in columns})
        yield line(type="done")
    except Exception as e:  # noqa: BLE001  (the rows done so far are kept; the page hears what went wrong)
        from papers.ai.errors import plain
        yield line(type="error", error=plain(str(e)))


def forget(topic_id: int, column: str | None = None, paper_id: int | None = None) -> None:
    """Fill a column (or a paper's row, or the whole table) again next time."""
    data = saved(topic_id)
    for pid, cells in list(data["cells"].items()):
        if paper_id is not None and pid != str(paper_id):
            continue
        if column is None:
            data["cells"].pop(pid)
        else:
            cells.pop(column, None)
    _save(topic_id, data)
