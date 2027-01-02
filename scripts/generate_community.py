#!/usr/bin/env python3
"""Inject GitHub Discussions categories and latest threads into the static Community page.

Falls back to static category links when no GitHub token/network is available so
local previews and builds never fail because of the Discussions API.
"""

import argparse
import html
import json
import os
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime

QUERY = """
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    discussionCategories(first: 20) {
      nodes { name description slug }
    }
    discussions(first: 15, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number
        title
        url
        isAnswered
        createdAt
        updatedAt
        upvoteCount
        author { login }
        category { name slug }
        comments { totalCount }
        bodyText
      }
    }
  }
}
"""

DEFAULT_CATEGORIES = [
    {"name": "Q&A", "slug": "q-a", "description": "Ask the community for help"},
    {"name": "General", "slug": "general", "description": "Chat about anything and everything here"},
    {"name": "Ideas", "slug": "ideas", "description": "Share ideas for new features"},
    {"name": "Show and tell", "slug": "show-and-tell", "description": "Show off something you've made"},
    {"name": "Announcements", "slug": "announcements", "description": "Updates from maintainers"},
    {"name": "Polls", "slug": "polls", "description": "Take a vote from the community"},
]

CATEGORY_ORDER = ["q-a", "general", "ideas", "show-and-tell", "announcements", "polls"]
CATEGORY_ICONS = {
    "q-a": "ms-ability-investigate",
    "general": "ms-ability-party",
    "ideas": "ms-ability-discover",
    "show-and-tell": "ms-ability-adventure",
    "announcements": "ms-ability-ascend",
    "polls": "ms-ability-surveil",
}


def get_token() -> str | None:
    for env in ("GITHUB_TOKEN", "GH_TOKEN"):
        value = os.environ.get(env)
        if value and value.strip():
            return value.strip()
    try:
        result = subprocess.run(
            ["gh", "auth", "token"],
            check=True,
            capture_output=True,
            text=True,
            timeout=5,
        )
        token = result.stdout.strip()
        return token or None
    except Exception:
        return None


