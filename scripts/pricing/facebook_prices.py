#!/usr/bin/env python3
"""Pick material prices out of supplier Facebook posts that were saved by hand.

This script does not visit Facebook. Facebook's terms forbid automated
scraping, and a logged-in scraper puts the account at risk. Instead, someone
copies supplier posts into text files (or saves a page with the browser's
"Save Page As") and this script reads those files.

It writes candidate prices for the owner to check. It never writes to the
database and never changes a live price:

  output/prices/facebook-candidates.json   every price found, with its post
  output/prices/facebook-candidates.csv    the same, for a spreadsheet
  output/prices/facebook-pending-matches.csv
      the USD rows, in the columns of the pending_matches table, so the owner
      can import them and confirm or reject each one on Admin -> Scraper review

Run:  python3 scripts/pricing/facebook_prices.py <folder-or-files> [--out DIR]
See scripts/pricing/README.md for the input format.
"""
from __future__ import annotations

import argparse
import csv
import html
import json
import re
import sys
from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
ALIASES_FILE = HERE / "material-aliases.json"
TANKS_FILE = ROOT / "src" / "lib" / "catalog" / "waterTanks.json"

# ── Posts ────────────────────────────────────────────────────────────────────


@dataclass
class Post:
    page: str
    text: str
    post_date: Optional[str] = None  # ISO date, if the post or file says
    url: Optional[str] = None
    source_file: str = ""


@dataclass
class Candidate:
    page: str
    post_date: Optional[str]
    post_url: Optional[str]
    product: str
    spec: str
    price: float
    currency: str  # USD or ZiG
    unit: str
    material_id: Optional[str]
    confidence: float
    match_method: str
    source_file: str
    line: str
    notes: List[str] = field(default_factory=list)


