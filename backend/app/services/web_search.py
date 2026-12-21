import html
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import httpx


@dataclass
class SearchSnippet:
    source: str
    title: str
    snippet: str
    url: str


def _strip_html(raw: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", raw or "")).strip()


def _fetch_google_news(query: str, limit: int) -> list[SearchSnippet]:
    results: list[SearchSnippet] = []
    try:
        resp = httpx.get(
            "https://news.google.com/rss/search",
            params={"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"},
            headers={"User-Agent": "NexusAI/1.0"},
            timeout=6.0,
            follow_redirects=True,
        )
        if resp.status_code != 200:
            return results
        root = ET.fromstring(resp.text)
        for item in root.findall("./channel/item")[:limit]:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            pub_date = (item.findtext("pubDate") or "").strip()
            source_el = item.find("source")
            publisher = (source_el.text or "News").strip() if source_el is not None else "News"
            if title:
                results.append(
                    SearchSnippet(
                        source=f"News ({publisher}, {pub_date})" if pub_date else f"News ({publisher})",
                        title=title,
                        snippet=title,
                        url=link,
                    )
                )
    except Exception:
        return results
    return results


def _fetch_wikipedia(query: str, limit: int) -> list[SearchSnippet]:
    results: list[SearchSnippet] = []
    try:
        resp = httpx.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "format": "json",
                "utf8": 1,
                "srlimit": limit,
            },
            headers={"User-Agent": "NexusAI/1.0"},
            timeout=6.0,
        )
        if resp.status_code != 200:
            return results
        items = resp.json().get("query", {}).get("search", [])
        for entry in items[:limit]:
            title = (entry.get("title") or "").strip()
            snippet = _strip_html(entry.get("snippet") or "")
            page_url = f"https://en.wikipedia.org/wiki/{title.replace(' ', '_')}"
            if title:
                results.append(
                    SearchSnippet(
                        source="Wikipedia",
                        title=title,
                        snippet=snippet,
                        url=page_url,
                    )
                )
    except Exception:
        return results
    return results


def search_web_context(query: str, max_results: int = 6) -> str:
    """Fetch live news and encyclopedia snippets for Web Search and Deep Research."""
    half = max(2, max_results // 2)
    news_hits = _fetch_google_news(query, limit=half)
    wiki_hits = _fetch_wikipedia(query, limit=half)
    combined = news_hits + wiki_hits

    if not combined:
        return (
            "Live web search returned no external results (network unavailable or no matches). "
            "Answer based on your knowledge and clearly note that live web results were unavailable."
        )

    lines = ["Live Web Search Results:"]
    for idx, item in enumerate(combined, start=1):
        lines.append(
            f"{idx}. [{item.source}] {item.title}\n"
            f"   Summary: {item.snippet}\n"
            f"   URL: {item.url}"
        )
    return "\n".join(lines)
