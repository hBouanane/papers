"""Settings: your name and language, the AI provider, and the library folder (with the folder picker)."""
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from papers import ai, config, db, folders, keys, library, llm, scholar, storage
from papers.ai import capabilities, providers
from papers.ai.errors import plain

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsIn(BaseModel):
    library_dir: str | None = None
    ai_backend: Literal["api", "claude-code", "codex", "openai"] | None = None
    ai_provider: str | None = None  # one of ai.PROVIDERS; choosing one also sets ai_backend
    ai_base_url: str | None = None  # empty: the provider's usual address
    ai_api_key: str | None = None  # kept on this computer, never sent back to the page
    ai_model: str | None = None
    ai_context: Literal["full", "32k", "8k"] | None = None
    ai_vision: bool | None = None  # OpenAI-compatible models: send them the figures they look at (Deep mode)
    ai_pages: bool | None = None  # let the AI write interactive pages (run in a sealed frame)
    language: str | None = None  # the reader's first language, for translations
    name: str | None = None  # what the Library greets you with; empty means just "Good morning"
    # Optional keys for finding papers (kept in the keychain like the AI's; empty forgets one)
    search_key_semanticscholar: str | None = None
    search_key_openalex: str | None = None
    search_key_brave: str | None = None  # web search, for providers without their own (papers/websearch.py)
    search_key_tavily: str | None = None


SEARCH_KEYS = ("semanticscholar", "openalex", "brave", "tavily")


def settings() -> dict:
    """Everything the Settings page shows. API keys never leave the server, only whether one is set."""
    from papers import streak  # (here, as in _daily_goal: streak reads the settings this module serves)

    folder = library.root()
    cfg = providers.openai_config()
    return {"library_dir": str(folder) if folder else "", "inbox": str(folder / library.INBOX) if folder else "",
            "suggested": str(Path.home() / "Documents" / "Papers"),
            "ai_backend": providers.backend(), "ai_ready": providers.configured(),
            "claude_binary": providers.claude_binary() or "", "codex_binary": providers.codex_binary() or "",
            "ai_provider": cfg["provider"], "ai_base_url": cfg["base_url"], "ai_model": cfg["model"],
            "ai_key_set": bool(cfg["api_key"]), "ai_context": db.setting("ai_context") or "full",
            "ai_vision": db.setting("ai_vision") == "on", "ai_pages": db.setting("ai_pages") == "on",
            "ai_name": providers.ai_name(), "providers": providers.PROVIDERS, "ai_can": capabilities.known(),
            "language": db.setting("language"), "name": db.setting("name"), "daily_goal": _daily_goal(), "goal_kind": _goal_kind(), "papers_goal": _papers_goal(),
            "goal_choices": {"time": streak.GOALS, "papers": streak.PAPER_GOALS}, "parts": _parts(),
            "api_key_set": config.anthropic_key_in_env(),
            # which providers have a key saved ("…a1b2"), and where keys are kept, so you never paste one twice
            "keys_saved": {p["id"]: h for p in providers.PROVIDERS
                           if (p["key"] or p.get("key_optional")) and (h := keys.hint(f"ai_key:{p['id']}"))},
            "search_keys": {name: keys.hint(f"search_key:{name}") for name in SEARCH_KEYS},
            "keys_where": keys.where()}


def _parts() -> list[dict]:
    from papers import parts
    return parts.described()


class PartsIn(BaseModel):
    parts: dict[str, str]  # part id -> "auto", "ask" or "hidden"


@router.put("/settings/parts")
def save_parts(body: PartsIn):
    """What the AI makes for each paper, and when (papers/parts.py)."""
    from papers import parts
    parts.set_modes(body.parts)
    return {"parts": _parts()}


def _daily_goal() -> int:
    from papers import streak
    return streak.goal()


def _goal_kind() -> str:
    from papers import streak
    return streak.kind()


def _papers_goal() -> int:
    from papers import streak
    return streak.papers_goal()


@router.get("/settings")
def read_settings():
    return settings()


