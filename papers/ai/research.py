"""Searching the web with the chosen model, for work that needs today's web (a reading roadmap): the model searches,
reads, and writes notes; the pages it found come back as sources (title and address: only addresses a search
returned or a page it read, so no link is made up).

    Claude subscription   Claude Code's own WebSearch and WebFetch tools, and no others
    ChatGPT subscription  Codex's own live web search
    everything else       Papers' own tools (papers/websearch.py: a web search and reading a page), which the model
                          calls like any tool: the Claude API, OpenAI, Gemini, OpenRouter, a model on this computer...
                          They need a web search key in Settings (Brave Search or Tavily, both free to start), and a
                          model that can call tools.
"""
import json
import re
import subprocess
import tempfile

from pydantic import BaseModel

from papers import websearch
from papers.ai import openai_compat, providers
from papers.ai.errors import AIError

STEPS = 14  # tool rounds, at most


class Source(BaseModel):
    title: str
    url: str


class Found(BaseModel):
    notes: str  # what the model learned, in its own words, naming the pages it used
    sources: list[Source]


def can_search() -> bool:
    kind = providers.backend()
    if kind == "claude-code":
        return bool(providers.claude_binary())
    if kind == "codex":
        return bool(providers.codex_binary())
    return kind in ("api", "openai") and websearch.available()


def search(prompt: str, effort: str = "medium") -> Found:
    """Have the chosen model search the web for `prompt`. Raises AIError when it can't."""
    kind = providers.backend()
    if kind == "claude-code":
        return _claude_code(prompt, effort)
    if kind == "codex":
        return _codex(prompt)
    if kind == "api":
        return _anthropic(prompt, effort)
    if kind == "openai":
        return _openai(prompt)
    raise AIError("This AI can't search the web from Papers.")


def _clean(sources) -> list[Source]:
    seen, out = set(), []
    for s in sources:
        url = (s.url or "").strip()
        if re.match(r"^https?://", url) and url not in seen:
            seen.add(url)
            out.append(Source(title=(s.title or url).strip()[:300], url=url[:1000]))
    return out[:60]


ASK_SOURCES = ("\n\nIn `sources`, list every page you used, with its exact address as you found it (never an address "
               "you didn't see).")


# ---------- The subscriptions: their own web tools ----------
def _claude_code(prompt: str, effort: str) -> Found:
    from papers.ai import claude_code
    binary = providers.claude_binary()
    if not binary:
        raise AIError(claude_code.NOT_INSTALLED)
    args = [binary, "-p", "--output-format", "json", "--tools", "WebSearch,WebFetch",
            "--allowedTools", "WebSearch,WebFetch", "--strict-mcp-config", "--no-session-persistence",
            "--model", providers.claude_model(), "--effort", effort, "--json-schema", json.dumps(Found.model_json_schema())]
    ask = prompt + "\n\nUse WebSearch, and WebFetch to read a page when its snippet isn't enough." + ASK_SOURCES
    try:
        done = subprocess.run(args, input=ask, capture_output=True, text=True, encoding="utf-8", env=claude_code._env(),
                              cwd=tempfile.gettempdir(), timeout=900)
    except subprocess.TimeoutExpired as e:
        raise AIError("Claude Code took too long to search.") from e
    except OSError as e:
        raise AIError(f"Couldn't start Claude Code: {e}") from e
    try:
        out = json.loads(done.stdout)
    except json.JSONDecodeError as e:
        raise AIError(f"Claude Code failed: {(done.stderr or done.stdout).strip()[:300]}") from e
    if out.get("is_error"):
        raise claude_code._error(out.get("result"))
    data = out.get("structured_output")
    if data is None:
        text = out.get("result", "")
        try:
            data = json.loads(text[text.index("{"): text.rindex("}") + 1])
        except ValueError:
            data = {"notes": text, "sources": []}
    found = Found.model_validate(data)
    return Found(notes=found.notes.strip(), sources=_clean(found.sources))


def _codex(prompt: str) -> Found:
    from papers.ai import codex
    data = codex.run(prompt + "\n\nSearch the web for this." + ASK_SOURCES, schema=Found.model_json_schema(),
                     extra=["-c", 'web_search="live"'])
    found = Found.model_validate(data)
    return Found(notes=found.notes.strip(), sources=_clean(found.sources))


# ---------- Everything else: Papers' own tools ----------
def _run_tool(name: str, args: dict, seen: list[Source]) -> str:
    """One of Papers' web tools, as text for the model; every address it shows is kept as a possible source."""
    try:
        if name == "web_search":
            results = websearch.search(str(args.get("query", "")))
            seen += [Source(title=r["title"], url=r["url"]) for r in results]
            return "\n\n".join(f"{r['title']}\n{r['url']}\n{r['snippet']}" for r in results) or "No results."
        if name == "read_page":
            page = websearch.read(str(args.get("url", "")))
            seen.append(Source(title=page["title"], url=page["url"]))
            return f"{page['title']}\n{page['url']}\n\n{page['text']}"
    except websearch.WebError as e:
        return f"Error: {e}"
    return f"Error: there's no tool called {name}."


def _anthropic(prompt: str, effort: str) -> Found:
    from papers.ai import anthropic_api
    client, sdk = anthropic_api.client(), anthropic_api.sdk()
    specs = [{"name": t["name"], "description": t["description"], "input_schema": t["schema"]} for t in websearch.TOOLS]
    chat, seen = [{"role": "user", "content": prompt}], []
    for step in range(STEPS + 1):
        extra = {"tools": specs} if step < STEPS else {}  # the last round: write the notes with what was found
        try:
            response = client.messages.create(model=providers.claude_model(), max_tokens=16000, messages=chat,
                                              output_config={"effort": effort}, **extra)
        except TypeError as e:
            raise AIError(anthropic_api.NOT_SET_UP) from e
        except sdk.APIError as e:
            raise AIError(f"Claude request failed: {e}") from e
        uses = [b for b in response.content if b.type == "tool_use"]
        if response.stop_reason != "tool_use" or not uses:
            notes = "".join(b.text for b in response.content if b.type == "text")
            return Found(notes=notes.strip(), sources=_clean(seen))
        chat.append({"role": "assistant", "content": [b.model_dump(exclude_none=True) for b in response.content]})
        chat.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": b.id, "content": _run_tool(b.name, b.input or {}, seen)} for b in uses]})
    raise AIError("The search went on too long.")


def _openai(prompt: str) -> Found:
    cfg = openai_compat._ready()
    specs = [{"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["schema"]}}
             for t in websearch.TOOLS]
    chat, seen = [{"role": "user", "content": prompt}], []
    for step in range(STEPS + 1):
        body = {"messages": chat, **({"tools": specs} if step < STEPS else {})}
        try:
            data = openai_compat.send(body)
        except AIError as e:
            if step == 0 and re.search(r"\((400|404|422)\)", str(e)) and "tool" in str(e).lower():
                raise AIError(f"{cfg['name']} or this model can't use tools, so it can't search the web.") from e
            raise
        message = data["choices"][0]["message"]
        calls = message.get("tool_calls") or []
        if not calls:
            return Found(notes=(message.get("content") or "").strip(), sources=_clean(seen))
        chat.append({"role": "assistant", "content": message.get("content"), "tool_calls": calls})
        for c in calls:
            fn = c.get("function") or {}
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except ValueError:
                args = {}
            chat.append({"role": "tool", "tool_call_id": c.get("id", ""), "content": _run_tool(fn.get("name", ""), args, seen)})
    raise AIError("The search went on too long.")
