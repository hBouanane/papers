"""Papers' own web tools, for AI providers that have none of their own (an API key, a model on this computer): a web
search, and reading one page as text. The subscriptions (Claude Code, Codex) search with their own tools.

The search goes through a web search API with a free key of your own, saved in Settings (Finding papers): Brave
Search or Tavily. Without one, these providers don't search the web. Pages are read only from the internet, never from
this computer or the local network (the model asks for the addresses, and the page it read last could have planted one).
"""
import html
import io
import ipaddress
import os
import re
import socket
from urllib.parse import urlsplit

import httpx

AGENT = "Mozilla/5.0 (compatible; Papers reading app)"  # (says what it is)
TRANSPORT = None  # tests put a fake web here
PAGE_CHARS = 12_000  # of a page's text, for the model
PAGE_BYTES = 15_000_000


# The search services, in the order they're tried: (name in Settings, environment variable).
SERVICES = (("brave", "BRAVE_API_KEY"), ("tavily", "TAVILY_API_KEY"))


class WebError(Exception):
    pass


def service() -> tuple[str, str]:
    """The search service to use and its key, or ("", "") when no key is saved."""
    from papers import keys
    for name, env in SERVICES:
        if key := os.environ.get(env, "") or keys.get(f"search_key:{name}"):
            return name, key
    return "", ""


def available() -> bool:
    return bool(service()[0])


def public(url: str) -> bool:
    """Whether a link goes to the internet: http or https, to a host that isn't this computer or the local network."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return False
    try:
        addresses = {a[4][0] for a in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except OSError:
        return False
    return bool(addresses) and all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses)


def _client() -> httpx.Client:
    return httpx.Client(timeout=httpx.Timeout(25, connect=10), headers={"User-Agent": AGENT}, transport=TRANSPORT,
                        follow_redirects=False)


def _text(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def search(query: str, limit: int = 8) -> list[dict]:
    """The first results for a query: [{title, url, snippet}]."""
    query = (query or "").strip()[:300]
    if not query:
        return []
    name, key = service()
    if not name:
        raise WebError("No web search key is saved (Settings, Finding papers).")
    try:
        with _client() as http:
            if name == "brave":
                r = http.get("https://api.search.brave.com/res/v1/web/search", params={"q": query, "count": limit},
                             headers={"X-Subscription-Token": key, "Accept": "application/json"})
            else:
                r = http.post("https://api.tavily.com/search", json={"query": query, "max_results": limit},
                              headers={"Authorization": f"Bearer {key}"})
    except httpx.HTTPError as e:
        raise WebError(f"The web search didn't answer ({e}).") from e
    if r.status_code in (401, 403):
        raise WebError(f"{name.title()} refused the search key. Check it in Settings.")
    if r.status_code == 429:
        raise WebError(f"{name.title()} says too many searches for now. Try again later.")
    if r.status_code >= 400:
        raise WebError(f"The web search failed ({r.status_code}).")
    data = r.json()
    raw = (data.get("web") or {}).get("results", []) if name == "brave" else data.get("results", [])
    results = []
    for x in raw:
        url = str(x.get("url") or "")
        if url.startswith(("http://", "https://")):
            results.append({"title": _text(str(x.get("title") or url)), "url": url,
                            "snippet": _text(str(x.get("description") or x.get("content") or ""))[:500]})
    return results[:limit]


def read(url: str) -> dict:
    """One page's title and text (a PDF's first pages), shortened for the model: {title, url, text}."""
    url = (url or "").strip()
    with _client() as http:
        for _ in range(5):  # redirects, each checked: a public page can't send us to a local one
            if not public(url):
                raise WebError("That address isn't on the internet, so it isn't read.")
            try:
                r = http.get(url)
            except httpx.HTTPError as e:
                raise WebError(f"Couldn't open that page ({e}).") from e
            if r.is_redirect and r.headers.get("location"):
                url = str(r.url.join(r.headers["location"]))
                continue
            break
    if r.status_code >= 400:
        raise WebError(f"That page answered {r.status_code}.")
    data = r.content[:PAGE_BYTES]
    kind = r.headers.get("content-type", "")
    if "pdf" in kind or data[:5] == b"%PDF-":
        from pypdf import PdfReader
        try:
            reader = PdfReader(io.BytesIO(data))
            text = "\n".join((p.extract_text() or "") for p in reader.pages[:6])
        except Exception as e:  # noqa: BLE001
            raise WebError(f"Couldn't read that PDF ({e}).") from e
        return {"title": url.rsplit("/", 1)[-1], "url": url, "text": re.sub(r"[ \t]+", " ", text)[:PAGE_CHARS]}
    page = r.text
    title = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
    page = re.sub(r"<(head|script|style|noscript|svg|nav|footer|header)\b.*?</\1>", " ", page, flags=re.S | re.I)
    page = re.sub(r"<(br|p|div|li|h[1-6]|tr)\b[^>]*>", "\n", page, flags=re.I)
    text = "\n".join(line for line in (_text(x) for x in page.split("\n")) if line)
    return {"title": _text(title.group(1)) if title else url, "url": url, "text": text[:PAGE_CHARS]}


# The two tools as a model sees them (papers/ai/research.py runs the loop).
TOOLS = [
    {"name": "web_search", "description": "Search the web. Returns the first results: title, address and a snippet.",
     "schema": {"type": "object", "properties": {"query": {"type": "string", "description": "What to search for"}},
                "required": ["query"], "additionalProperties": False}},
    {"name": "read_page", "description": "Read a web page (or a PDF's first pages) as text, from an address a search returned.",
     "schema": {"type": "object", "properties": {"url": {"type": "string", "description": "The page's full address"}},
                "required": ["url"], "additionalProperties": False}},
]
