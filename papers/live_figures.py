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

BUILD = """Look at {name} with the look_at_figure tool, and read the text that explains it (search_paper,
read_section): the method, its equations, its numbers. Then bring the figure to life: write ONE self-contained
interactive page, as a ```page block, that a newcomer to the field learns from by playing with it. Think of the best
explorable explanations (distill.pub, Bret Victor's Explorable Explanations): the reader changes something and sees
why the paper works, not a decoration.

What it should let them do: {plan}

It needs all three of these, connected to each other:
1. The figure, redrawn. The same parts, labels, layout and direction of flow as the original, as SVG shapes. Every
   important part is a <g class="part" data-part="..."> the reader can point at or tap: it lights up (class "on")
   and the side panel shows its card: what it is in plain words, what goes in and what comes out (with sizes or
   units when the paper gives them), and the paper's formula or number for it.
2. A walkthrough. Back, Play and Next go through the figure in the order things happen; each step lights the parts
   involved (add class "dim" to the svg so the others fade) and says, in a sentence or two, what happens there and
   shows what the data looks like at that point (for example a short sentence becoming numbers; a concentration
   rising; a signal passing a checkpoint). Not a dot moving along the arrows: show what changes and why.
3. A live demo that really computes, with the paper's own equations on small made-up data, and updates the moment
   the reader changes something. Choose what shows the paper's key point; for example:
   - attention: pick a word, see its attention weights over the sentence as a heatmap or bars (softmax of scores);
     a step slider for generating word by word, with the mask hiding later words;
   - a convolution or filter: drag over an input grid, see the output it produces;
   - a chemical reaction or pathway: concentrations over time from the rate law, or switch off one protein and see
     which signals downstream go quiet;
   - physics: move a slider for a parameter and watch the trajectory, field or equilibrium change;
   - economics or ecology: shift a curve with a tax, a price or a rate and see the new equilibrium or population;
   - medicine or biology: change a dose and see the response curve, or step through a protocol's arms;
   - statistics or an experiment: change the sample size or the effect and see the estimate and its interval.
   Label example values as illustrative. Pointing at something in the demo lights the matching part of the figure.

Layout, so everything is seen at once with no scrolling (the page fills a frame about 1150 x 650 pixels; on a phone it
stacks). Use exactly this structure and these class names; their look (the app's own buttons, cards, sliders, chips,
colours, light and dark) is provided, so don't restyle them:
<div class="live">
  <div class="live-figure"><svg viewBox="..." preserveAspectRatio="xMidYMid meet"> the figure </svg></div>
  <div class="live-side">
    <h1 class="live-title">short title</h1><p class="live-hint">what to try first, in one line</p>
    <div class="controls"><button class="btn">Back</button><button class="btn primary">Play</button>
      <button class="btn">Next</button><span class="steps">one <i> per step, the current one class "on"</span></div>
    <div class="card"> the current step, or the card of the part pointed at (h3 + p, formulas in <div class="formula">) </div>
    <div class="card"> <div class="label">Try it</div> the live demo: sliders as <label class="slider"><span>Name
      <b>value</b></span><input type="range"></label>, choices as <button class="chip"> (class "on" when chosen),
      small SVG charts or tables </div>
  </div>
</div>
The figure's SVG scales to fit its box: give it a viewBox, never a fixed pixel height. Keep the side panel short
enough to fit: short text, one demo.

Technical: plain HTML with a <style> for your own SVG shapes and a <script>, vanilla JavaScript. No network: no
fetch, no external images or fonts (scripts only from https://cdn.jsdelivr.net, and only if truly needed). Colours
from the CSS variables --ink (the accent), --ink-tint, --text, --heading, --muted, --line, --bg and --raised, so it
suits light and dark; a few soft extra fills for kinds of parts are fine, but no green. Short, smooth transitions
(0.2 to 0.4 s). Under 700 lines. Make sure the script runs without errors: no undefined variables, every element
you look up exists.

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
