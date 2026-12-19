#!/usr/bin/env python3

from __future__ import annotations

import argparse
import copy
import json
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.unified import build_dataset


def resolve_local_refs(value, document):
    if isinstance(value, dict):
        if "$ref" in value:
            target = document
            for part in value["$ref"][2:].split("/"):
                target = target[part.replace("~1", "/").replace("~0", "~")]
            return resolve_local_refs(copy.deepcopy(target), document)
        return {key: resolve_local_refs(item, document) for key, item in value.items()}
    if isinstance(value, list):
        return [resolve_local_refs(item, document) for item in value]
    return value


def validate_contract(spec, unified_schema, dataset):
    errors = []
    required_paths = {
        "/api/v1/datasets/current",
        "/api/v1/institutions",
        "/api/v1/institutions/{institutionId}",
        "/api/v1/programs",
        "/api/v1/programs/{programId}",
        "/api/v1/intakes/{intakeId}",
        "/api/v1/sources/{sourceId}",
        "/api/v1/taxonomies",
        "/api/v1/matches:evaluate",
    }
    if set(spec.get("paths", {})) != required_paths:
        errors.append("API path set differs from the unified contract")
    operation_ids = []
    operation_count = 0
    for path, path_item in spec.get("paths", {}).items():
        declared = {part.strip("{}") for part in re.findall(r"\{[^}]+\}", path)}
        for method, operation in path_item.items():
            if method not in {"get", "post"}:
                continue
            operation_count += 1
            operation_ids.append(operation.get("operationId"))
            actual = {item["name"] for item in operation.get("parameters", []) if item.get("in") == "path"}
            if actual != declared:
                errors.append(f"path parameters differ for {method} {path}")
    if len(operation_ids) != len(set(operation_ids)):
        errors.append("duplicate operationId")

    def walk_refs(value):
        if isinstance(value, dict):
            if "$ref" in value:
                try:
                    resolve_local_refs(value, spec)
                except (KeyError, TypeError):
                    errors.append(f"unresolved local reference: {value['$ref']}")
            for item in value.values():
                walk_refs(item)
        elif isinstance(value, list):
            for item in value:
                walk_refs(item)

    walk_refs(spec)
    bindings = {
        "NorthAmericaProgramsExample": "ProgramListResponse",
        "EuropeBudgetIntakeExample": "IntakeResponse",
        "AsiaRouteUnknownMatchExample": "MatchResponse",
        "LseSourceTraceExample": "SourceResponse",
    }
    for example_name, schema_name in bindings.items():
        try:
            example = spec["components"]["examples"][example_name]["value"]
            schema = resolve_local_refs(spec["components"]["schemas"][schema_name], spec)
            for error in Draft202012Validator(schema).iter_errors(example):
                errors.append(f"{example_name}: {error.message}")
        except KeyError as error:
            errors.append(f"missing example/schema binding: {example_name} {error}")

    schemas = spec["components"]["schemas"]
    for name, definition in [
        ("DegreeLevel", unified_schema["$defs"]["degreeLevel"]),
        ("CultivationPath", unified_schema["$defs"]["cultivationPath"]),
        ("ValueStatus", unified_schema["$defs"]["admissionRule"]["properties"]["valueStatus"]),
    ]:
        if schemas[name]["enum"] != definition["enum"]:
            errors.append(f"enum mismatch: {name}")

    examples = spec["components"]["examples"]
    programs = {item["id"]: item for item in dataset["programs"]}
    intakes = {item["id"]: item for item in dataset["intakes"]}
    routes = {item["id"]: item for item in dataset["admissionRoutes"]}
    sources = {item["id"]: item for item in dataset["sources"]}
    evidence = {item["id"]: item for item in dataset["evidence"]}
    for item in examples["NorthAmericaProgramsExample"]["value"]["data"]:
        if item["id"] not in programs or programs[item["id"]]["officialName"] != item["officialName"]:
            errors.append(f"North America example is not real data: {item['id']}")
    budget = examples["EuropeBudgetIntakeExample"]["value"]["data"]
    if budget["id"] not in intakes:
        errors.append("Europe budget intake is not real data")
    tuition = next(item for item in budget["costs"] if item["costType"] == "tuition")
    actual_tuition = next(
        item
        for item in dataset["costs"]
        if item["intakeId"] == budget["id"] and item["costType"] == "tuition"
    )
    if tuition["amountMin"] != actual_tuition["amountMin"] or tuition["currency"] != actual_tuition["currency"]:
        errors.append("Europe budget example differs from canonical cost")
    match = examples["AsiaRouteUnknownMatchExample"]["value"]["results"][0]
    if match["programId"] not in programs or match["intakeId"] not in intakes or match["routeId"] not in routes:
        errors.append("Asia match example contains unknown canonical IDs")
    elif routes[match["routeId"]]["intakeId"] != match["intakeId"] or intakes[match["intakeId"]]["programId"] != match["programId"]:
        errors.append("Asia match example crosses program/intake/route scopes")
    for result in match["ruleResults"]:
        for evidence_id in result["evidenceIds"]:
            if evidence_id not in evidence:
                errors.append(f"Asia match example has unknown evidence: {evidence_id}")
    if match["eligibility"] != "unknown" or not match["nextActions"]:
        errors.append("Asia match example must expose unknown eligibility and next actions")
    source = examples["LseSourceTraceExample"]["value"]["data"]
    if source["id"] not in sources or sources[source["id"]]["url"] != source["url"]:
        errors.append("LSE source example is not real data")
    for item in source["evidence"]:
        if item["id"] not in evidence:
            errors.append(f"LSE source example has unknown evidence: {item['id']}")
    if "admissionProbability" in json.dumps(spec):
        errors.append("admission probability is forbidden")
    return errors, {"operations": operation_count, "examples": len(bindings), "realDataExamples": 4}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--spec", type=Path, default=ROOT / "docs/api/unified-data-api.openapi.json")
    args = parser.parse_args()
    spec = json.loads(args.spec.read_text(encoding="utf-8"))
    unified_schema = json.loads((ROOT / "schemas/unified-data.schema.json").read_text(encoding="utf-8"))
    dataset = build_dataset(args.root)
    errors, checked = validate_contract(spec, unified_schema, dataset)
    report = {"ok": not errors, "errors": errors, "checked": checked}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