HEADER = re.compile(r"^\s*(page|date|posted|url|link)\s*:\s*(.+?)\s*$", re.I)
SEPARATOR = re.compile(r"^\s*(?:-{3,}|={3,}|_{3,})\s*$")
MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def parse_date(value: str) -> Optional[str]:
    """Read a post date: 2026-12-01, 01/12/2026 (day first), 1 Dec 2026, December 1, 2026."""
    value = value.strip()
    m = re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", value)
    if m:
        return _iso(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.search(r"\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b", value)
    if m:  # Zimbabwe writes day first
        return _iso(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b", value)
    if m and m.group(2)[:3].lower() in MONTHS:
        return _iso(int(m.group(3)), MONTHS[m.group(2)[:3].lower()], int(m.group(1)))
    m = re.search(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b", value)
    if m and m.group(1)[:3].lower() in MONTHS:
        return _iso(int(m.group(3)), MONTHS[m.group(1)[:3].lower()], int(m.group(2)))
    return None


def _iso(y: int, mo: int, d: int) -> Optional[str]:
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


def page_from_filename(path: Path) -> str:
    return re.sub(r"[-_]+", " ", path.stem).strip().title()


def split_text_posts(text: str, default_page: str, source_file: str) -> List[Post]:
    """Posts are separated by a line of --- ; each may start with Page:, Date:, URL: lines."""
    posts: List[Post] = []
    page = default_page
    for block in _blocks(text):
        post = Post(page=page, text="", source_file=source_file)
        body: List[str] = []
        in_header = True
        for line in block:
            header = HEADER.match(line) if in_header else None
            if header:
                key, value = header.group(1).lower(), header.group(2)
                if key == "page":
                    post.page = page = value  # carries on to the next posts in the file
                elif key in ("date", "posted"):
                    post.post_date = parse_date(value)
                else:
                    post.url = value
                continue
            if line.strip():
                in_header = False
            body.append(line)
        post.text = "\n".join(body).strip()
        if post.text:
            posts.append(post)
    return posts


def _blocks(text: str) -> Iterable[List[str]]:
    block: List[str] = []
    for line in text.splitlines():
        if SEPARATOR.match(line):
            if block:
                yield block
            block = []
        else:
            block.append(line)
    if block:
        yield block


class _TextExtractor(HTMLParser):
    """Visible text from a saved page, split into posts at role="article"."""

    BLOCK = {"div", "p", "br", "li", "span", "h1", "h2", "h3", "h4", "tr"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.depth = 0
        self.article_depth: Optional[int] = None
        self.articles: List[List[str]] = []
        self.loose: List[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip += 1
            return
        if tag in ("br", "img", "input", "meta", "link", "hr"):
            self._text("\n")
            return
        self.depth += 1
        if self.article_depth is None and dict(attrs).get("role") == "article":
            self.article_depth = self.depth
            self.articles.append([])
        if tag in self.BLOCK:
            self._text("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip = max(0, self.skip - 1)
            return
        if tag in ("br", "img", "input", "meta", "link", "hr"):
            return
        if tag in self.BLOCK:
            self._text("\n")
        if self.article_depth is not None and self.depth == self.article_depth:
            self.article_depth = None
        self.depth -= 1

    def handle_data(self, data):
        if not self.skip:
            self._text(data)

    def _text(self, data: str) -> None:
        (self.articles[-1] if self.article_depth is not None else self.loose).append(data)


def split_html_posts(text: str, default_page: str, source_file: str) -> List[Post]:
    parser = _TextExtractor()
    parser.feed(text)
    chunks = ["".join(a) for a in parser.articles] or ["".join(parser.loose)]
    posts = []
    for chunk in chunks:
        lines = [re.sub(r"[ \t ]+", " ", l).strip() for l in html.unescape(chunk).splitlines()]
        body = "\n".join(l for l in lines if l)
        if body:
            posts.append(Post(page=default_page, text=body, post_date=_first_date(body), source_file=source_file))
    return posts


def _first_date(text: str) -> Optional[str]:
    for line in text.splitlines()[:6]:  # a saved post shows its date near the top
        found = parse_date(line)
        if found:
            return found
    return None


def load_json_posts(text: str, default_page: str, source_file: str) -> List[Post]:
    """A JSON list of {"page", "date", "url", "text"} objects."""
    rows = json.loads(text)
    if isinstance(rows, dict):
        rows = rows.get("posts", [])
    posts = []
    for row in rows:
        body = str(row.get("text") or row.get("message") or "").strip()
        if body:
            posts.append(Post(
                page=str(row.get("page") or default_page),
                text=body,
                post_date=parse_date(str(row.get("date") or row.get("created_time") or "")),
                url=row.get("url") or row.get("permalink_url"),
                source_file=source_file,
            ))
    return posts


def load_posts(paths: Iterable[Path]) -> List[Post]:
    posts: List[Post] = []
    for path in paths:
        files = sorted(p for p in path.rglob("*") if p.is_file()) if path.is_dir() else [path]
        for file in files:
            suffix = file.suffix.lower()
            if suffix not in (".txt", ".md", ".html", ".htm", ".json"):
                continue
            text = file.read_text(encoding="utf-8", errors="replace")
            page = page_from_filename(file)
            name = str(file)
            if suffix in (".html", ".htm"):
                posts.extend(split_html_posts(text, page, name))
            elif suffix == ".json":
                posts.extend(load_json_posts(text, page, name))
            else:
                posts.extend(split_text_posts(text, page, name))
    return posts


# ── Prices ───────────────────────────────────────────────────────────────────

AMOUNT = r"(\d{1,3}(?:[ ,]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"
USD_BEFORE = r"(?:US\s?\$|USD\s?\$?|\$)"
ZIG_BEFORE = r"(?:ZiG|ZWG|ZIG)"
PRICE = re.compile(
    rf"(?P<usd_pre>{USD_BEFORE})\s?{AMOUNT.replace('(', '(?P<a1>', 1)}"
    rf"|(?P<zig_pre>{ZIG_BEFORE})\s?{AMOUNT.replace('(', '(?P<a2>', 1)}"
    rf"|{AMOUNT.replace('(', '(?P<a3>', 1)}\s?(?P<post>USD|usd|US\$|ZiG|ZWG|ZIG|zig)\b(?!\s?\d)",
    # The last form skips "32.5 ZiG 330": there ZiG belongs to the 330 after it.
)
# What a price is per, when the post says so right after it.
UNIT = re.compile(
    r"^\s*(?:/|per\b|a\b|each\b|ea\b|@)\s*"
    r"(?P<unit>(?:\d+\s*)?(?:bags?|each|pieces?|pcs|units?|sheets?|lengths?|rolls?|tonnes?|tons?|cubes?|"
    r"m[23²³]?|metres?|meters?|litres?|kg|1000|thousand|bricks?|trips?|loads?))?",
    re.I,
)
SPEC_PATTERNS = [
    re.compile(r"\b\d{1,3}(?:[ ,]?\d{3})*\s?(?:l|lt|ltr|ltrs|litres?|liters?)\b", re.I),
    re.compile(r"\b\d+(?:\.\d+)?\s?(?:kg|mm|cm|m|hp|kw|w|kva|ah|v)\b", re.I),
    re.compile(r"\b\d+(?:\.\d+)?\s?x\s?\d+(?:\.\d+)?(?:\s?x\s?\d+(?:\.\d+)?)?\s?(?:mm|m)?\b", re.I),
    re.compile(r"\b(?:32\.5|42\.5|22\.5)\s?[nr]?\b", re.I),
    re.compile(r"\by\d{1,2}\b", re.I),
]
NOISE = re.compile(
    r"\b(?:call|whatsapp|app|inbox|dm|contact|delivery|deliver|available|now|only|price|prices|special|"
    r"promo|promotion|offer|sale|cash|ecocash|swipe|from|starting|at|get|yours|today|in stock|for|"
    r"this week|this month|while stocks last|a|an)\b",
    re.I,
)
PHONE = re.compile(r"(?:\+?263|\b0)7\d[\s-]?\d{3}[\s-]?\d{3,4}\b")
LITRES = re.compile(r"\b(\d{1,3}(?:[ ,]?\d{3})*|\d+)\s?(?:l|lt|ltr|ltrs|litres?|liters?)\b", re.I)


def _amount(text: str) -> float:
    return float(re.sub(r"[ ,]", "", text))


def find_prices(line: str) -> List[Tuple[int, int, float, str]]:
    """(start, end, amount, currency) for each price in a line."""
    found = []
    for m in PRICE.finditer(line):
        if m.group("a1"):
            amount, currency = m.group("a1"), "USD"
        elif m.group("a2"):
            amount, currency = m.group("a2"), "ZiG"
        else:
            amount = m.group("a3")
            currency = "USD" if m.group("post").upper().startswith("US") else "ZiG"
        value = _amount(amount)
        if value > 0:
            found.append((m.start(), m.end(), value, currency))
    return found


def clean_product(text: str) -> str:
    text = PHONE.sub(" ", text)
    text = re.sub(r"[\U0001F000-\U0001FAFF☀-➿️]", " ", text)  # emoji
    text = NOISE.sub(" ", text)
    text = re.sub(r"[*#@:=~|•!?]+", " ", text)
    text = re.sub(r"\s+-\s*$|^\s*-\s+", " ", text)
    text = re.sub(r"\s{2,}", " ", text)
    return text.strip(" -,.;:()[]/").strip()


def spec_of(text: str) -> str:
    found: List[str] = []
    for pattern in SPEC_PATTERNS:
        for m in pattern.finditer(text):
            value = re.sub(r"\s+", "", m.group(0)).lower()
            if value not in found:
                found.append(value)
    return ", ".join(found)


def extract_from_post(post: Post, matcher: "Matcher") -> List[Candidate]:
    candidates: List[Candidate] = []
    previous = ""  # the last line without a price: "Price: $120" belongs to it
    for raw in post.text.splitlines():
        line = raw.strip()
        if not line:
            continue
        prices = find_prices(line)
        if not prices:
            if clean_product(line):
                previous = line
            continue
        cursor = 0
        for index, (start, end, amount, currency) in enumerate(prices):
            unit_match = UNIT.match(line[end:])
            unit = (unit_match.group("unit") or "") if unit_match else ""
            after = end + (unit_match.end() if unit_match and unit else 0)
            segment = line[cursor:start]
            notes: List[str] = []
            if not clean_product(segment):
                if index == 0:
                    # "$120 for a 5000L tank": the product follows the price.
                    next_start = prices[1][0] if len(prices) > 1 else len(line)
                    segment = line[after:next_start]
                    if clean_product(segment):
                        after = next_start
                if not clean_product(segment):
                    segment = previous
                    if segment:
                        notes.append("product taken from the line above the price")
            if len(prices) > 1 and re.match(r"^\s*(?:-|–|to)\s*$", line[prices[index - 1][1]:start] if index else ""):
                continue  # second half of a range such as "$120 - $150"; first half kept
            if index + 1 < len(prices) and re.match(r"^\s*(?:-|–|to)\s*$", line[end:prices[index + 1][0]]):
                notes.append(f"price range up to {prices[index + 1][2]:g}; lower figure kept")
            cursor = max(after, end)
            product = clean_product(segment)
            if not product:
                continue
            material_id, confidence, method, match_notes = matcher.match(product)
            if not post.post_date:
                notes.append("post date unknown: check before using")
            candidates.append(Candidate(
                page=post.page, post_date=post.post_date, post_url=post.url,
                product=product, spec=spec_of(product), price=amount, currency=currency,
                unit=unit.lower(), material_id=material_id, confidence=confidence,
                match_method=method, source_file=post.source_file, line=line,
                notes=notes + match_notes,
            ))
    return candidates


# ── Matching to catalog ids ──────────────────────────────────────────────────


def _normalize(value: str) -> str:
    """Same as normalizeText in scripts/pricing/scrape.mjs."""
    value = re.sub(r"\s+", " ", value.lower())
    return re.sub(r"[^a-z0-9 .-]", "", value).strip()


class Matcher:
    def __init__(self, aliases: Dict[str, str], tanks: List[dict]) -> None:
        self.aliases = sorted(((_normalize(k), v) for k, v in aliases.items()), key=lambda kv: -len(kv[0]))
        self.tanks = tanks

    @classmethod
    def from_repo(cls) -> "Matcher":
        aliases = json.loads(ALIASES_FILE.read_text(encoding="utf-8"))
        tanks = json.loads(TANKS_FILE.read_text(encoding="utf-8"))["types"]
        return cls(aliases, tanks)

    def match(self, product: str) -> Tuple[Optional[str], float, str, List[str]]:
        text = _normalize(product)
        if re.search(r"\btanks?\b|\bjojo\b", text):
            return self._tank(text)
        for alias, material_id in self.aliases:
            if alias and re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", text):
                return material_id, 0.8, "alias", []
        return None, 0.0, "none", ["no catalog match: choose the material on review"]

    def _tank(self, text: str) -> Tuple[Optional[str], float, str, List[str]]:
        if re.search(r"\bseptic\b|\bgas\b|\bfuel\b|\bdiesel\b|\bpressure\b|\bfish\b", text):
            return None, 0.0, "none", ["not a water storage tank"]
        size = LITRES.search(text)
        if not size:
            return None, 0.0, "none", ["tank size not stated"]
        litres = int(re.sub(r"[ ,]", "", size.group(1)))
        tank_type, method, confidence, notes = None, "tank-type", 0.9, []
        for tank in self.tanks:
            if tank["type"] == "vertical":
                continue  # its words ("standard", "jojo") also appear on other types
            if any(re.search(rf"\b{re.escape(a)}\b", text) for a in tank["aliases"]):
                tank_type = tank
                break
        if tank_type is None:
            tank_type = next(t for t in self.tanks if t["type"] == "vertical")
            if not any(re.search(rf"\b{re.escape(a)}\b", text) for a in tank_type["aliases"]):
                method, confidence = "tank-type-assumed", 0.5
                notes.append("tank type not stated: assumed vertical")
        if litres not in tank_type["litres"]:
            return None, 0.0, "none", notes + [f"{litres} L {tank_type['type']} tank is not in the catalog"]
        return f"tank-{tank_type['type']}-{litres}", confidence, method, notes


# ── Output ───────────────────────────────────────────────────────────────────

CSV_FIELDS = ["page", "post_date", "post_url", "product", "spec", "price", "currency", "unit",
              "material_id", "confidence", "match_method", "notes", "line", "source_file"]
PENDING_FIELDS = ["scraped_name", "scraped_price", "source_url", "suggested_material_code",
                  "confidence", "match_method"]


def dedupe(candidates: List[Candidate]) -> List[Candidate]:
    seen = set()
    unique = []
    for c in candidates:
        key = (c.page.lower(), c.product.lower(), c.price, c.currency, c.post_date)
        if key not in seen:
            seen.add(key)
            unique.append(c)
    return unique


def pending_row(c: Candidate) -> Dict[str, object]:
    """A pending_matches row (migration 015). USD only: scraped_price has no currency column."""
    when = c.post_date or "date unknown"
    return {
        "scraped_name": f"{c.product} [{c.unit or 'unit not stated'}] ({c.page}, {when})",
        "scraped_price": f"{c.price:.2f}",
        "source_url": c.post_url or "",
        "suggested_material_code": c.material_id or "",
        "confidence": f"{c.confidence:.2f}",
        "match_method": f"facebook-saved-post:{c.match_method}",
    }


def write_outputs(candidates: List[Candidate], out_dir: Path) -> Dict[str, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = {
        "json": out_dir / "facebook-candidates.json",
        "csv": out_dir / "facebook-candidates.csv",
        "pending": out_dir / "facebook-pending-matches.csv",
    }
    payload = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "note": "Candidates only. Nothing here is a live price until the owner confirms it.",
        "candidates": [asdict(c) for c in candidates],
    }
    paths["json"].write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    with paths["csv"].open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_FIELDS, extrasaction="ignore")
        writer.writeheader()
        for c in candidates:
            row = asdict(c)
            row["notes"] = "; ".join(c.notes)
            writer.writerow(row)
    with paths["pending"].open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=PENDING_FIELDS)
        writer.writeheader()
        for c in candidates:
            if c.currency == "USD":
                writer.writerow(pending_row(c))
    return paths


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("inputs", nargs="+", type=Path, help="files or folders of saved posts (.txt .md .html .json)")
    parser.add_argument("--out", type=Path, default=ROOT / "output" / "prices", help="output folder (default output/prices)")
    args = parser.parse_args(argv)

    missing = [str(p) for p in args.inputs if not p.exists()]
    if missing:
        print(f"Not found: {', '.join(missing)}", file=sys.stderr)
        return 2
    posts = load_posts(args.inputs)
    matcher = Matcher.from_repo()
    candidates = dedupe([c for post in posts for c in extract_from_post(post, matcher)])
    paths = write_outputs(candidates, args.out)

    matched = sum(1 for c in candidates if c.material_id)
    zig = sum(1 for c in candidates if c.currency == "ZiG")
    print(f"{len(posts)} posts, {len(candidates)} prices, {matched} matched to a catalog item, {zig} in ZiG.")
    for c in candidates:
        print(f"  {c.currency} {c.price:>10,.2f}  {c.material_id or '-':<24} {c.product[:50]}  ({c.page})")
    for key, path in paths.items():
        print(f"Wrote {path}")
    print("Nothing was written to the database. Review the candidates before any price changes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