@router.put("/settings")
def save_settings(body: SettingsIn):
    if body.ai_backend:
        db.set_setting("ai_backend", body.ai_backend)
    if body.ai_provider is not None:
        if body.ai_provider not in providers.BY_ID:
            raise HTTPException(422, "Unknown provider")
        db.set_setting("ai_provider", body.ai_provider)
        db.set_setting("ai_backend", providers.BY_ID[body.ai_provider]["kind"])
    if body.ai_context is not None:
        db.set_setting("ai_context", body.ai_context)
    if body.ai_vision is not None:
        db.set_setting("ai_vision", "on" if body.ai_vision else "off")
    if body.ai_pages is not None:
        db.set_setting("ai_pages", "on" if body.ai_pages else "off")
    # Key, model and address belong to the provider that is chosen now.
    current = providers.provider()
    if body.ai_api_key is not None:  # into the system keychain; an empty key forgets it
        keys.put(f"ai_key:{current}", body.ai_api_key)
    for field, key in (("ai_model", "ai_model"), ("ai_base_url", "ai_base_url")):
        if (value := getattr(body, field)) is not None:
            db.set_setting(f"{key}:{current}", value.strip())
    for name in SEARCH_KEYS:
        if (value := getattr(body, f"search_key_{name}")) is not None:
            keys.put(f"search_key:{name}", value)
            scholar.forget()  # a service marked busy may answer now
    if body.language is not None:
        db.set_setting("language", body.language.strip())
    if body.name is not None:
        db.set_setting("name", body.name.strip()[:60])
    if body.library_dir is not None:
        try:
            library.set_root(body.library_dir)
        except ValueError as e:
            raise HTTPException(400, str(e))
        except OSError as e:
            raise HTTPException(400, f"Couldn't use that folder: {e}")
    return settings()


# ---------- Storage: where everything is kept ----------
class MoveIn(BaseModel):
    path: str


@router.get("/storage")
def read_storage():
    return storage.summary()


@router.post("/storage/move")
def move_storage(body: MoveIn):
    """Copy the data folder somewhere else and use it from now on; the old one is left as it is."""
    try:
        storage.move(body.path)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except OSError as e:
        raise HTTPException(400, f"Couldn't copy there: {e}")
    return storage.summary()


# ---------- AI provider ----------
@router.post("/ai/test")
def test_ai():
    """A tiny real request, so the user knows their choice in Settings works."""
    try:
        llm.search_queries("checking the connection")
    except llm.AIError as e:
        return {"ok": False, "message": plain(str(e)), "technical": str(e)}
    p = providers.BY_ID[providers.provider()]
    via = f"your {p['name'].split(' (')[0]} subscription" if p["group"] == "subscription" else p["name"]
    return {"ok": True, "message": f"It works: {providers.ai_name()} answered through {via}."}


@router.post("/ai/capabilities")
def ai_capabilities():
    """Find out whether the chosen model can see images and use tools (two tiny real requests), and set
    "Look at figures" to match. Returns {images, tools: {ok, note}, ai_vision}."""
    found = capabilities.check()
    return {**found, "ai_vision": db.setting("ai_vision") == "on"}


CLAUDE_PLAN_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]


@router.get("/ai/models")
def ai_models():
    """The models the chosen provider offers, to pick from in Settings."""
    # a subscription has no list to ask for: the models its plan offers (Claude's; ChatGPT's stays on its default)
    if providers.backend() == "claude-code":
        return {"models": CLAUDE_PLAN_MODELS}
    if providers.backend() == "codex":
        return {"models": []}
    try:
        return {"models": ai.list_models()}
    except ai.AIError as e:
        raise HTTPException(400, plain(str(e)))


# ---------- Library folder: the app's own folder browser ----------
class NewFolderIn(BaseModel):
    path: str
    name: str


@router.get("/folders")
def list_folders(path: str = ""):
    try:
        return folders.listing(path)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/folders", status_code=201)
def new_folder(body: NewFolderIn):
    try:
        return {"path": folders.make(body.path, body.name)}
    except ValueError as e:
        raise HTTPException(400, str(e))
    except OSError as e:
        raise HTTPException(400, f"Couldn't create that folder: {e}")
