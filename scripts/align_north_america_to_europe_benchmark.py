#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.align_us_to_europe_benchmark import (
    BENCHMARK_VERSION,
    build_alignment,
    build_program,
    build_rules,
    file_record,
    load,
    write_json,
)


def doctoral_as_master(raw):
    admission = raw["admission"]
    provenance = raw["provenance"]
    return {
        "id": raw["id"],
        "schoolId": raw["schoolId"],
        "name": raw["name"],
        "identity": {"college": raw["college"], "degreeType": raw["cultivationType"]},
        "delivery": {
            "campus": "",
            "format": "",
            "duration": raw.get("europe", {}).get("duration", ""),
            "intake": raw.get("europe", {}).get("startDate", ""),
            "tuitionAndCosts2027": "；".join(
                value for value in [raw["funding"]["guaranteeAndDuration"], raw["funding"]["tuitionWaiverAndStipend"]] if value
            ),
        },
        "curriculum": {
            "courseworkAndQuantIntensity": raw["researchAreas"],
            "practicumAndCapstone": raw["outcomes"]["academicPlacement"],
        },
        "admissions": {
            "gpa": {"hardRequirement": admission["gpaRequirement"], "competitiveReference": ""},
            "englishProficiency": admission["englishProficiency"],
            "recommendations": admission["academicRecommendations"],
            "standardizedTests": admission["standardizedTests"],
            "applicationRoundsAndDeadlines2027": admission["deadline2027"],
            "otherMaterials": "；".join(
                value for value in [admission["researchAndWriting"], admission["supervisorContactPolicy"]] if value
            ),
            "lingnanFitAndPreparation": admission["lingnanResearchFit"],
            "sources": provenance["sources"] or ([provenance["sourceUrl"]] if provenance["sourceUrl"] else []),
            "sourceIds": provenance["sourceIds"] or ([provenance["primarySourceId"]] if provenance.get("primarySourceId") else []),
        },
        "recommendation": {
            "infoStatus": provenance["infoStatus"],
            "riskNotes": provenance["riskNotes"],
        },
        "provenance": provenance,
    }


def build_north_america_alignment(root: Path):
    root = Path(root).resolve()
    directory = root / "data/north-america"
    base = build_alignment(root)
    schools = {item["id"]: item for item in load(directory / "schools.json")}
    masters = load(directory / "programs.json")
    canada = [item for item in masters if schools[item["schoolId"]]["country"] == "加拿大"]
    canada_programs = [build_program(item, schools[item["schoolId"]], default_currency="CAD") for item in canada]
    canada_rules = [rule for item in canada for rule in build_rules(item, default_currency="CAD")]

    doctoral_raw = load(directory / "doctoral_programs.json")
    doctoral_masters = [doctoral_as_master(item) for item in doctoral_raw]
    doctoral_programs = [build_program(item, schools[item["schoolId"]], default_currency="USD") for item in doctoral_masters]
    doctoral_rules = [rule for item in doctoral_masters for rule in build_rules(item, default_currency="USD")]

    programs = base["programs"] + canada_programs + doctoral_programs
    rules = base["rules"] + canada_rules + doctoral_rules
    programs.sort(key=lambda item: item["programId"])
    rules.sort(key=lambda item: item["id"])
    missing_counts = Counter(field for item in programs for field in item["missingFields"])
    summary = {
        "benchmarkVersion": BENCHMARK_VERSION,
        "benchmarkPrograms": 26,
        "alignedPrograms": len(programs),
        "usPrograms": len(base["programs"]),
        "canadaPrograms": len(canada_programs),
        "doctoralPrograms": len(doctoral_programs),
        "applicationRules": len(rules),
        "missingFieldCounts": dict(sorted(missing_counts.items())),
        "ruleCategories": dict(sorted(Counter(item["category"] for item in rules).items())),
    }
    return {"programs": programs, "rules": rules, "summary": summary}


def update_metadata(root: Path, result):
    directory = root / "data/north-america"
    quality_path = directory / "data_quality.json"
    quality = load(quality_path)
    quality["northAmericaBenchmarkAlignment"] = result["summary"]
    write_json(quality_path, quality)

    manifest_path = directory / "manifest.json"
    manifest = load(manifest_path)
    manifest["counts"]["northAmericaBenchmarkPrograms"] = len(result["programs"])
    manifest["counts"]["northAmericaBenchmarkRules"] = len(result["rules"])
    manifest["integrity"]["northAmericaBenchmarkComplete"] = True
    manifest["integrity"]["northAmericaBenchmarkAllRulesProvisional"] = True
    manifest["northAmericaBenchmark"] = {
        "benchmarkVersion": BENCHMARK_VERSION,
        "benchmarkPrograms": 26,
        "scope": "All North America masters and direct doctoral programs",
        "usPrograms": 289,
        "canadaPrograms": 17,
        "doctoralPrograms": 132,
        "usAuditRetainedSeparately": True,
    }
    records = {
        "north_america_benchmark_alignment.json": len(result["programs"]),
        "north_america_application_rules.json": len(result["rules"]),
        "north_america_benchmark_summary.json": None,
        "data_quality.json": None,
    }
    for filename, count in records.items():
        entry = file_record(directory / filename, count)
        existing = next((item for item in manifest["files"] if item["path"] == filename), None)
        if existing:
            existing.update(entry)
        else:
            manifest["files"].append(entry)
    write_json(manifest_path, manifest)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    result = build_north_america_alignment(args.root)
    output = args.root / "data/north-america"
    write_json(output / "north_america_benchmark_alignment.json", result["programs"])
    write_json(output / "north_america_application_rules.json", result["rules"])
    write_json(output / "north_america_benchmark_summary.json", result["summary"])
    update_metadata(args.root, result)
    print(json.dumps({"output": str(output), **result["summary"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
