"""How accurate is "Ask your library"? Measured on real, open-access papers, so the numbers can be checked.

    python evals/run.py                     # finding: the right paper, page and passage (no AI, free, a minute)
    python evals/run.py --search local      # the same with search by meaning (Papers' own model; needs fastembed)
    python evals/run.py --answers           # also the answers, with the AI set up in your Papers (costs tokens)

The questions are in questions.jsonl: each names the papers (arXiv ids) and an exact sentence from each that holds the
answer (its evidence), and gives the right answer in a line. Six can't be answered from these papers: the right thing
there is to say so. The papers are downloaded once into evals/.cache; the library is built in evals/.work, never in
your own. Results go to the screen and to evals/results/.

What's measured
- Paper found: the paper(s) that hold the answer are among the passages found (top 10).
- Page found: a passage found is on the page the evidence is on.
- Passage found: a passage found contains the evidence itself, the strictest: it's what an answer can cite.
With --answers:
- Correct: a judge model compares the answer with the right one (a yes or a no, with a reason).
- Cites the evidence: the answer cites a passage holding each piece of evidence (or one on its page).
- Citations supported: of the passages cited, the share that the judge finds really say what they're cited for.
- Says when it can't: for the six questions not in these papers, the answer says so (COVERAGE: none) and cites nothing.
"""
import argparse
import json
import os
import sys
import time
import unicodedata
import urllib.request
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
ap.add_argument("--search", choices=["keywords", "local"], default="keywords", help="how passages are found")
ap.add_argument("--answers", action="store_true", help="also write and judge answers with your AI (costs tokens)")
ap.add_argument("--ai", choices=["claude-code", "codex", "api", "openai"], default="claude-code",
                help="with --answers: how the AI is reached (api = Anthropic's API, openai = any OpenAI-compatible one)")
ap.add_argument("--provider", default="", help="with --ai openai: the provider's id in Papers (openai, gemini, ollama, …)")
ap.add_argument("--model", default="", help="with --answers: the model (default: the provider's)")
ap.add_argument("--k", type=int, default=10, help="passages found per question")
ap.add_argument("--per-paper", type=int, default=None, help="most passages from one paper (default: Papers' own)")
ap.add_argument("--only", default="", help="question ids, comma-separated")
args = ap.parse_args()

work = HERE / ".work" / args.search
work.mkdir(parents=True, exist_ok=True)
os.environ.update(PAPERS_DATA=str(work), PAPERS_BACKGROUND_INDEX="off", PAPERS_BACKGROUND_FIGURES="off")
if not args.answers:  # no AI at all: your settings and keys aren't even read
    os.environ.update(PAPERS_CONFIG=str(work / "config.json"), PAPERS_KEYRING="off")
if args.search == "keywords":
    os.environ["PAPERS_LOCAL_EMBED"] = "off"

from pydantic import BaseModel  # noqa: E402

from papers import ai, db  # noqa: E402
from papers.ingest import describe_pdf_here, read_pdf, store_pdf_paper  # noqa: E402
from papers.rag import answer, passages, search  # noqa: E402

