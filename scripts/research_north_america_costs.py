#!/usr/bin/env python3

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import ssl
import sys
import urllib.error
import urllib.request
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.unified.costs import parse_cost_text


GAP_MARKERS = ("尚未公布", "未公布", "待核", "未获取", "无法访问")
LIVING_MARKERS = ("生活", "住宿", "living", "housing", "accommodation", "residence", "room and board", "cost of attendance")
FEE_MARKERS = ("tuition", "fee", "cost", "aid", "scholarship", "tuitionandcosts")


class TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.title = ""
        self._skip = False
        self._title = False

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "noscript", "svg"}:
            self._skip = True
        if tag == "title":
            self._title = True

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript", "svg"}:
            self._skip = False
        if tag == "title":
            self._title = False

    def handle_data(self, data):
        if self._title:
            self.title += data
        if not self._skip and data.strip():
            self.parts.append(data.strip())


def select_source(program, living=False):
    urls = []
    if not living:
        urls.append(program["provenance"]["sourceUrl"])
    urls.extend(program["admissions"]["sources"])
    candidates = [url for url in urls if url and url.startswith("http")]
    markers = LIVING_MARKERS if living else FEE_MARKERS
    ranked = sorted(
        candidates,
        key=lambda url: (
            -sum(marker in url.lower() for marker in markers),
            -int(any(marker in url.lower() for marker in ("housing", "residence", "living")) if living else False),
        ),
    )
    return ranked[:2]


def extract_document(raw: bytes):
    parser = TextExtractor()
    parser.feed(raw.decode("utf-8", errors="replace"))
    text = re.sub(r"\s+", " ", " ".join(parser.parts))
    return parser.title.strip(), text


def relevant_excerpt(text: str, living=False):
    markers = LIVING_MARKERS if living else FEE_MARKERS
    sentences = re.split(r"(?<=[.!?。；])\s+", text)
    relevant = [sentence for sentence in sentences if any(marker in sentence.lower() for marker in markers)]
    return " ".join(relevant)[:6000] or text[:3000]


def fetch_source(program, living=False):
    result = {
        "programId": program["id"],
        "schoolId": program["schoolId"],
        "living": living,
        "urls": select_source(program, living),
        "checks": [],
    }
    for url in select_source(program, living):
        check = {"url": url}
        request = urllib.request.Request(
            url,
            headers={"User-Agent": "MastersMatchResearch/1.0 (+https://github.com/wyiqin00-cloud/masters-match)"},
        )
        try:
            with urllib.request.urlopen(request, timeout=15, context=ssl.create_default_context()) as response:
                raw = response.read(1_500_000)
                final_url = response.geturl()
                status = response.status
            title, text = extract_document(raw)
            years = sorted(set(re.findall(r"20\d{2}(?:[–—/-]\d{2})?", text)))
            relevant_text = relevant_excerpt(text, living)
            cost_items = parse_cost_text(
                relevant_text,
                source_record_id=program["provenance"]["sourceRecordId"],
                intake_id=program["id"],
                default_currency="USD",
                id_prefix=f"research:{program['id']}:{living}",
            )
            check.update(
                {
                    "status": "fetched",
                    "httpStatus": status,
                    "finalUrl": final_url,
                    "title": title,
                    "academicYears": years,
                    "candidateCostCount": sum(item["amountMin"] is not None for item in cost_items),
                    "candidateCosts": cost_items[:30],
                    "textExcerpt": relevant_text[:3000],
                }
            )
        except (urllib.error.URLError, TimeoutError, ValueError, ssl.SSLError) as error:
            check.update({"status": "fetch_error", "error": str(error)[:500]})
        result["checks"].append(check)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path, default=Path("build/na-cost-source-checks.json"))
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    programs = json.loads((args.root / "data/north-america/programs.json").read_text(encoding="utf-8"))
    targets = []
    for program in programs:
        fee_gap = any(marker in program["delivery"]["tuitionAndCosts2027"] for marker in GAP_MARKERS)
        living_gap = not any(marker in program["delivery"]["tuitionAndCosts2027"].lower() for marker in ("生活", "住宿", "living", "housing"))
        if fee_gap:
            targets.append((program, False))
        if living_gap:
            targets.append((program, True))
    targets = targets[: args.limit or None]
    started = datetime.now(ZoneInfo("Asia/Shanghai")).replace(microsecond=0).isoformat()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = [executor.submit(fetch_source, program, living) for program, living in targets]
        results = [future.result() for future in concurrent.futures.as_completed(futures)]
    payload = {
        "checkedAt": started,
        "targets": len(targets),
        "results": results,
        "summary": {
            "targets": len(targets),
            "feeTargets": sum(not living for _, living in targets),
            "livingTargets": sum(living for _, living in targets),
            "fetched": sum(check.get("status") == "fetched" for result in results for check in result["checks"]),
            "fetchErrors": sum(check.get("status") == "fetch_error" for result in results for check in result["checks"]),
            "withCandidateCosts": sum(check.get("candidateCostCount", 0) > 0 for result in results for check in result["checks"]),
        },
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.output), **payload["summary"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
