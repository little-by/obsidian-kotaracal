"""Regenerate the A/B/C venue metadata from CCF's corrected 7th edition.

Download the official PDF linked on SOURCE. With Python 3.10+ and PyMuPDF
(tested with 2.0), run python scripts/ccf-catalog.py /path/to/catalog.pdf
from a working copy. Add --check to compare without writing. The PDF and
extractor are not included in the plugin and this script makes no requests.
"""

import argparse
import hashlib
import json
import re
from pathlib import Path

import pymupdf

SOURCE = "https://www.ccf.org.cn/Academic_Evaluation/By_category/2026-03-31/870181.shtml"
EDITION = "2026-04-09"
SHA256 = "271b630b576bf8a4f802e767f5694caded93680e22b3a19bef7902591c45c1d3"
OUTPUT = Path(__file__).resolve().parents[1] / "src" / "ccf-catalog.json"

# One-based PDF pages, in order: journals A/B/C, conferences A/B/C.
# Fail on a changed document so page numbers cannot silently misclassify venues.
AREAS = (
    ("计算机体系结构/并行与分布计算/存储系统", 2, 3, 4, 5, (6, 7), (8, 9)),
    ("计算机网络", 10, 11, 12, 13, 14, (15, 16)),
    ("网络与信息安全", 17, 18, 19, 20, 21, (22, 23)),
    ("软件工程/系统软件/程序设计语言", 24, 25, 26, 27, (28, 29), (30, 31)),
    ("数据库/数据挖掘/内容检索", 32, 33, 34, 35, 36, 37),
    ("计算机科学理论", 38, 39, 40, 41, 42, 43),
    ("计算机图形学与多媒体", 44, 45, 46, 47, 48, (49, 50)),
    ("人工智能", 51, (52, 53), (54, 55, 56), 57, 58, (59, 60)),
    ("人机交互与普适计算", 61, 62, 63, 64, 65, 66),
    ("交叉/综合/新兴", 67, 68, 69, 70, 71, 72),
)
SECTIONS = tuple((kind, rank) for kind in ("journal", "conference") for rank in "ABC")

# The PDF omits some links and points others to a different venue (e.g.
# AsiaCCS to CCS, and SIGSPATIAL to the newsletter instead of the conference).
ID_OVERRIDES = {
    "PR": "journals/pr",
    "JCC": "conf/jcc",
    "HCC": "journals/hcc",
    "AsiaCCS": "conf/asiaccs",
    "HotSec": "conf/hotsec",
    "NCMMSC": "conf/ncmmsc",
    "JATS": "journals/jats",
    "IET Intelligent Transport Systems": "journals/iet-its",
    "EITEE": "journals/eitee",
    "SIGSPATIAL": "conf/gis",
}

# Use a publisher page or DBLP search when there is no dedicated DBLP index.
URL_OVERRIDES = {
    "journals/jasa": "https://pubs.aip.org/asa/jasa",
    "journals/jslhr": "https://pubs.asha.org/jslhr/aboutjslhr",
    "journals/cognition": "https://www.sciencedirect.com/journal/cognition",
    "journals/jats": "https://dl.acm.org/journal/jats",
    "journals/iet-its": "https://ietresearch.onlinelibrary.wiley.com/journal/17519578",
    "journals/eitee": "https://www.academax.com/EITEE/home",
    "conf/hotsec": "https://dblp.org/search?q=HotSec",
    "conf/ncmmsc": "https://dblp.org/search?q=NCMMSC",
}


def rows(page):
    tables = page.find_tables()
    table, = tables.tables
    # Use centers of text lines. Clipping glyphs to exact cell bounds in this
    # PDF loses spaces and can bring in pieces of the previous row.
    lines = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            x0, y0, x1, y1 = line["bbox"]
            text = "".join(s["text"] for s in line["spans"]).strip()
            lines.append(((x0 + x1) / 2, (y0 + y1) / 2, text))

    def cell(bounds):
        left, top, right, bottom = bounds
        return "\n".join(text for x, y, text in lines if left < x < right and top < y < bottom).strip()

    for row in table.rows:
        number, short, name, _, url = map(cell, row.cells)
        if number != "序号":
            yield int(number), short, name, url


def venue(area, kind, rank, short, name, url):
    short = short.replace("JCOMPLEXI\nTY", "JCOMPLEXITY").replace("CCF-\nTHPC", "CCF-THPC")
    short = short.split("（原")[0].replace("-\n", "").replace("+\n", "+")
    short = " ".join(short.split())
    name = " ".join(name.split("（原")[0].split())
    # The ECML-PKDD row gives two DBLP links. Use the first as its unique key.
    key = re.search(r"/db/((?:journals|conf)/[\w-]+)", "".join(url.split()))
    if (short or name) in ID_OVERRIDES:
        uid = ID_OVERRIDES[short or name]
    elif key:
        uid = key[1]
    elif short in ("JASA", "JSLHR", "Cognition", "BCRA"):
        uid = "journals/" + short.lower()
    else:
        raise ValueError(f"Unrecognized source for {name}")
    if not uid.startswith("conf/" if kind == "conference" else "journals/") or not name:
        raise ValueError(f"Invalid venue {uid}")

    # Clean spelling and line-wrap artifacts. Use the name when no short name
    # was given, with compact labels for the two titles containing subtitles.
    name = (name.replace("Man,and", "Man, and").replace("Human- Computer", "Human-Computer")
            .replace("EngineeringLanguages", "Engineering Languages").replace("onComputer", "on Computer")
            .replace("and learning systems", "and Learning Systems").removesuffix(" Springer")
            .replace("Network System Design", "Networked Systems Design")
            .replace("on Function Programming", "on Functional Programming"))
    label = short or {"journals/pe": "Performance Evaluation", "journals/smr": "JSEP"}.get(uid, name)
    return dict(id=uid, kind=kind, rank=rank, area=area, short=label, name=name,
                url=URL_OVERRIDES.get(uid, f"https://dblp.org/db/{uid}/index.html"))


def catalog(pdf):
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Expected the corrected 7th edition PDF linked on " + SOURCE)
    venues = {}
    with pymupdf.open(pdf) as doc:
        for area, *groups in AREAS:
            for (kind, rank), pages in zip(SECTIONS, groups, strict=True):
                expected = 1
                for page in pages if isinstance(pages, tuple) else [pages]:
                    for number, short, name, url in rows(doc[page - 1]):
                        if number != expected:
                            raise ValueError(f"Missing or reordered row on page {page}")
                        expected += 1
                        item = venue(area, kind, rank, short, name, url)
                        uid = item["id"]
                        if uid in venues:
                            previous = venues[uid]
                            if uid not in ("journals/tomccap", "journals/dke", "journals/ipl", "journals/ijis") or previous != dict(item, area=previous["area"]):
                                raise ValueError(f"Unexpected duplicate {uid}")
                            previous["otherAreas"] = [area]
                        else:
                            venues[uid] = item
    if len(venues) != 677 or sum(v["kind"] == "conference" for v in venues.values()) != 386:
        raise ValueError("Expected 386 conferences and 291 distinct journals")
    # Keep the original A/B entries and their ordering intact.
    ordered = sorted(venues.values(), key=lambda v: v["rank"] == "C")
    return {"edition": EDITION, "source": SOURCE, "venues": ordered}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    data = json.dumps(catalog(args.pdf), ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != data:
            raise SystemExit("The checked-in catalog is out of date.")
    else:
        OUTPUT.write_text(data, encoding="utf-8", newline="\n")
