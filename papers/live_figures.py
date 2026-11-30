"""Bring a figure to life: the AI looks at a figure and, when a live version would help, rebuilds it as a small
interactive page (its parts you can point at, a process you can step through, quantities you can change).

Two steps, so nothing is made that isn't worth it:
  1. check   the AI looks at the figure and says whether a live version would help a newcomer much more than the
             picture, and why, in plain words. A photo, a scan or a simple chart usually isn't worth it.
  2. build   when it is (or when you ask anyway), the AI writes the page. It runs in a sealed frame on the page.

Both are done by the Deep agent (papers/agent/loop.py), which can look at figures with every model that sees images
and uses tools. Work goes on in the background: leaving the page doesn't stop it, and the page asks how it's going.
The result is kept next to the figure (figures/<paper>/live/<kind>-<number>.json), so it's made once.
"""
import json
import re
import threading
import time

from papers import figures
from papers.ai import capabilities, providers
from papers.ai.streaming import Thinking
from papers.store import get_paper

CHECK = """Look at {name} with the look_at_figure tool. Then decide whether turning it into a live, interactive version
would help someone new to the field understand it much better than the static picture does.

It's worth it when the figure shows something that moves, flows or depends on something, in any field:
- a process, pipeline, protocol, algorithm or workflow (steps you can go through one at a time);
- a system or architecture where something passes through parts (data, signals, materials, money, people);
- a mechanism: a chemical reaction, a signalling pathway, a circuit, forces on a body, a feedback loop;
- a model whose result depends on quantities (curves, phase or supply-and-demand diagrams, dose-response, growth);
- a timeline or something that changes over time; a comparison where switching between conditions shows the point;
- a dense plot whose trends are clearer when one series or one region can be picked out.

It's not worth it when the figure is mainly a photograph, micrograph, scan, map or sample images; a simple chart or
table that is already clear; or when what matters depends on data that isn't in the figure.

Answer with only a ```json block, no other text:
{{"worth_it": true or false,
  "what_it_shows": "one sentence: what the figure shows, in plain words",
  "why": "one or two plain sentences for the reader: why a live version would help, or why it wouldn't add much",
  "plan": "what the live version would let the reader do, in one or two sentences (also when it isn't worth it, in
           case they want it anyway)"}}"""

BUILD = """Look at {name} with the look_at_figure tool (and read the text that discusses it with search_paper or
read_section when that helps you get it right). Then bring it to life: write ONE self-contained interactive page, as
a ```page block, that rebuilds this figure so that someone new to the field understands it by playing with it.

What it should let them do: {plan}

- Redraw the figure itself as SVG, faithful to the original: the same parts, labels, layout and direction of flow.
  Real shapes the reader can point at, not a copy of the picture.
- Every important part can be pointed at or tapped, and shows a short card: what it is in plain words, what goes in
  and what comes out, and the paper's formula or number for it when there is one.
- Add the one interaction that shows how it works, chosen for this figure: step through a process (Back, Next and
  Play, a short caption per step, the active part lit up, things moving along the arrows); sliders for the
  quantities that change the result, with the curves or numbers redrawn as they move; a switch between the
  conditions the figure compares; one series at a time with values on hover; a time slider. Use the paper's real
  quantities, labels and units; where you need example values, say they're illustrative.
- At the top: a short title, and one line saying what to try first.
- Plain HTML with inline <style> and <script>, vanilla JavaScript. No network: no fetch, no external images or
  fonts (scripts only from https://cdn.jsdelivr.net, and only if truly needed). It fits a panel 760px wide and still
  works at 360px. Under 450 lines.
- Colours from the CSS variables --ink (the accent), --text, --muted, --line and --bg, so it suits light and dark;
  a few soft extra colours for parts are fine, but no green. Short, smooth animations, and none when the reader
  prefers reduced motion.

Answer with only the ```page block."""

PAGE = re.compile(r"```page[^\n]*\n(.*?)\n```", re.S)
JSON = re.compile(r"```json[^\n]*\n(.*?)\n```", re.S)


class CantDo(Exception):
    """Live figures need a model that can see figures and use tools."""


def _name(kind: str, number: int) -> str:
    return f"{'Table' if kind == 'table' else 'Figure'} {number}"


def _file(paper_id: int, kind: str, number: int):
    return figures.folder(paper_id) / "live" / f"{kind}-{number}.json"


