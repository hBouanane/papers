"""A reading roadmap for a goal: the best papers for it, in the order to read them, and what each one teaches.

1. Think first: the AI lays out what the goal really takes (the stages a learner goes through, what each answers),
   and names the papers it knows for each stage, by exact title, with search queries for the rest.
2. Look everything up: each named paper is checked against the paper databases (one that doesn't exist is dropped,
   so every paper in a roadmap is real, with its link), and the queries bring in what it didn't name, then the papers
   the results cite most.
3. Plan: from those real candidates (with their abstracts, years and citations) the AI picks the best and orders
   them in stages, saying for each what you'll learn from it and whether it's essential; for each stage, the ideas to
   understand and one thing to try; then the few to read first when time is short, and a closing piece of advice.
   Without an AI, the most cited results are suggested.
4. You tick the ones you want (all, by default, except those already in your library) and they're added to the goal;
   their PDFs download in the background (at once when their cover was already drawn), then the AI prepares each.

The roadmap is kept with the goal (settings key `roadmap:<goal id>`), so the goal page shows it with your progress.
"""
import json
import time

from pydantic import BaseModel

from papers import ai, db, pdf, scholar
from papers.store import add_to_goal, find_existing, get_paper, insert_paper, save_pdf, update_paper


class Pick(BaseModel):
    number: int  # the candidate's number in the list
    reason: str  # why read it, and why at this point
    learn: list[str]  # 2 to 4 short points: what you'll learn from it
    essential: bool  # one of the few that can't be skipped
    minutes: int  # about how long a careful first read takes


class Stage(BaseModel):
    title: str  # e.g. "Foundations: the architecture"
    why: str
    concepts: list[str]  # the ideas to understand by the end of the stage
    practice: str  # one small thing to build or try
    papers: list[Pick]


class Plan(BaseModel):
    intro: str  # two sentences: the path through the topic
    stages: list[Stage]
    shortlist: list[int]  # short on time: the 3 to 5 to read first, by number
    advice: str  # where to start, and what to keep in mind


# Step 1: the outline, before any search.
class OutlinePaper(BaseModel):
    title: str  # the exact published title
    year: int


class OutlineStage(BaseModel):
    title: str
    question: str  # what this stage answers for the learner
    papers: list[OutlinePaper]
    queries: list[str]  # keyword searches for what it didn't name


class Outline(BaseModel):
    focus: str  # what the goal really asks for, in a sentence
    stages: list[OutlineStage]


def outline(goal: str) -> Outline:
    prompt = (
        "A researcher wants to reach this goal and needs a reading roadmap. Before anything is searched, think about "
        "the topic the way an expert teacher would.\n\n"
        f"<goal>{goal}</goal>\n\n"
        "First say in one sentence what the goal really asks for (it may contain spelling mistakes; read past them). "
        "Then lay out 3 or 4 stages a learner goes through, from the foundations to the newest work (for example: "
        "the architecture, then how it is trained, then how it runs at scale, then modern variants), each with the "
        "question it answers. For each stage name the papers you know are central to it: the paper that started the "
        "idea, the ones that changed it, a good survey: 2 to 5 per stage, each with its exact published title and "
        "year. Only papers you are sure exist; each is looked up afterwards, and one that isn't found is dropped. "
        "Then give 1 or 2 keyword queries per stage for an academic search engine, for what you didn't name."
    )
    return ai.parse(prompt, Outline, effort="medium")


def _key(topic_id: int) -> str:
    return f"roadmap:{topic_id}"


def saved(topic_id: int) -> dict | None:
    raw = db.setting(_key(topic_id))
    if not raw:
        return None
    plan = json.loads(raw)
    # How far along you are: each added paper's reading status, read fresh.
    with db.connect() as conn:
        status = {r["id"]: r["status"] for r in conn.execute("select id, status from papers")}
    for item in [i for s in plan["stages"] for i in s["items"]] + plan.get("others", []):
        if item.get("paper_id") and item["paper_id"] not in status:
            item["paper_id"] = None  # deleted since
        item["status"] = status.get(item.get("paper_id"), "")
    return plan


def _save(topic_id: int, plan: dict) -> None:
    for item in [i for s in plan["stages"] for i in s["items"]] + plan.get("others", []):
        item.pop("status", None)
    db.set_setting(_key(topic_id), json.dumps(plan))


def candidates(goal: str) -> tuple[list[dict], Outline | None]:
    """The papers to choose from, and the outline they were looked up from (None without an AI)."""
    try:
        plan = outline(goal)
        titles = [p.title.strip() for s in plan.stages for p in s.papers if p.title.strip()][:20]
        queries = [q.strip() for s in plan.stages for q in s.queries if q.strip()][:8] or [scholar.keywords(goal)]
        return scholar.gather([*queries, f"{queries[0]} survey"], titles, per_query=8, most=50), plan
    except scholar.Busy:
        raise
    except Exception:  # no AI (or it failed): the goal's own words, without the filler
        queries = [scholar.keywords(goal)]
        return scholar.gather([*queries, f"{queries[0]} survey"], [], per_query=12), None


