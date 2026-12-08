"""Answering a question from your whole library, citing each passage used ([3] → the paper and page).

The answer streams as NDJSON lines, like the chat's:
    {"type": "sources", "sources": [...], "meaning": bool, "note": "..."}   the passages found, numbered from 1
    {"type": "coverage", "coverage": "full" | "partial" | "none"}             how much of it the passages answer
    {"type": "text", "text": "..."}                                          the answer, as it's written
    {"type": "done"} / {"type": "error", "error": "..."}

Without search by meaning, the AI first adds a few search words (other names for the same idea), so keyword search
finds passages that say it differently.
"""
import json
import re

from pydantic import BaseModel

from papers import ai
from papers.ai.streaming import Thinking
from papers.rag import embed, search


class Terms(BaseModel):
    terms: list[str]


ANSWER = """You answer questions from the reader's own library of research papers, using only the passages below
(numbered [1], [2], ...).

The very first line of your reply is exactly one of these, on its own, then a blank line, then the answer:
COVERAGE: full      (the passages answer the whole question)
COVERAGE: partial   (they answer part of it)
COVERAGE: none      (they don't answer it)

Write for someone who may be new to the field and whose first language may not be English:
plain words, short sentences, a technical term explained the first time.

- Start with the direct answer in one or two sentences, then the details.
- After every claim, cite the passages it comes from, like [2] or [1][4]. Never cite a passage that doesn't say it.
- When papers agree, say so; when they differ, show how (each with its citation).
- If the passages answer only part of the question, say so plainly and say what's missing (the reader may not have
  that paper yet). Never fill the gap from memory as if it came from their papers.
- If they don't answer it at all (COVERAGE: none): say so in one or two sentences, name what's missing, and stop. Don't
  tour the passages that are unrelated, and cite nothing.
- Questions about the library itself (which papers they have, how many, which goals, what a paper is) are answered
  from <library>, the list of their papers: that list is complete, so use it, say how many, and cite no passage for it.
- Markdown: short paragraphs, or a list. A table only when comparing several things on several points, at most three
  short columns (the answer is read in a narrow panel). No headings for a short answer."""


def _line(**event) -> str:
    return json.dumps(event, ensure_ascii=False) + "\n"


COVERAGE = re.compile(r"^\s*\**\s*coverage\s*:\s*\**\s*(full|partial|none)\b\**[^\n]*\n?", re.I)


def _coverage(start: str, final: bool = False) -> tuple[str | None, str]:
    """The answer's COVERAGE line, once it can be told: (verdict or "" when there is none, the text after it).
    (None, "") while it can't be told yet."""
    m = COVERAGE.match(start)
    if m and ("\n" in start[m.start():] or final):
        return m.group(1).lower(), start[m.end():].lstrip("\n")
    if m and len(start) > 80:  # the answer went on on the same line
        return m.group(1).lower(), start[m.end(1):].lstrip("*). \n")
    if not final and len(start) < 40 and "\n" not in start.strip():
        return None, ""
    return "", start


def _library(paper_ids: list[int] | None) -> str:
    """The reader's papers as a short list (title, year, goals), for questions about the library itself."""
    from papers import db
    where, args = "coalesce(p.archived, 0) = 0", []
    if paper_ids:
        where += f" and p.id in ({','.join('?' * len(paper_ids))})"
        args = list(paper_ids)
    with db.connect() as conn:
        rows = conn.execute(f"""select p.title, p.year, p.status, group_concat(t.goal, '; ') as goals from papers p
            left join paper_goals g on g.paper_id = p.id left join topics t on t.id = g.topic_id
            where {where} group by p.id order by p.updated_at desc limit 150""", args).fetchall()
    return "\n".join(f"- {r['title']} ({r['year'] or 'n.d.'}), {r['status'] or 'new'}"
                     + (f"; goals: {r['goals']}" if r["goals"] else "") for r in rows)


def _more_words(question: str) -> str:
    """Other words for the question's ideas, for keyword search (only without search by meaning)."""
    try:
        got = ai.parse(f"<question>{question}</question>\n\nGive 4 to 8 search terms for finding passages in research "
                       "papers that answer this question: its key ideas and other names for them (synonyms, the usual "
                       "technical terms, abbreviations). Single words or short phrases.", Terms, effort="low")
        return " ".join(got.terms[:8])
    except Exception:  # noqa: BLE001  (no AI, or it failed: the question's own words)
        return ""


def ask(question: str, paper_ids: list[int] | None = None, history: list[dict] | None = None):
    question = question.strip()
    history = history or []
    try:
        # A follow-up ("and in BERT?") is searched with the question before it, so it finds the same subject.
        query = f"{question} {history[-1]['q']}" if history else question
        if not embed.mode() and ai.configured():
            query = f"{query} {_more_words(query)}".strip()
        found = search.search(query, limit=10, paper_ids=paper_ids)
        sources = [{"n": i, "paper_id": p["paper_id"], "title": p["title"], "year": p["year"], "page": p["page"],
                    "text": p["text"], "how": p["how"]} for i, p in enumerate(found["passages"], 1)]
        yield _line(type="sources", sources=sources, meaning=found["meaning"], note=found["note"])
        if not sources and not ai.configured():  # with an AI, the list of papers may still answer it ("what do I have?")
            yield _line(type="text", text="I couldn't find anything about this in your papers. Try other words, or add "
                                          "the papers that cover it.")
            yield _line(type="done")
            return
        if not ai.configured():
            yield _line(type="text", text="These are the passages in your papers that match. Set up an AI model in "
                                          "Settings to get an answer written from them.")
            yield _line(type="done")
            return
        def head(s: dict) -> str:
            page = f", page {s['page']}" if s["page"] else ""
            return f"[{s['n']}] {s['title']} ({s['year'] or 'n.d.'}){page}"
        listing = "\n\n".join(f"{head(s)}:\n{s['text']}" for s in sources)
        system = [{"type": "text", "text": ANSWER}]
        earlier = "".join(f"<earlier_question>{h['q']}</earlier_question>\n<earlier_answer>{h['a']}</earlier_answer>\n"
                          for h in history)
        content = (f"<library>\n{_library(paper_ids)}\n</library>\n\n<passages>\n{listing}\n</passages>\n\n"
                   + (f"<conversation_so_far>\n{earlier}</conversation_so_far>\n(Answer the new question in its light; cite "
                      "only the passages above, numbered as they are now.)\n\n" if earlier else "")
                   + f"<question>{question}</question>")
        head_seen, start = False, ""
        for piece in ai.stream(system, content):
            if isinstance(piece, Thinking) or not piece:
                continue
            if not head_seen:  # hold the start until the COVERAGE line is complete (or clearly isn't one)
                start += piece
                coverage, rest = _coverage(start)
                if coverage is None:
                    continue
                head_seen = True
                if coverage:
                    yield _line(type="coverage", coverage=coverage)
                piece = rest
                if not piece:
                    continue
            yield _line(type="text", text=piece)
        if not head_seen and start:
            coverage, rest = _coverage(start, final=True)
            if coverage:
                yield _line(type="coverage", coverage=coverage)
            if rest:
                yield _line(type="text", text=rest)
        yield _line(type="done")
    except Exception as e:  # noqa: BLE001  (whatever it is, the page hears it in plain words)
        from papers.ai.errors import plain
        yield _line(type="error", error=plain(str(e)))
