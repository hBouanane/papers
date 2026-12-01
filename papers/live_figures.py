"""Bring a figure to life: the AI looks at a figure and, when a live version would help, rebuilds it as a small
interactive page (its parts you can point at, a process you can step through, quantities you can change).

Two steps, so nothing is made that isn't worth it:
  1. check   the AI looks at the figure and says whether a live version would help a newcomer much more than the
             picture, and why, in plain words. A photo, a scan or a simple chart usually isn't worth it.
  2. build   when it is (or when you ask anyway), the AI writes the page. It runs in a sealed frame on the page.

Both are done by the Deep agent (papers/agent/loop.py), which can look at figures with every model that sees images
and uses tools. Work goes on in the background: leaving the page doesn't stop it, and the page asks how it's going.
The result is kept next to the figure (figures/<paper>/live/<kind>-<number>.json), so it's made once.

In beta: off unless Papers is started with PAPERS_LIVE_FIGURES=on. Off, the API answers 404 and the page shows
nothing of it, so people using a release never see it.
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
table that is already clear; a side detail rather than one of the paper's central figures (its method, model,
mechanism or set-up); or when what matters depends on numbers the paper doesn't give and the live version couldn't
show it honestly even as a trend.

Answer with only a ```json block, no other text:
{{"worth_it": true or false,
  "what_it_shows": "one sentence: what the figure shows, in plain words",
  "why": "one or two plain sentences for the reader: why a live version would help, or why it wouldn't add much",
  "plan": "what the live version would let the reader do, in one or two sentences (also when it isn't worth it, in
           case they want it anyway)",
  "focus": "which panel or part of the figure to bring to life, and which panels to leave out (maps, photos, plots of
            measured data), e.g. 'panel (b), the detector; leave out the map (a) and the noise curve (c)'"}}"""

BUILD = """Look at {name} with the look_at_figure tool, and read the text that explains it (search_paper,
read_section): the method, its equations, its numbers, and the exact sentences that describe each part. Then bring the
figure to life for someone new to the field, who finds the paper hard: they should come away understanding how it
works and why, the way a great teacher with a whiteboard would make them understand.

What it should let them do: {plan}
What to bring to life: {focus}

Papers provides the layout, the controls (Back, Play, Next), the cards, the look (light and dark), and the behaviour
(pointing at and clicking parts, data moving along the arrows, predict-then-see, asking about a part). You write
three things, as ONE ```page block:

1. The figure, redrawn as one <svg viewBox="..."> with the same parts, labels, layout and direction of flow as the
   original. Redraw only what a drawing can show truly: the diagram of the method, mechanism, model or set-up. Never
   redraw a map, a photo, a microscope image, an outline of a country, organ or object, or a plot of measured data
   (curves that come from experiments): a rough copy explains nothing and misleads. Leave those panels out (the
   reader has the original picture one click away); if one matters for the story, say what it shows in a step.
   A curve may be drawn only when the paper gives its equation, and then it's computed, not sketched. Every part the reader should know is a <g class="part" data-part="an-id"> (its shapes and its label
   inside). Every arrow that data, a signal or a substance travels along is a <path class="wire" data-wire="an-id"
   d="..."> (a path, not a line, so things can move along it), drawn in the direction of travel, with an arrowhead
   from a <marker>. Fills: soft colours from the original, with fill-opacity about .35 so labels stay readable in
   light and dark; strokes and text in var(--text) or var(--heading). No filters, glows or shadows. The viewBox holds
   the whole drawing. Never set a pixel width or height on the svg.

2. What to say, as <script type="application/json" id="live">:
   {{"title": "short title", "hint": "what to try first, one line (start with Next, not the demo)",
     "intro": "two short sentences: what this figure is about and what the reader will see happen",
     "symbols": {{"σ": "vaccination rate (share per day)"}},  (every symbol or letter the cards use, with its meaning
                in a few plain words; leave out when there are none)
     "terms": {{"residual connection": "the input is added back to the output, so a layer only learns a change"}},
              (every technical term the cards use, with a one-line meaning a newcomer understands)
     "takeaways": ["three short things to remember from this figure, the most important first"],
     "parts": {{"an-id": {{"title": "name", "text": "what it is and why it's there, 1 or 2 short sentences",
                         "io": "what goes in → what comes out (sizes or units when the paper gives them)",
                         "formula": "the paper's formula for it, in plain text, if any",
                         "quote": {{"text": "a short exact sentence from the paper about it", "page": 3}}}}}},
     "steps": [{{"title": "what happens", "text": "at most 2 short sentences (about 30 words): what happens and why",
                "parts": ["ids lit at this step"], "flow": ["wire ids, in order, that the data travels now"],
                "data": "what the data looks like right now, concretely (for example: 'the cat sat' → 3 vectors of 512
                         numbers)", "quote": {{"text": "exact sentence", "page": 4}},
                "predict": {{"question": "a question to think about before reading on", "choices": ["a", "b", "c"],
                            "answer": 1, "why": "why that's right, in a sentence or two"}}}}],
     "demo": {{"title": "Try it: short name", "hint": "what to change and what to look for, and what its numbers are
              (the paper's, or illustrative)"}}}}
   6 to 10 steps, following one concrete example from start to end (the same example throughout: one sentence, one
   patient, one molecule, one market), in the order things really happen; every step has a flow when something
   moves. A predict question on the 2 or 3 steps where intuition usually goes wrong, not on every step. Quotes are
   exact sentences from the paper (check them with read_section), with their page, and only when they say something
   the reader gains from (never "Equation 3 shows..."); leave quote out otherwise.
   Write for a reader whose English is basic to intermediate (level B1): short sentences, everyday words, one idea per
   sentence. Less is more: the reader should never face a wall of text. Parts that are the same kind (for example a
   repeated "Add & Norm" box) share one id: give every copy the same data-part and write one card for them.

3. A demo that really computes, as <script> function liveDemo(box, api) {{ ... }} </script>: it builds a small
   interactive calculation into box with the paper's own equations on small made-up numbers, and updates the moment
   the reader changes something. It follows the walkthrough: with api.onStep((index, step) => ...) it shows the
   moment the current step talks about (the mask appears at the masked step, the arm stretches when the wave passes),
   and between steps the reader can still play with it.
   Be honest, it matters more than anything: the demo and the steps must agree. When the paper doesn't give the
   numbers the demo needs, say so in the demo's hint and in the step that quotes a result ("the demo uses guessed
   rates, so it shows the trend, not the paper's exact numbers"). When a number in the paper looks implausible, say
   so gently instead of repeating it as fact. Every label in the demo fits what the step is about (for example,
   don't mix training and generating word by word in one view). Use sliders (<label class="slider"><span>name <b>value</b></span><input
   type="range"></label>), choices (<button class="chip">, class "on" when chosen), and small SVG charts or tables;
   api.light(["part ids"]) lights parts of the figure from the demo, api.onStep(fn) tells you the step (index, step).
   Choose what shows the paper's key point; for example: attention weights for a chosen word, with a mask slider; a
   filter sliding over an input grid; concentrations over time from a rate law, or a protein switched off and the
   signals downstream going quiet; a trajectory changing with a physical parameter; an equilibrium moving with a tax
   or a rate; a dose-response curve; an estimate and its interval as the sample grows. Say example values are
   illustrative. Keep it small enough to fit beside the steps.

Vanilla JavaScript, no network, no external images or fonts. No green. Your own <style> only for the svg's shapes
(fills, strokes, text sizes), never for layout, buttons or cards. Under 600 lines. The script must run without
errors: no undefined variables; every id in steps and flows exists in the svg.

Answer with only the ```page block."""