def _why_listed(p: dict) -> str:
    """What the search knows about a candidate's place in the field, for the AI choosing the roadmap."""
    notes = []
    if p.get("landmark"):
        notes.append("a classic of this topic")
    if (n := p.get("cited_here") or 0) >= 2:
        notes.append(f"cited by {n} of the other candidates")
    return "; " + "; ".join(notes) if notes else ""


def plan_with_ai(goal: str, found: list[dict], sketch: Outline | None = None) -> Plan:
    listing = "\n\n".join(
        f"[{n}] {p['title']} ({p.get('year') or 'n.d.'}; {_first_author(p)}; {p.get('citations') or 'unknown'} citations;"
        f" {'full text available' if p.get('pdf_url') else 'no free PDF'}"
        f"{_why_listed(p)})\n{(p.get('abstract') or '')[:600]}"
        for n, p in enumerate(found, 1))
    thought = ""
    if sketch:
        thought = ("\n\n<your_outline>\nWhat the goal asks for: " + sketch.focus + "\n" + "\n".join(
            f"- {s.title}: {s.question}" for s in sketch.stages) + "\n</your_outline>")
    prompt = (
        "A researcher wants to reach this goal and needs a reading roadmap, the kind an expert teacher would give: "
        "a solid, reasonable path, not a list of search results.\n\n"
        f"<goal>{goal}</goal>{thought}\n\n<candidates>\n{listing}\n</candidates>\n\n"
        "These candidates are real papers, found in the paper databases. Pick the 6 to 12 that best serve the goal and "
        "order them into 3 or 4 stages (follow your outline where the papers allow it), in chronological order inside "
        "a stage when one builds on another: the foundations first (the paper that started the idea, or a survey), "
        "then the core methods, then the newest or most advanced work. Candidates marked \"a classic of this topic\", "
        "or cited by many of the other candidates, are what the field is built on. Leave out papers that are "
        "off-topic, too narrow for this goal, or repeat another pick.\n\n"
        "For each stage: a title that says what it covers (like \"Routing: how experts are chosen\"), one sentence on "
        "why it comes at this point, the 3 to 6 ideas to understand by its end (a few words each), and one small "
        "practical thing to build or try that makes those ideas concrete (one sentence).\n"
        "For each pick: its number; one sentence on why to read it at that point; 2 to 4 short points on what you "
        "will learn from it (a few words each, the paper's actual ideas, like \"Top-1 routing instead of top-2\"); "
        "whether it is essential (at most a third of the picks); and about how many minutes a careful first read takes."
        "\nThen: a two-sentence intro describing the path; the 3 to 5 picks to read first when time is short (their "
        "numbers, in order); and one or two sentences of advice (where to start, and what to keep in mind: for "
        "example two different aims the goal could mean). In every text the reader sees, name a paper by its "
        "short name or first author and year (\"Switch Transformers\", \"Shazeer et al., 2017\"), never by its number. Use plain "
        "words: the reader may not be a native speaker."
    )
    return ai.parse(prompt, Plan, effort="high")


def _first_author(p: dict) -> str:
    authors = [a.strip() for a in (p.get("authors") or "").split(",") if a.strip()]
    if not authors:
        return "authors unknown"
    return authors[0] + (" et al." if len(authors) > 1 else "")


def build(topic_id: int, goal: str) -> dict:
    found, sketch = candidates(goal)
    shortlist, advice = [], ""
    try:
        plan = plan_with_ai(goal, found, sketch) if found else Plan(intro="", stages=[], shortlist=[], advice="")
        stages = []
        used = set()
        for st in plan.stages:
            items = []
            for pick in st.papers:
                if 1 <= pick.number <= len(found) and pick.number not in used:
                    used.add(pick.number)
                    items.append({**found[pick.number - 1], "reason": pick.reason, "minutes": min(240, max(5, pick.minutes)),
                                  "learn": [x.strip()[:160] for x in pick.learn if x.strip()][:5], "essential": bool(pick.essential)})
            if items:
                stages.append({"title": st.title, "why": st.why, "items": items,
                               "concepts": [c.strip()[:120] for c in st.concepts if c.strip()][:8], "practice": st.practice.strip()[:400]})
        picked = {n: found[n - 1] for n in used}
        shortlist = [_item_key(picked[n]) for n in dict.fromkeys(plan.shortlist) if n in picked][:5]
        intro, advice, by_ai = plan.intro, plan.advice.strip(), True
    except Exception:  # no AI (or it failed): the most cited results, as one stage
        ranked = sorted(found, key=lambda p: (not p.get("landmark"), -(p.get("cited_here") or 0),
                                              -(p.get("citations") or 0)))[:8]
        used = {found.index(p) + 1 for p in ranked}
        stages = [{"title": "Most cited", "why": "The classics and the papers the others cite most come first. Set up an AI model in Settings for a roadmap in reading order.",
                   "items": [{**p, "reason": "", "minutes": 0} for p in ranked]}] if ranked else []
        intro, by_ai = "", False
    others = [p for n, p in enumerate(found, 1) if n not in used]
    plan = {"goal": goal, "intro": intro, "by_ai": by_ai, "made_at": int(time.time()), "stages": stages,
            "others": others, "shortlist": shortlist, "advice": advice, "focus": sketch.focus if sketch else ""}
    for item in [i for s in stages for i in s["items"]] + others:
        item["paper_id"] = find_existing(item)
        item["in_library_before"] = bool(item["paper_id"])
    _save(topic_id, plan)
    return saved(topic_id)


