#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def manual_cost(cost_type, amount, currency, period, academic_year, original_text, is_estimate=False, applicant_group=None, amount_status="published", label=None):
    return {
        "id": "manual",
        "intakeId": "manual",
        "routeId": None,
        "costType": cost_type,
        "amountMin": amount,
        "amountMax": None,
        "currency": currency,
        "period": period,
        "academicYear": academic_year,
        "isEstimate": is_estimate,
        "originalText": original_text,
        "fx": None,
        "sourceRecordIds": [],
        "applicantGroup": applicant_group,
        "amountStatus": amount_status,
        "label": label or cost_type,
    }


def manual_result(program_id, school_id, living, url, title, academic_years, costs, excerpt):
    return {
        "programId": program_id,
        "schoolId": school_id,
        "living": living,
        "urls": [url],
        "checks": [
            {
                "status": "fetched",
                "httpStatus": 200,
                "finalUrl": url,
                "title": title,
                "academicYears": academic_years,
                "candidateCostCount": len(costs),
                "candidateCosts": costs,
                "textExcerpt": excerpt,
            }
        ],
    }


def augment(research_path: Path, manual_path: Path):
    payload = load(research_path)
    if not manual_path.exists():
        return payload
    manual = load(manual_path)
    manual_by_key = {
        (result["programId"], result["living"], result["checks"][0]["finalUrl"]): result
        for result in manual
    }
    existing = set()
    results = []
    for result in payload["results"]:
        checks = []
        for check in result["checks"]:
            key = (result["programId"], result["living"], check.get("finalUrl"))
            if key in manual_by_key:
                if key not in existing:
                    checks.append(manual_by_key[key]["checks"][0])
                    existing.add(key)
            else:
                if check.get("candidateCosts") and all(
                    candidate.get("id") == "manual" for candidate in check["candidateCosts"]
                ):
                    continue
                checks.append(check)
        if checks:
            results.append({**result, "checks": checks})
    for key, result in manual_by_key.items():
        if key not in existing:
            results.append(result)
            existing.add(key)
    payload["results"] = results
    payload["results"].sort(key=lambda item: (item["programId"], item["living"], item["checks"][0].get("finalUrl") or item["checks"][0].get("url", "")))
    payload["summary"]["fetched"] = sum(
        check.get("status") == "fetched" for result in payload["results"] for check in result["checks"]
    )
    payload["summary"]["fetchErrors"] = sum(
        check.get("status") == "fetch_error" for result in payload["results"] for check in result["checks"]
    )
    payload["summary"]["withCandidateCosts"] = sum(
        check.get("candidateCostCount", 0) > 0 for result in payload["results"] for check in result["checks"]
    )
    payload["summary"]["manualAdditions"] = len(manual)
    return payload


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--research", type=Path, default=ROOT / "build/na-cost-source-checks.json")
    parser.add_argument("--manual", type=Path, default=ROOT / "data/north-america/manual_cost_checks.json")
    args = parser.parse_args()
    payload = augment(args.research, args.manual)
    args.research.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.research), **payload["summary"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
