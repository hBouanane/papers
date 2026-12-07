"""What the AI makes for each paper, and when: you choose per part in Settings.

    auto    made when a paper is added, and for a paper added earlier when you next open it
    ask     made when you press its button on the paper's page
    hidden  not made, and its tab or view isn't shown

Turning a part to "auto" later doesn't go back over the whole library at once (that could be hundreds of AI calls):
each older paper gets it the next time you open that paper.
"""
import json

from papers import db

# id -> (name, what it is), in the order they're made
PARTS = {
    "skim": ("Overview", "The paper's key points in plain words."),
    "glossary": ("Words", "The hard words, explained, and marked in the text."),
    "quiz": ("Review questions", "Questions to test yourself when you finish."),
    "refs": ("References", "The papers it cites, to find and add."),
    "guide": ("In-depth guide", "The whole paper explained section by section, with its figures (the longest to write)."),
}
MODES = ("auto", "ask", "hidden")
DEFAULT = {"skim": "auto", "glossary": "auto", "quiz": "auto", "refs": "auto", "guide": "ask"}


def modes() -> dict[str, str]:
    """Each part's mode, your choices over the defaults."""
    try:
        chosen = json.loads(db.setting("parts") or "{}")
    except ValueError:
        chosen = {}
    return {k: chosen.get(k) if chosen.get(k) in MODES else v for k, v in DEFAULT.items()}


def set_modes(changes: dict[str, str]) -> dict[str, str]:
    now = modes()
    now.update({k: v for k, v in changes.items() if k in PARTS and v in MODES})
    db.set_setting("parts", json.dumps(now))
    return now


def auto() -> list[str]:
    return [k for k, v in modes().items() if v == "auto"]


def described() -> list[dict]:
    """For Settings: each part with its name, what it is, and its mode."""
    m = modes()
    return [{"id": k, "name": name, "about": about, "mode": m[k]} for k, (name, about) in PARTS.items()]