def _item_key(item: dict) -> str:
    """How a roadmap names one of its papers (the tick boxes, the shortlist): its id, or its title without one."""
    return item.get("external_id") or item["title"]


def add(topic_id: int, external_ids: list[str]) -> tuple[dict, list[int]]:
    """Add the chosen papers to the goal. Returns the roadmap and the new papers whose PDFs are still to fetch."""
    plan = saved(topic_id)
    if not plan:
        raise ValueError("Make a roadmap first.")
    wanted = set(external_ids)
    to_fetch = []
    for item in [i for s in plan["stages"] for i in s["items"]] + plan["others"]:
        if _item_key(item) not in wanted:
            continue
        if item.get("paper_id"):  # already in the library: in this goal too (the same paper, not a copy)
            add_to_goal(item["paper_id"], topic_id)
            continue
        fields = {k: item.get(k) or "" for k in ("title", "authors", "abstract", "url", "pdf_url", "external_id")}
        item["paper_id"] = insert_paper({**fields, "year": item.get("year"), "topic_id": topic_id, "text": ""})
        to_fetch.append(item["paper_id"])
    _save(topic_id, plan)
    return saved(topic_id), to_fetch


PDF_DAYS = 7
PDF_MOST = 60_000_000  # bytes: a bigger file isn't fetched for a cover


def _public(url: str) -> bool:
    """Whether a link goes to the internet (http or https, a host that isn't this computer or the local network):
    a roadmap can come from someone else's shared file, and its links are fetched without asking."""
    import ipaddress
    import socket
    from urllib.parse import urlsplit
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return False
    try:
        addresses = {a[4][0] for a in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except OSError:
        return False
    return all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses)


def _cache_path(url: str):
    import hashlib

    from papers import config
    return config.data_dir() / "cache" / "pdfs" / (hashlib.sha256(url.encode()).hexdigest()[:32] + ".pdf")


def cached_pdf(url: str) -> bytes:
    """A paper's PDF from its link, kept on disk for a week (the cover is drawn from it, then adding it is quick)."""
    path = _cache_path(url)
    folder = path.parent
    if path.exists():
        return path.read_bytes()
    if not _public(url):
        raise ValueError("That link isn't on the internet.")
    data = scholar.fetch_pdf(url)
    if not pdf.is_pdf(data) or len(data) > PDF_MOST:
        raise ValueError("That link isn't a PDF.")
    folder.mkdir(parents=True, exist_ok=True)
    now = time.time()
    for old in folder.glob("*.pdf"):  # the week-old ones go
        if now - old.stat().st_mtime > PDF_DAYS * 86400:
            old.unlink(missing_ok=True)
    path.write_bytes(data)
    return data


def item_pdf(topic_id: int, key: str) -> bytes:
    """The PDF of one paper of a goal's roadmap (by its key), to draw its cover. Raises LookupError / ValueError."""
    plan = saved(topic_id)
    items = [i for s in (plan or {}).get("stages", []) for i in s["items"]] + (plan or {}).get("others", [])
    item = next((i for i in items if _item_key(i) == key), None)
    if not item or not item.get("pdf_url"):
        raise LookupError("No PDF for that paper.")
    return cached_pdf(item["pdf_url"])


def fetch_pdfs(paper_ids: list[int]) -> None:
    """In the background: every PDF first (so the papers can be opened, and show their first page, within seconds),
    then the AI's preparation of each, which is the slow part."""
    import time

    from papers.ingest import prepare_paper, read_pdf
    for paper_id in paper_ids:
        paper = get_paper(paper_id)
        if not paper.get("pdf_url"):
            continue
        for attempt in range(2):  # arXiv sometimes refuses the first request
            try:
                kept = _cache_path(paper["pdf_url"])  # (already here when the roadmap drew its cover)
                data = kept.read_bytes() if kept.exists() else scholar.fetch_pdf(paper["pdf_url"])
                if pdf.is_pdf(data):
                    save_pdf(paper_id, data)
                    update_paper(paper_id, text=read_pdf(data))
                break
            except Exception:
                if attempt == 0:
                    time.sleep(3)  # then the paper stays with its abstract; a PDF can be uploaded later
    for paper_id in paper_ids:
        prepare_paper(paper_id)