def fetch_discussions(repo: str, token: str | None) -> dict:
    if not token:
        raise RuntimeError("No GitHub token available")
    owner, name = repo.split("/", 1)
    payload = json.dumps(
        {"query": QUERY, "variables": {"owner": owner, "name": name}}
    ).encode("utf-8")
    request = urllib.request.Request(
        "https://api.github.com/graphql",
        data=payload,
        headers={
            "Authorization": f"bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "rhystic-tracker-website",
        },
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        body = json.loads(response.read().decode("utf-8"))
    if body.get("errors"):
        raise RuntimeError(f"GitHub GraphQL errors: {body['errors']}")
    repo_data = body.get("data", {}).get("repository")
    if not repo_data:
        raise RuntimeError("Repository not found in GraphQL response")
    return repo_data


def format_date(timestamp: str | None) -> str:
    if not timestamp:
        return ""
    try:
        dt = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        return f"{dt.strftime('%b')} {dt.day}, {dt.year}"
    except ValueError:
        return timestamp[:10]


def truncate(text: str, length: int = 190) -> str:
    compact = " ".join((text or "").split())
    if len(compact) <= length:
        return compact
    return compact[: length - 1].rstrip() + "…"


def render_categories(categories: list[dict], repo: str) -> str:
    by_slug = {c.get("slug"): c for c in categories if c.get("slug")}
    slugs = [s for s in CATEGORY_ORDER if s in by_slug]
    slugs += [s for s in by_slug if s not in CATEGORY_ORDER]
    cards = []
    for slug in slugs:
        cat = by_slug[slug]
        name = html.escape(cat.get("name") or slug)
        description = html.escape(cat.get("description") or "")
        icon = CATEGORY_ICONS.get(slug, "ms-ability-party")
        is_primary = slug == "q-a"
        category_url = f"https://github.com/{repo}/discussions/categories/{slug}"
        new_url = f"https://github.com/{repo}/discussions/new?category={slug}"
        primary_label = "Ask a Question" if is_primary else f"New {name}"
        new_link = ""
        if slug not in ("announcements",):
            new_link = (
                f'<a class="cat-action" href="{new_url}" target="_blank" rel="noopener">'
                f"{html.escape(primary_label)}</a>"
            )
        cards.append(
            f"""
            <article class="cat-row{' cat-row-primary' if is_primary else ''}">
              <div class="cat-glyph" aria-hidden="true"><span class="ms {icon}"></span></div>
              <div class="cat-body">
                <h3>{name}</h3>
                <p>{description}</p>
              </div>
              <div class="cat-links">
                <a class="cat-browse" href="{category_url}" target="_blank" rel="noopener">Browse &rarr;</a>
                {new_link}
              </div>
            </article>"""
        )
    return "".join(cards)


def render_threads(discussions: list[dict]) -> str:
    if not discussions:
        return """
        <div class="thread-empty">
          <h3>No threads posted yet</h3>
          <p>Start a Q&amp;A topic, report how a build behaves on your setup, or share an idea. Threads appear here automatically on the next site build.</p>
          <a class="btn btn-primary" href="https://github.com/Balthazzahr/Rhystic-Tracker/discussions/new?category=q-a" target="_blank" rel="noopener">Ask a Question</a>
        </div>"""
    rows = []
    for item in discussions:
        url = html.escape(item.get("url") or f"https://github.com/Balthazzahr/Rhystic-Tracker/discussions/{item.get('number', '')}")
        title = html.escape(item.get("title") or "Untitled discussion")
        category = item.get("category") or {}
        cat_name = html.escape(category.get("name") or "Discussion")
        cat_slug = category.get("slug") or ""
        author = html.escape((item.get("author") or {}).get("login") or "ghost")
        excerpt = html.escape(truncate(item.get("bodyText") or ""))
        updated = html.escape(format_date(item.get("updatedAt") or item.get("createdAt")))
        replies = (item.get("comments") or {}).get("totalCount") or 0
        upvotes = item.get("upvoteCount") or 0
        is_answered = bool(item.get("isAnswered"))
        badges = [f'<span class="thread-cat" data-cat="{html.escape(cat_slug)}">{cat_name}</span>']
        if is_answered:
            badges.append('<span class="thread-badge thread-badge-answered">Answered</span>')
        elif cat_slug == "q-a":
            badges.append('<span class="thread-badge thread-badge-open">Needs answer</span>')
        rows.append(
            f"""
            <a class="thread-row" href="{url}" target="_blank" rel="noopener">
              <div class="thread-main">
                <div class="thread-badges">{''.join(badges)}<span class="thread-author">@{author}</span></div>
                <h3>{title}</h3>
                {f'<p class="thread-excerpt">{excerpt}</p>' if excerpt else ''}
              </div>
              <div class="thread-stats">
                <span class="tabular-nums"><strong>{replies}</strong> repl{'y' if replies == 1 else 'ies'}</span>
                <span class="tabular-nums"><strong>{upvotes}</strong> upvote{'s' if upvotes != 1 else ''}</span>
                <span class="thread-date tabular-nums">{updated}</span>
                <span class="thread-open" aria-hidden="true">Open &nearr;</span>
              </div>
            </a>"""
        )
    return '<div class="thread-list">' + "".join(rows) + "</div>"


def render_stats(total: int, answered: int, loaded: bool) -> str:
    if not loaded:
        return (
            'Thread list updates when the site builds. '
            '<a href="https://github.com/Balthazzahr/Rhystic-Tracker/discussions" target="_blank" rel="noopener">Browse GitHub Discussions &nearr;</a>'
        )
    return (
        f'<span class="tabular-nums"><strong>{total}</strong> discussion{"s" if total != 1 else ""}</span>'
        f' <span class="sep">&middot;</span> '
        f'<span class="tabular-nums"><strong>{answered}</strong> answered</span>'
        f' <span class="sep">&middot;</span> hosted on GitHub Discussions'
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default="Balthazzahr/Rhystic-Tracker")
    parser.add_argument("--file", required=True, help="Staged community.html to update")
    args = parser.parse_args()

    path = pathlib.Path(args.file)
    page = path.read_text(encoding="utf-8")

    loaded = False
    categories = DEFAULT_CATEGORIES
    discussions: list[dict] = []
    total = 0
    answered = 0
    try:
        data = fetch_discussions(args.repo, get_token())
        fetched_categories = (data.get("discussionCategories") or {}).get("nodes") or []
        if fetched_categories:
            categories = fetched_categories
        discussion_data = data.get("discussions") or {}
        discussions = discussion_data.get("nodes") or []
        total = discussion_data.get("totalCount") or len(discussions)
        answered = sum(1 for item in discussions if item.get("isAnswered"))
        loaded = True
    except Exception as exc:  # noqa: BLE001 - fallback is intentional
        print(f"[community] Using fallback discussion data: {exc}", file=sys.stderr)

    page = page.replace("<!--COMMUNITY_CATEGORIES-->", render_categories(categories, args.repo))
    page = page.replace("<!--COMMUNITY_THREADS-->", render_threads(discussions))
    page = page.replace("<!--COMMUNITY_STATS-->", render_stats(total, answered, loaded))
    path.write_text(page, encoding="utf-8")
    print(f"Rendered community page ({'live' if loaded else 'fallback'}, {len(discussions)} threads)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
