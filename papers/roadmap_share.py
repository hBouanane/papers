"""Roadmaps you design yourself, and share.

Editing: a roadmap (made by the AI, or started empty) can be changed by hand: its intro, its stages (title, why,
order) and the papers in each (order, why to read it, about how long), and papers can be added from your library or
from a link (arXiv, DOI, Semantic Scholar). `edit()` takes the whole roadmap as the page has it and keeps it.

Sharing: Papers runs on your own computer, so a roadmap is shared as a file. One file does both jobs: it's a page
anyone can open in a browser to read the roadmap (with links to every paper), and Papers can import it (Goals,
Import a roadmap) as a new goal with that roadmap, ready to add the papers. The roadmap is inside the page as JSON.
Importing sets the goal up: the roadmap, and all its papers in the goal, their PDFs downloading in the background.
Nothing about your library goes in it: no notes, no progress, no file paths; only the papers' public details.
"""
import html
import json
import re
import time

from papers import db, scholar
from papers.roadmap import _save, saved
from papers.store import find_existing, get_paper

FORMAT = "papers-roadmap"
VERSION = 1
SHARED = ("title", "authors", "year", "url", "pdf_url", "external_id", "abstract", "citations", "reason", "minutes",
          "learn", "essential")
KEPT = SHARED + ("paper_id", "in_library_before", "landmark", "cited_here", "venue")


# ---------- Editing ----------
def _text(v, limit: int) -> str:
    return str(v or "").strip()[:limit]


def _item(raw: dict) -> dict | None:
    """A paper in a roadmap, from what the page or a shared file says: only the fields a roadmap keeps, of the right types."""
    if not isinstance(raw, dict) or not _text(raw.get("title"), 400):
        return None
    item = {k: raw.get(k) for k in KEPT if raw.get(k) not in (None, "")}
    item["title"] = _text(raw["title"], 400)
    for k in ("authors", "url", "pdf_url", "external_id", "venue"):
        if k in item:
            item[k] = _text(item[k], 600)
    item["abstract"] = _text(raw.get("abstract"), 2000)
    item["reason"] = _text(raw.get("reason"), 600)
    learn = raw.get("learn")
    item["learn"] = [_text(x, 160) for x in learn if _text(x, 160)][:5] if isinstance(learn, list) else []
    item["essential"] = raw.get("essential") is True
    try:
        item["minutes"] = min(240, max(0, int(raw.get("minutes") or 0)))
    except (TypeError, ValueError):
        item["minutes"] = 0
    for k in ("year", "citations", "paper_id"):
        try:
            item[k] = int(item[k]) if item.get(k) is not None else None
        except (TypeError, ValueError):
            item[k] = None
    item.setdefault("external_id", "")
    return item


def _key(item: dict) -> str:
    return item.get("external_id") or scholar.norm_title(item["title"])


def _stages(raw_stages) -> list[dict]:
    stages, seen = [], set()
    for n, s in enumerate(raw_stages if isinstance(raw_stages, list) else [], 1):
        if not isinstance(s, dict):
            continue
        items = []
        for raw in s.get("items") or []:
            item = _item(raw)
            if item and _key(item) not in seen:  # a paper appears once in a roadmap
                seen.add(_key(item))
                items.append(item)
        concepts = s.get("concepts")
        stages.append({"title": _text(s.get("title"), 120) or f"Stage {n}", "why": _text(s.get("why"), 600), "items": items,
                       "concepts": [_text(c, 120) for c in concepts if _text(c, 120)][:8] if isinstance(concepts, list) else [],
                       "practice": _text(s.get("practice"), 400)})
    return stages[:12]


def _link_to_library(items: list[dict]) -> None:
    """Which papers are in your library: kept when still there, found by id or title otherwise."""
    with db.connect() as conn:
        ids = {r["id"] for r in conn.execute("select id from papers")}
    for item in items:
        if item.get("paper_id") not in ids:
            item["paper_id"] = find_existing(item)
            item["in_library_before"] = bool(item["paper_id"])


def edit(topic_id: int, goal: str, body: dict) -> dict:
    """Keep the roadmap as edited on the page: intro, stages and their papers, in this order."""
    plan = saved(topic_id) or {"goal": goal, "intro": "", "by_ai": False, "made_at": int(time.time()), "stages": [], "others": []}
    plan["intro"] = _text(body.get("intro"), 1000)
    plan["stages"] = _stages(body.get("stages"))
    plan["edited_at"] = int(time.time())
    used = {_key(i) for s in plan["stages"] for i in s["items"]}
    plan["others"] = [o for o in plan.get("others", []) if _key(o) not in used]
    _link_to_library([i for s in plan["stages"] for i in s["items"]])
    _save(topic_id, plan)
    return saved(topic_id)


