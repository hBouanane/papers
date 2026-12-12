import json
import sqlite3
from pathlib import Path

from papers import config

SCHEMA = """
create table if not exists topics (
    id integer primary key,
    goal text not null,
    created_at text default current_timestamp
);
create table if not exists papers (
    id integer primary key,
    topic_id integer references topics(id),
    title text not null,
    authors text default '',
    year integer,
    abstract text default '',
    url text default '',
    pdf_url text default '',
    external_id text default '',
    text text default '',
    skim text,
    status text default 'new',
    progress real default 0,
    position real default 0,
    understanding real,
    quiz text,
    source_paper_id integer references papers(id),
    updated_at text default current_timestamp
);
-- Which goals a paper is in: a paper is stored once and can be in several goals (papers.topic_id keeps the first,
-- for what shows one goal). Kept by store.set_goals / add_to_goal.
create table if not exists paper_goals (
    paper_id integer not null references papers(id) on delete cascade,
    topic_id integer not null references topics(id) on delete cascade,
    added_at text default current_timestamp,
    primary key (paper_id, topic_id)
);
-- Ask your library (papers/rag/): every paper cut into passages with their page, searched by keywords (passages_fts)
-- and, when it's turned on, by meaning (passage_vectors: one vector per passage, made by the model named).
create table if not exists passages (
    id integer primary key,
    paper_id integer not null references papers(id) on delete cascade,
    page integer,
    pos integer not null,
    text text not null
);
create index if not exists passages_paper on passages(paper_id);
create virtual table if not exists passages_fts using fts5(text, tokenize = 'porter unicode61');
create table if not exists passage_vectors (
    passage_id integer not null references passages(id) on delete cascade,
    model text not null,
    vec blob not null,
    primary key (passage_id, model)
);
-- Reading time per day (streak.py): for the daily goal and streaks.
create table if not exists reading_days (
    day text primary key,
    seconds integer not null default 0,
    slices integer not null default 0
);
create virtual table if not exists papers_fts using fts5(title, abstract, text, summary);
create table if not exists settings (key text primary key, value text);
create table if not exists explanations (
    id integer primary key,
    paper_id integer references papers(id),
    passage text not null,
    question text default '',
    answer text not null,
    created_at text default current_timestamp
);
create table if not exists notes (
    id integer primary key,
    paper_id integer references papers(id),
    kind text default 'note',
    body text default '',
    quote text default '',
    color text default 'yellow',
    page integer,
    position real default 0,
    anchor text,
    created_at text default current_timestamp,
    updated_at text default current_timestamp
);
"""



def connect() -> sqlite3.Connection:
    path = config.db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    return conn


def setting(key: str) -> str:
    """A value saved in Settings ("" when unset)."""
    with connect() as conn:
        row = conn.execute("select value from settings where key = ?", (key,)).fetchone()
    return (row["value"] if row else "") or ""


def set_setting(key: str, value: str) -> None:
    with connect() as conn:
        conn.execute("insert or replace into settings (key, value) values (?, ?)", (key, value))


def pdf_path(paper_id: int) -> Path:
    return config.data_dir() / "pdfs" / f"{paper_id}.pdf"


# Columns added after the first release; created on startup when missing.
NEW_COLUMNS = {"refs": "text", "read_slices": "text", "mirror_path": "text", "archived": "integer default 0",
               "review_step": "integer default 0", "review_due": "text",
               "notes": "text default ''", "notes_mirror": "text", "glossary": "text",
               "made_by": "text", "notes_doc": "text default ''",
               "notes_comments": "text default ''", "read_seconds": "integer default 0"}  # read_seconds: real reading time on it  # made_by: which model wrote the key points, words and questions ({skim: {model, provider}, ...})
JSON_FIELDS = ("skim", "quiz", "refs", "glossary", "made_by")


EXPLANATION_COLUMNS = {"mode": "text default 'explain'"}
NOTE_COLUMNS = {"source": "text default ''"}  # 'ai': made by the AI in Deep mode (marked as such)


def init():
    with connect() as conn:
        conn.executescript(SCHEMA)
        for table, columns in (("papers", NEW_COLUMNS), ("explanations", EXPLANATION_COLUMNS), ("notes", NOTE_COLUMNS),
                               ("reading_days", {"papers": "integer not null default 0"})):  # papers: finished that day
            have = {r["name"] for r in conn.execute(f"pragma table_info({table})")}
            for name, kind in columns.items():
                if name not in have:
                    conn.execute(f"alter table {table} add column {name} {kind}")
        # Notes used to be one free-text box per paper; that text becomes the paper's first note (once).
        if not conn.execute("select 1 from settings where key = 'notes_migrated'").fetchone():
            conn.execute("insert into notes (paper_id, body) select id, trim(notes) from papers p"
                         " where trim(coalesce(notes, '')) != '' and not exists (select 1 from notes n where n.paper_id = p.id)")
            conn.execute("insert into settings (key, value) values ('notes_migrated', '1')")
        # Vectors used to be one per passage (a new model replaced the old one's): now one per passage and model, so
        # going back to a model you used before costs nothing.
        cols = conn.execute("select sql from sqlite_master where name = 'passage_vectors'").fetchone()
        if cols and "primary key (passage_id, model)" not in cols["sql"]:
            conn.execute("alter table passage_vectors rename to passage_vectors_old")
            conn.execute("create table passage_vectors (passage_id integer not null references passages(id) on delete cascade,"
                         " model text not null, vec blob not null, primary key (passage_id, model))")
            conn.execute("insert or ignore into passage_vectors select passage_id, model, vec from passage_vectors_old")
            conn.execute("drop table passage_vectors_old")
        # A paper used to be in one goal at most (papers.topic_id): that goal is its first in paper_goals.
        conn.execute("insert or ignore into paper_goals (paper_id, topic_id) select id, topic_id from papers"
                     " where topic_id is not null and topic_id in (select id from topics)")
        # Roadmaps imported before a paper could be in several goals left out the papers you already had (they stayed
        # in their goal): once, put them in the imported goal too.
        if not conn.execute("select 1 from settings where key = 'imported_roadmaps_linked'").fetchone():
            for row in conn.execute("select key, value from settings where key like 'roadmap:%'").fetchall():
                try:
                    plan = json.loads(row["value"])
                    topic_id = int(row["key"].split(":", 1)[1])
                except (ValueError, TypeError):
                    continue
                if not plan.get("shared_by") and not plan.get("imported"):
                    continue
                for item in [i for s in plan.get("stages", []) for i in s.get("items", [])]:
                    if item.get("paper_id"):
                        conn.execute("insert or ignore into paper_goals (paper_id, topic_id) select p.id, t.id from papers p,"
                                     " topics t where p.id = ? and t.id = ?", (item["paper_id"], topic_id))
            conn.execute("insert into settings (key, value) values ('imported_roadmaps_linked', '1')")
        from papers.chat import store as chat  # late import: chat builds on db
        chat.init(conn)


def row_to_dict(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    d = dict(row)
    for f in JSON_FIELDS:
        if d.get(f):
            d[f] = json.loads(d[f])
    return d
