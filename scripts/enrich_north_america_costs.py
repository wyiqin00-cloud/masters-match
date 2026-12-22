#!/usr/bin/env python3

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.align_north_america_to_europe_benchmark import doctoral_as_master
from scripts.align_us_to_europe_benchmark import make_rule, write_json
from scripts.research_north_america_costs import GAP_MARKERS
from scripts.unified.common import stable_id


LIVING_MARKERS = ("生活", "住宿", "living", "housing", "accommodation", "residence", "room and board", "cost of attendance")


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def source_id(url: str):
    return "src." + hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]


def record_for_check(program, check, checked_at, living, default_currency="USD"):
    kind = "living" if living else "fee"
    evidence_id = stable_id("source-record", f"cost-enrichment:{program['id']}:{kind}:{check['finalUrl']}")
    excerpt = check["textExcerpt"]
    raw_payload = {
        "programId": program["id"],
        "schoolId": program["schoolId"],
        "kind": kind,
        "url": check["finalUrl"],
        "title": check["title"],
        "checkedAt": checked_at,
        "academicYears": check["academicYears"],
        "excerpt": excerpt,
    }
    records = []
    for index, candidate in enumerate(check["candidateCosts"]):
        cost = dict(candidate)
        cost["id"] = stable_id("cost", f"research:{program['id']}:{kind}:{check['finalUrl']}:{index}")
        cost["intakeId"] = program["id"]
        cost["sourceRecordIds"] = [evidence_id]
        cost["originalText"] = excerpt
        if candidate["id"] != "manual":
            if cost["amountMin"] is not None:
                cost["amountStatus"] = "pending_verification"
            if default_currency == "CAD" and "USD" not in excerpt.upper() and "US$" not in excerpt:
                cost["currency"] = "CAD"
        records.append(cost)
    if not records:
        records.append(
            {
                "id": stable_id("cost", f"research:{program['id']}:{kind}:{check['finalUrl']}:guidance"),
                "intakeId": program["id"],
                "routeId": None,
                "costType": "housing" if living else "tuition",
                "amountMin": None,
                "amountMax": None,
                "currency": None,
                "period": "unknown",
                "academicYear": check["academicYears"][0] if check["academicYears"] else None,
                "isEstimate": "估算" in excerpt or "约" in excerpt or "estimated" in excerpt.lower(),
                "originalText": excerpt,
                "fx": None,
                "sourceRecordIds": [evidence_id],
                "applicantGroup": None,
                "amountStatus": "published" if living else "pending_verification",
                "label": "官方生活/住宿指引" if living else "当届费用待核",
            }
        )
    source_record = {
        "id": evidence_id,
        "datasetId": "north-america",
        "collection": "cost_enrichment.json",
        "externalType": "officialCostEvidence",
        "externalKey": f"{program['id']}:{kind}:{check['finalUrl']}",
        "rawPayload": raw_payload,
        "contentHash": hashlib.sha256(json.dumps(raw_payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest(),
        "canonicalLinks": [{"entityType": "cost", "entityId": cost["id"]} for cost in records],
        "publicationStatus": "formal",
    }
    return source_record, records


def enrich(data_dir: Path, research_path: Path):
    research = load(research_path)
    master_programs = {item["id"]: item for item in load(data_dir / "programs.json")}
    programs = {
        **master_programs,
        **{item["id"]: doctoral_as_master(item) for item in load(data_dir / "doctoral_programs.json")},
    }
    canada_school_ids = {
        item["id"] for item in load(data_dir / "schools.json") if item["country"] == "加拿大"
    }
    previous_path = data_dir / "cost_enrichment.json"
    previous = load(previous_path) if previous_path.exists() else []
    retired_cost_ids = {
        link["entityId"]
        for record in previous
        for link in record["canonicalLinks"]
        if link["entityType"] == "cost"
    }
    retired_source_ids = {source_id(record["rawPayload"]["url"]) for record in previous}
    evidence_records = []
    costs_by_program = defaultdict(list)
    school_evidence = defaultdict(lambda: defaultdict(set))
    seen_checks = set()
    for result in research["results"]:
        program = programs[result["programId"]]
        school = program["schoolId"]
        living = result.get("living", False)
        for check in result["checks"]:
            if check["status"] != "fetched" or not check.get("textExcerpt", "").strip():
                continue
            if living and not any(marker in check["textExcerpt"].lower() for marker in LIVING_MARKERS):
                continue
            check_key = (program["id"], living, check["finalUrl"])
            if check_key in seen_checks:
                continue
            seen_checks.add(check_key)
            source_record, costs = record_for_check(
                program,
                check,
                research["checkedAt"],
                living,
                default_currency="CAD" if school in canada_school_ids else "USD",
            )
            if not costs:
                continue
            evidence_records.append(source_record)
            costs_by_program[program["id"]].extend(costs)
            school_evidence[school]["living" if living else "fee"].add(program["id"])
    aligned_path = data_dir / "us_benchmark_alignment.json"
    aligned = load(aligned_path)
    for item in aligned:
        existing = {cost["id"]: cost for cost in item["costItems"] if cost["id"] not in retired_cost_ids}
        for cost in costs_by_program.get(item["programId"], []):
            existing[cost["id"]] = cost
        item["costItems"] = list(existing.values())
    na_aligned_path = data_dir / "north_america_benchmark_alignment.json"
    na_aligned = load(na_aligned_path)
    for item in na_aligned:
        existing = {cost["id"]: cost for cost in item["costItems"] if cost["id"] not in retired_cost_ids}
        for cost in costs_by_program.get(item["programId"], []):
            existing[cost["id"]] = cost
        item["costItems"] = list(existing.values())

    sources_path = data_dir / "sources.json"
    sources = load(sources_path)
    for source in sources:
        source["references"] = [
            reference for reference in source["references"]
            if reference["entityType"] != "cost" or reference["entityId"] not in retired_cost_ids
        ]
    sources = [
        source for source in sources
        if source["id"] not in retired_source_ids or source["references"]
    ]
    by_id = {item["id"]: item for item in sources}
    for record in evidence_records:
        url = record["rawPayload"]["url"]
        sid = source_id(url)
        links = record["canonicalLinks"]
        if sid not in by_id:
            source = {
                "id": sid,
                "url": url,
                "host": urlparse(url).netloc,
                "references": [],
            }
            sources.append(source)
            by_id[sid] = source
        for link in links:
            reference = {"entityType": "cost", "entityId": link["entityId"]}
            if reference not in by_id[sid]["references"]:
                by_id[sid]["references"].append(reference)
    sources.sort(key=lambda item: item["url"])

    rule_files = ["application_rules.json", "north_america_application_rules.json"]
    new_rules_by_file = {}
    for filename in rule_files:
        path = data_dir / filename
        rules = [
            rule for rule in load(path)
            if rule.get("sourceSection") != "Official cost and living evidence"
        ]
        existing_ids = {item["id"] for item in rules}
        new_rules = []
        for record in evidence_records:
            raw = record["rawPayload"]
            program = programs[raw["programId"]]
            if filename == "application_rules.json" and (
                program["schoolId"] in canada_school_ids or program["id"].startswith("phd.")
            ):
                continue
            for index, cost_link in enumerate(record["canonicalLinks"]):
                cost = next(item for item in costs_by_program[raw["programId"]] if item["id"] == cost_link["entityId"])
                rule = make_rule(
                    program,
                    cost["costType"] + "_original",
                    index,
                    "住宿" if cost["costType"] in {"living", "housing"} else "费用",
                    cost["label"],
                    cost["originalText"],
                    requirementLevel="建议",
                    evidenceClass="官方建议",
                    systemAction="提示",
                    comparison="EQ" if cost["amountMin"] is not None else "TEXT_RULE",
                    thresholdNumber=cost["amountMin"],
                    thresholdUnit=cost["currency"],
                    thresholdText=cost["period"],
                    sources=[raw["url"]],
                    sourceIds=[source_id(raw["url"])],
                    checkedOn=raw["checkedAt"],
                    sourceSection="Official cost and living evidence",
                )
                if rule["id"] not in existing_ids:
                    new_rules.append(rule)
                    existing_ids.add(rule["id"])
        rules.extend(new_rules)
        rules.sort(key=lambda item: item["id"])
        new_rules_by_file[filename] = rules

    school_targets = defaultdict(Counter)
    for program in master_programs.values():
        text = program["delivery"]["tuitionAndCosts2027"]
        if any(marker in text for marker in GAP_MARKERS):
            school_targets[program["schoolId"]]["fee"] += 1
        if not any(marker in text.lower() for marker in ("生活", "住宿", "living", "housing")):
            school_targets[program["schoolId"]]["living"] += 1
    completed_schools = {
        school for school, targets in school_targets.items()
        if all(len(school_evidence[school][kind]) >= count for kind, count in targets.items())
    }
    return {
        "aligned": aligned,
        "northAmericaAligned": na_aligned,
        "sources": sources,
        "ruleFiles": new_rules_by_file,
        "evidenceRecords": evidence_records,
        "completedSchools": sorted(completed_schools),
        "summary": {
            "evidenceRecords": len(evidence_records),
            "costItems": sum(len(items) for items in costs_by_program.values()),
            "schoolsCompleted": len(completed_schools),
            "schoolsWithEvidence": len(school_evidence),
            "usRuleCategories": dict(sorted(Counter(item["category"] for item in new_rules_by_file["application_rules.json"]).items())),
            "northAmericaRuleCategories": dict(sorted(Counter(item["category"] for item in new_rules_by_file["north_america_application_rules.json"]).items())),
        },
    }


def update_checklist(root: Path, completed_schools):
    path = root / "docs/data/missing-data-checklist.md"
    lines = path.read_text(encoding="utf-8").splitlines()
    names = {item["id"]: item["name"] for item in load(root / "data/north-america/schools.json")}
    completed_names = {names[school] for school in completed_schools}
    output = []
    for line in lines:
        if line.startswith("- [ ] **北美｜"):
            school_name = line.split("**北美｜", 1)[1].split("**", 1)[0]
            if school_name in completed_names:
                line = line.replace("- [ ]", "- [x]", 1) + "（本轮已核验/补充）"
        output.append(line)
    path.write_text("\n".join(output) + "\n", encoding="utf-8")


def update_metadata(data_dir: Path, result):
    quality_path = data_dir / "data_quality.json"
    quality = load(quality_path)
    quality["northAmericaCostEnrichment"] = result["summary"]
    write_json(quality_path, quality)
    manifest_path = data_dir / "manifest.json"
    manifest = load(manifest_path)
    manifest["counts"]["costEnrichmentRecords"] = len(result["evidenceRecords"])
    manifest["counts"]["costEnrichmentCompletedSchools"] = len(result["completedSchools"])
    manifest["counts"]["sources"] = len(result["sources"])
    manifest["counts"]["applicationRules"] = len(result["ruleFiles"]["application_rules.json"])
    manifest["counts"]["northAmericaBenchmarkRules"] = len(result["ruleFiles"]["north_america_application_rules.json"])
    manifest["northAmericaCostEnrichment"] = result["summary"]
    us_summary_path = data_dir / "us_benchmark_summary.json"
    us_summary = load(us_summary_path)
    us_summary["applicationRules"] = len(result["ruleFiles"]["application_rules.json"])
    us_summary["ruleCategories"] = result["summary"]["usRuleCategories"]
    write_json(us_summary_path, us_summary)
    quality["usBenchmarkAlignment"] = us_summary
    na_summary_path = data_dir / "north_america_benchmark_summary.json"
    na_summary = load(na_summary_path)
    na_summary["applicationRules"] = len(result["ruleFiles"]["north_america_application_rules.json"])
    na_summary["ruleCategories"] = result["summary"]["northAmericaRuleCategories"]
    write_json(na_summary_path, na_summary)
    quality["northAmericaBenchmarkAlignment"] = na_summary
    write_json(quality_path, quality)
    records = {
        "cost_enrichment.json": len(result["evidenceRecords"]),
        "us_benchmark_alignment.json": len(result["aligned"]),
        "north_america_benchmark_alignment.json": len(result["northAmericaAligned"]),
        "application_rules.json": len(result["ruleFiles"]["application_rules.json"]),
        "north_america_application_rules.json": len(result["ruleFiles"]["north_america_application_rules.json"]),
        "sources.json": len(result["sources"]),
        "us_benchmark_summary.json": None,
        "north_america_benchmark_summary.json": None,
        "data_quality.json": None,
    }
    for filename, count in records.items():
        raw = (data_dir / filename).read_bytes()
        entry = {"path": filename, "records": count, "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
        existing = next((item for item in manifest["files"] if item["path"] == filename), None)
        if existing:
            existing.update(entry)
        else:
            manifest["files"].append(entry)
    write_json(manifest_path, manifest)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--research", type=Path, default=ROOT / "build/na-cost-source-checks.json")
    args = parser.parse_args()
    data_dir = args.root / "data/north-america"
    result = enrich(data_dir, args.research)
    write_json(data_dir / "us_benchmark_alignment.json", result["aligned"])
    write_json(data_dir / "north_america_benchmark_alignment.json", result["northAmericaAligned"])
    write_json(data_dir / "sources.json", result["sources"])
    for filename, rules in result["ruleFiles"].items():
        write_json(data_dir / filename, rules)
    write_json(data_dir / "cost_enrichment.json", result["evidenceRecords"])
    update_checklist(args.root, result["completedSchools"])
    update_metadata(data_dir, result)
    print(json.dumps(result["summary"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