QUESTIONS = [json.loads(line) for line in (HERE / "questions.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
if args.only:
    QUESTIONS = [q for q in QUESTIONS if q["id"] in args.only.split(",")]


def fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKC", s).lower() if c.isalnum())


def holds(passage: str, evidence: str) -> bool:
    """The passage contains the evidence (or, when a passage boundary cuts it, its first or last 40 letters)."""
    p, e = fold(passage), fold(evidence)
    return e in p or (len(e) > 60 and (e[:40] in p or e[-40:] in p))


# ---------- the library: the papers, read and cut into passages the way Papers does it ----------
def library() -> dict[str, int]:
    db.init()
    db.set_setting("rag_embed", "local" if args.search == "local" else "off")
    if args.answers:  # the AI chosen here (keys: your keychain, or ANTHROPIC_API_KEY / OPENAI_API_KEY)
        from papers.ai import providers
        db.set_setting("ai_backend", args.ai)
        if args.provider:
            db.set_setting("ai_provider", args.provider)
        if args.model:
            db.set_setting(f"ai_model:{providers.provider()}", args.model)
        if not ai.configured():
            raise SystemExit(f"The AI ({args.ai}) isn't ready: install its app, or set its key.")
    cache = HERE / ".cache"
    cache.mkdir(exist_ok=True)
    ids: dict[str, int] = {}
    known = json.loads((work / "papers.json").read_text()) if (work / "papers.json").exists() else {}
    for arxiv in sorted({a for q in QUESTIONS for a, _ in q["evidence"]} | set(known)):
        f = cache / f"{arxiv}.pdf"
        if not f.exists():
            print(f"  downloading arXiv {arxiv}")
            req = urllib.request.Request(f"https://arxiv.org/pdf/{arxiv}", headers={"User-Agent": "papers-eval"})
            f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
            time.sleep(1)  # arXiv asks for a gentle pace
        if arxiv in known:
            ids[arxiv] = known[arxiv]
        else:
            data = f.read_bytes()
            text = read_pdf(data)
            ids[arxiv] = store_pdf_paper(data, text, describe_pdf_here(data, text, f.name), None)
        passages.index_paper(ids[arxiv])
    (work / "papers.json").write_text(json.dumps(ids))
    return ids


def pages_of(arxiv: str, evidence: str) -> set[int]:
    """The pages the evidence is on, read from the PDF itself."""
    from pypdf import PdfReader
    key = (arxiv, evidence)
    if key not in _pages:
        reader = PdfReader(str(HERE / ".cache" / f"{arxiv}.pdf"))
        _pages[key] = {i + 1 for i, page in enumerate(reader.pages) if fold(evidence) in fold(page.extract_text() or "")}
    return _pages[key]


_pages: dict = {}


# ---------- finding ----------
def finding(q: dict, found: list[dict], ids: dict[str, int]) -> dict:
    """For each piece of evidence: is its paper, its page, its passage among what was found?"""
    scores = {"paper": [], "page": [], "passage": []}
    for arxiv, evidence in q["evidence"]:
        mine = [p for p in found if p["paper_id"] == ids[arxiv]]
        pages = pages_of(arxiv, evidence)
        scores["paper"].append(bool(mine))
        scores["page"].append(any(p["page"] in pages for p in mine))
        scores["passage"].append(any(holds(p["text"], evidence) for p in mine))
    return {k: sum(v) / len(v) for k, v in scores.items()}


# ---------- answering ----------
class Verdict(BaseModel):
    correct: bool
    reason: str
    unsupported: list[int]


def answering(q: dict, ids: dict[str, int]) -> dict:
    import re
    sources, text, coverage, error = [], "", "", ""
    for line in answer.ask(q["q"]):
        e = json.loads(line)
        if e["type"] == "sources":
            sources = e["sources"]
        elif e["type"] == "coverage":
            coverage = e["coverage"]
        elif e["type"] == "text":
            text += e["text"]
        elif e["type"] == "error":
            error = e["error"]
    cited = sorted({int(n) for n in re.findall(r"\[(\d{1,2})\]", text) if 0 < int(n) <= len(sources)})
    out = {"answer": text, "coverage": coverage, "cited": cited, "error": error}
    if q["answer"] is None:  # not in these papers: the right answer says so, without citing unrelated passages
        out["says_so"] = coverage == "none" and not cited
        return out
    out["cites_evidence"] = all(
        any(sources[n - 1]["paper_id"] == ids[a] and (holds(sources[n - 1]["text"], ev) or sources[n - 1]["page"] in pages_of(a, ev))
            for n in cited)
        for a, ev in q["evidence"])
    if error or not text.strip():
        out.update(correct=False, why=error or "no answer", supported=0.0)
        return out
    listing = "\n\n".join(f"[{n}] {sources[n - 1]['text']}" for n in cited)
    v = ai.parse(f"<question>{q['q']}</question>\n<right_answer>{q['answer']}</right_answer>\n<answer>{text}</answer>\n"
                 f"<cited_passages>\n{listing}\n</cited_passages>\n\n"
                 "1. Is the answer correct? It is when it gives the right answer's facts (extra detail and other wording "
                 "are fine); it is not when it gets a fact wrong, misses the main point, or only says it couldn't find it.\n"
                 "2. unsupported: the numbers of the cited passages that don't support the sentence citing them (empty "
                 "when every citation is supported).", Verdict, effort="low")
    bad = {n for n in v.unsupported if n in cited}
    out.update(correct=v.correct, why=v.reason, unsupported=sorted(bad),
               supported=1 - len(bad) / len(cited) if cited else 0.0)
    return out


def pct(xs: list[float]) -> str:
    return f"{100 * sum(xs) / len(xs):5.1f}%" if xs else "   - "


def main() -> None:
    print(f"Building the library ({args.search} search)…")
    ids = library()
    from papers.ai import providers
    model = providers.describe() if args.answers else ""
    rows = []
    for q in QUESTIONS:
        more = {"per_paper": args.per_paper} if args.per_paper else {}
        found = search.search(q["q"], limit=args.k, **more)["passages"]
        row = {"id": q["id"], "q": q["q"], "found": [{"paper_id": p["paper_id"], "page": p["page"]} for p in found]}
        if q["evidence"]:
            row.update(finding(q, found, ids))
        if args.answers:
            row.update(answering(q, ids))
        rows.append(row)
        flags = " ".join(f"{k}={row[k]:.0%}" for k in ("paper", "page", "passage") if k in row)
        if args.answers:
            flags += f"  correct={row.get('correct', row.get('says_so'))}"
        print(f"  {q['id']:<18} {flags}")

    answerable = [r for r in rows if "paper" in r]
    summary = {
        "date": date.today().isoformat(), "search": args.search, "k": args.k, "questions": len(rows),
        "paper_found": pct([r["paper"] for r in answerable]), "page_found": pct([r["page"] for r in answerable]),
        "passage_found": pct([r["passage"] for r in answerable]),
    }
    if args.answers:
        summary.update(
            model=model, correct=pct([float(r["correct"]) for r in answerable]),
            cites_evidence=pct([float(r["cites_evidence"]) for r in answerable]),
            citations_supported=pct([r["supported"] for r in answerable if r["cited"]]),
            says_when_it_cant=pct([float(r["says_so"]) for r in rows if "says_so" in r]))
    print("\n" + "\n".join(f"{k:>18}: {v}" for k, v in summary.items()))
    out = HERE / "results" / f"{summary['date']}-{args.search}{'-answers' if args.answers else ''}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"summary": summary, "rows": rows}, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {out.relative_to(HERE.parent)}")


if __name__ == "__main__":
    main()