def kept(paper_id: int, kind: str, number: int) -> dict:
    try:
        return json.loads(_file(paper_id, kind, number).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _keep(paper_id: int, kind: str, number: int, data: dict) -> None:
    path = _file(paper_id, kind, number)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")


_working: dict[tuple, str] = {}  # (paper, kind, number) -> "checking" or "building"
_lock = threading.Lock()


def status(paper_id: int, kind: str, number: int) -> dict:
    """Where this figure's live version is: "none", "checking", "building", "not_worth" (the AI advises against it:
    the reader decides), "ready" or "failed"; with the AI's verdict, the page when ready, and the error."""
    data = kept(paper_id, kind, number)
    working = _working.get((paper_id, kind, number))
    if working:
        state = working
    elif data.get("html"):
        state = "ready"
    elif data.get("error"):
        state = "failed"
    elif data.get("verdict") and not data["verdict"].get("worth_it"):
        state = "not_worth"
    else:
        state = "none"
    return {"state": state, "verdict": data.get("verdict"), "html": data.get("html") if state == "ready" else None,
            "error": data.get("error") if state == "failed" else None}


def able() -> None:
    if providers.backend() == "codex" or not capabilities.allows("tools") or not capabilities.allows("images"):
        raise CantDo("Bringing a figure to life needs a model that can see figures and use tools (Claude can; "
                     "some OpenAI-compatible models can too). Choose one in Settings.")
    if not providers.configured():
        raise CantDo("Set up an AI model in Settings first.")


def start(paper_id: int, kind: str, number: int, anyway: bool = False, again: bool = False) -> dict:
    """Check the figure (unless already checked), then build it if it's worth it or if asked anyway. In the background."""
    able()
    key = (paper_id, kind, number)
    with _lock:
        if key in _working:
            return status(*key)
        data = kept(*key)
        if again:
            data = {"verdict": data.get("verdict")} if data.get("verdict") else {}
        if data.get("html") and not again:
            return status(*key)
        _working[key] = "building" if anyway or (data.get("verdict") or {}).get("worth_it") else "checking"
    threading.Thread(target=_work, args=(key, data, anyway), name=f"live-{paper_id}-{kind}-{number}", daemon=True).start()
    return status(*key)


def _work(key: tuple, data: dict, anyway: bool) -> None:
    paper_id, kind, number = key
    data.pop("error", None)
    try:
        paper = get_paper(paper_id)
        if not data.get("verdict"):
            data["verdict"] = check(paper, kind, number)
            _keep(*key, data)
        if data["verdict"].get("worth_it") or anyway:
            _working[key] = "building"
            data["html"] = build(paper, kind, number, data["verdict"].get("plan") or "")
            data["made_at"] = int(time.time())
            data["model"] = providers.ai_name()
    except Exception as e:  # noqa: BLE001  (whatever it is, the reader is told in plain words)
        from papers.ai.errors import plain
        data["error"] = plain(str(e))
    finally:
        _keep(*key, data)
        _working.pop(key, None)


def _ask(paper: dict, kind: str, number: int, request: str) -> str:
    """One Deep agent turn about this figure; its answer's text. Raises if it never looked at the figure."""
    from papers.agent import loop as agent
    from papers.agent import tools
    turns = [{"role": "user", "kind": "ask", "content": request, "attachments": []}]
    text, steps = [], []
    for piece in agent.run(paper, turns, figures=figures.known(paper["id"])):
        if isinstance(piece, agent.Step):
            if piece.state == "done":
                steps.append({"name": piece.name, "summary": piece.summary})
        elif isinstance(piece, str) and not isinstance(piece, Thinking):
            text.append(piece)
    if (kind, number) not in tools.seen(steps):
        raise RuntimeError(f"The AI didn't look at {_name(kind, number)}, so it can't bring it to life. Try again.")
    return "".join(text)


def check(paper: dict, kind: str, number: int) -> dict:
    """Is a live version worth making? {worth_it, what_it_shows, why, plan}"""
    answer = _ask(paper, kind, number, CHECK.format(name=_name(kind, number)))
    found = JSON.search(answer) or re.search(r"(\{.*\})", answer, re.S)
    try:
        verdict = json.loads(found.group(1)) if found else None
    except ValueError:
        verdict = None
    if not isinstance(verdict, dict) or "worth_it" not in verdict:
        raise RuntimeError("The AI's answer about the figure couldn't be read. Try again.")
    return {"worth_it": bool(verdict.get("worth_it")), "what_it_shows": str(verdict.get("what_it_shows") or "")[:400],
            "why": str(verdict.get("why") or "")[:600], "plan": str(verdict.get("plan") or "")[:600]}


def build(paper: dict, kind: str, number: int, plan: str) -> str:
    """The live version: a self-contained HTML page, run later in a sealed frame."""
    answer = _ask(paper, kind, number, BUILD.format(name=_name(kind, number), plan=plan or "understand how it works"))
    found = PAGE.search(answer)
    html = found.group(1).strip() if found else ""
    if "<" not in html or len(html) < 200:
        raise RuntimeError("The AI didn't write a live version this time. Try again.")
    return html