def paper_for(link: str = "", paper_id: int | None = None) -> dict:
    """A paper to put in a roadmap: one of yours, or found from a link. Raises ValueError, in plain words."""
    if paper_id:
        p = get_paper(paper_id)
        return _item({**p, "paper_id": p["id"], "in_library_before": True}) | {"paper_id": p["id"], "in_library_before": True}
    if not (ident := scholar.parse_link(link)):
        raise ValueError("Paste an arXiv, DOI or Semantic Scholar link (or an arXiv number like 1706.03762).")
    meta = scholar.lookup(ident)
    if not meta:
        raise ValueError("Couldn't find a paper for that link. Check it and try again.")
    item = _item(meta)
    item["paper_id"] = find_existing(item)
    item["in_library_before"] = bool(item["paper_id"])
    return item


# ---------- Sharing ----------
def shared(topic_id: int, author: str = "") -> dict:
    """The roadmap as it's shared: its stages and the papers' public details, nothing from your library."""
    plan = saved(topic_id)
    if not plan or not any(s["items"] for s in plan["stages"]):
        raise ValueError("There's no roadmap with papers to share yet.")
    return {"format": FORMAT, "version": VERSION, "goal": plan.get("goal", ""), "intro": plan.get("intro", ""),
            "author": _text(author, 60), "shared_at": int(time.time()),
            "advice": plan.get("advice", ""), "resources": plan.get("resources", []),
            "stages": [{"title": s["title"], "why": s.get("why", ""), "concepts": s.get("concepts", []), "practice": s.get("practice", ""),
                        "items": [{k: i.get(k) for k in SHARED if i.get(k) not in (None, "")} for i in s["items"]]}
                       for s in plan["stages"] if s["items"]]}


def read(raw: bytes | str) -> dict:
    """A shared roadmap from a file: the page Papers made (the roadmap is inside it) or the roadmap's JSON."""
    text = raw.decode("utf-8", "replace") if isinstance(raw, bytes) else raw
    if m := re.search(r'<script[^>]*id="papers-roadmap"[^>]*>(.*?)</script>', text, re.S):
        text = m.group(1)
    try:
        data = json.loads(text.strip().replace("<\\/", "</"))
    except ValueError:
        raise ValueError("That file isn't a roadmap shared from Papers.")
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise ValueError("That file isn't a roadmap shared from Papers.")
    stages = _stages(data.get("stages"))
    if not any(s["items"] for s in stages):
        raise ValueError("That roadmap has no papers in it.")
    return {"goal": _text(data.get("goal"), 300) or "A shared reading roadmap", "intro": _text(data.get("intro"), 1000),
            "advice": _text(data.get("advice"), 1000), "author": _text(data.get("author"), 60), "stages": stages,
            "resources": _resources(data.get("resources"))}


def _resources(raw) -> list[dict]:
    """A shared roadmap's web pages: plain fields, and only http(s) addresses."""
    out = []
    for r in raw if isinstance(raw, list) else []:
        if isinstance(r, dict) and re.match(r"^https?://", str(r.get("url") or "")):
            out.append({"title": _text(r.get("title"), 300) or _text(r["url"], 300), "url": _text(r["url"], 1000),
                        "kind": _text(r.get("kind"), 40), "note": _text(r.get("note"), 400)})
    return out[:8]


def import_shared(data: dict) -> int:
    """A new goal with the shared roadmap (its papers are then added to it: see the import route)."""
    with db.connect() as conn:
        topic_id = conn.execute("insert into topics (goal) values (?)", (data["goal"],)).lastrowid
    for s in data["stages"]:
        for i in s["items"]:
            i.pop("paper_id", None)  # the sender's library, not yours
    _link_to_library([i for s in data["stages"] for i in s["items"]])
    _save(topic_id, {"goal": data["goal"], "intro": data["intro"], "advice": data.get("advice", ""), "resources": data.get("resources", []), "by_ai": False, "shared_by": data["author"], "imported": True,
                     "made_at": int(time.time()), "stages": data["stages"], "others": []})
    return topic_id


def _minutes(n: int) -> str:
    if not n:
        return ""
    return f"about {n} min" if n < 60 else f"about {round(n / 60 * 2) / 2:g} h"