PAGE = re.compile(r"```page[^\n]*\n(.*?)\n```", re.S)
JSON = re.compile(r"```json[^\n]*\n(.*?)\n```", re.S)


def enabled() -> bool:
    import os
    return os.environ.get("PAPERS_LIVE_FIGURES", "").lower() in ("on", "1", "yes")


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


from contextvars import ContextVar  # noqa: E402

_USAGE: ContextVar[list | None] = ContextVar("live_usage", default=None)  # what this figure's check and build cost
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
    spent: list[dict] = []
    _USAGE.set(spent)
    try:
        paper = get_paper(paper_id)
        if not data.get("verdict"):
            data["verdict"] = check(paper, kind, number)
            _keep(*key, data)
        if data["verdict"].get("worth_it") or anyway:
            _working[key] = "building"
            data["html"] = build(paper, kind, number, data["verdict"].get("plan") or "", data["verdict"].get("focus") or "")
            data["made_at"] = int(time.time())
            data["model"] = providers.ai_name()
    except Exception as e:  # noqa: BLE001  (whatever it is, the reader is told in plain words)
        from papers.ai.errors import plain
        data["error"] = plain(str(e))
    finally:
        if spent:
            total = {k: sum(u.get(k) or 0 for u in spent) for k in ("input", "cache_write", "cache_read", "output", "cost_usd")}
            data["usage"] = {**total, "cost_usd": round(total["cost_usd"], 4), "calls": len(spent)}
        _keep(*key, data)
        _working.pop(key, None)


def _ask(paper: dict, kind: str, number: int, request: str) -> str:
    """One Deep agent turn about this figure; its answer's text. Raises if it never looked at the figure."""
    from papers.agent import loop as agent
    from papers.agent import tools
    turns = [{"role": "user", "kind": "ask", "content": request, "attachments": []}]
    text, steps = [], []
    sink = _USAGE.get()
    token = agent.USAGE.set(sink if sink is not None else [])
    try:
        pieces = list(agent.run(paper, turns, figures=figures.known(paper["id"])))
    finally:
        agent.USAGE.reset(token)
    for piece in pieces:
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
            "why": str(verdict.get("why") or "")[:600], "plan": str(verdict.get("plan") or "")[:600],
            "focus": str(verdict.get("focus") or "")[:400]}


def build(paper: dict, kind: str, number: int, plan: str, focus: str = "") -> str:
    """The live version: a self-contained HTML page, run later in a sealed frame."""
    answer = _ask(paper, kind, number, BUILD.format(name=_name(kind, number), plan=plan or "understand how it works",
                                                    focus=focus or "the part of the figure that shows how it works"))
    found = PAGE.search(answer)
    html = found.group(1).strip() if found else ""
    if "<" not in html or len(html) < 200:
        raise RuntimeError("The AI didn't write a live version this time. Try again.")
    return html