def page(data: dict) -> str:
    """The shared roadmap as one page anyone can open; Papers reads the roadmap back from inside it."""
    e = html.escape
    count = sum(len(s["items"]) for s in data["stages"])
    total = sum(i.get("minutes") or 0 for s in data["stages"] for i in s["items"])
    stages = []
    for k, s in enumerate(data["stages"], 1):
        rows = []
        for i in s["items"]:
            link = i.get("url") or (f"https://arxiv.org/abs/{i['external_id'][6:]}" if str(i.get("external_id", "")).startswith("arXiv:") else "")
            title = f'<a href="{e(link)}" target="_blank" rel="noopener">{e(i["title"])}</a>' if link else e(i["title"])
            authors = str(i.get("authors") or "")
            first = e(authors.split(",")[0] + (" et al." if "," in authors else ""))
            pdf = f'<a href="{e(i["pdf_url"])}" target="_blank" rel="noopener">PDF</a>' if i.get("pdf_url") else ""
            meta = " · ".join(x for x in (first, str(i.get("year") or ""), _minutes(i.get("minutes") or 0), pdf) if x)
            reason = f"<p>{e(i['reason'])}</p>" if i.get("reason") else ""
            rows.append(f'<li><h4>{title}</h4><p class="meta">{meta}</p>{reason}</li>')
        why = f"<p class='why'>{e(s['why'])}</p>" if s.get("why") else ""
        stages.append(f'<section class="stage"><div class="num">{k}</div><div><h3>{e(s["title"])}</h3>'
                      f'{why}<ol>{"".join(rows)}</ol></div></section>')
    embedded = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    by = f"Shared by {e(data['author'])} · " if data.get("author") else ""
    intro = f"<p class='intro'>{e(data['intro'])}</p>" if data.get("intro") else ""
    n = len(data["stages"])
    reading = f" · {_minutes(total)} of reading" if total else ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(data["goal"])} · a reading roadmap</title>
<style>
:root {{ --bg:#eceef1; --sheet:#fff; --text:#262a31; --heading:#111418; --muted:#666d78; --line:#d9dde3; --ink:#1d3fbb; --tint:#e8ecfa; color-scheme:light; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#141518; --sheet:#212328; --text:#e3e6ea; --heading:#fff; --muted:#9aa2ad; --line:#32363d; --ink:#9db2fa; --tint:#1f2742; color-scheme:dark; }} }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--bg); color:var(--text); font:16px/1.6 "Atkinson Hyperlegible Next",system-ui,sans-serif; }}
main {{ max-width:760px; margin:0 auto; padding:48px 20px 64px; }}
.kicker {{ color:var(--ink); font-weight:700; font-size:13px; letter-spacing:.06em; text-transform:uppercase; }}
h1 {{ margin:8px 0 10px; font:600 clamp(28px,5vw,38px)/1.2 "STIX Two Text",Georgia,serif; color:var(--heading); }}
.intro {{ font-size:17px; margin:0 0 10px; }}
.sum {{ color:var(--muted); font-size:14px; margin:0 0 32px; }}
.stage {{ display:grid; grid-template-columns:36px 1fr; gap:14px; margin-bottom:18px; }}
.num {{ width:32px; height:32px; border-radius:50%; background:var(--ink); color:#fff; display:grid; place-items:center; font-weight:700; margin-top:14px; }}
.stage > div:last-child {{ background:var(--sheet); border:1px solid var(--line); border-radius:12px; padding:16px 20px; }}
h3 {{ margin:0; color:var(--heading); font-size:18px; }}
.why {{ margin:2px 0 6px; color:var(--muted); font-size:14.5px; }}
ol {{ list-style:none; margin:0; padding:0; }}
li {{ padding:12px 0; border-top:1px solid var(--line); }}
li:first-child {{ border-top:0; }}
h4 {{ margin:0; font:600 17px/1.35 "STIX Two Text",Georgia,serif; color:var(--heading); }}
h4 a {{ color:inherit; text-decoration:none; }} h4 a:hover {{ color:var(--ink); text-decoration:underline; }}
.meta {{ margin:2px 0 0; color:var(--muted); font-size:13.5px; }} .meta a {{ color:var(--ink); font-weight:700; }}
li p:not(.meta) {{ margin:6px 0 0; font-size:15px; }}
footer {{ margin-top:36px; padding:16px 20px; border-radius:12px; background:var(--tint); font-size:14.5px; }}
footer strong {{ color:var(--heading); }}
</style></head>
<body><main>
<p class="kicker">A reading roadmap</p>
<h1>{e(data["goal"])}</h1>
{intro}
<p class="sum">{by}{count} paper{"s" if count != 1 else ""} in {n} stage{"s" if n != 1 else ""}{reading}</p>
{"".join(stages)}
<footer><strong>Follow it in Papers.</strong> Papers is a free reading companion for research papers. In Papers, open
<em>Goals</em>, choose <em>Import a roadmap someone shared</em> and pick this file: it becomes a goal with this roadmap
and all its papers, their PDFs downloaded for you.</footer>
</main>
<script type="application/json" id="papers-roadmap">{embedded}</script>
</body></html>
"""
