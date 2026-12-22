#!/usr/bin/env python3

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from jsonschema import Draft202012Validator


ROOT = Path(__file__).resolve().parents[1]
DATA_FILES = {
    "north_america_benchmark_alignment.json": "usBenchmarkFile",
    "north_america_application_rules.json": "applicationRuleFile",
}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def validate_north_america_benchmark(data_dir: Path):
    data_dir = Path(data_dir).resolve()
    errors = []
    for filename in [*DATA_FILES, "north_america_benchmark_summary.json", "us_benchmark_schema.json"]:
        if not (data_dir / filename).exists():
            errors.append(f"缺少全北美基准对齐文件：{filename}")
    if errors:
        return {"errors": errors, "summary": {"alignedPrograms": 0, "applicationRules": 0}}

    schema = load(data_dir / "us_benchmark_schema.json")
    validator = Draft202012Validator(schema)
    values = {}
    for filename, definition in DATA_FILES.items():
        value = load(data_dir / filename)
        values[filename] = value
        for error in validator.evolve(schema={"$ref": f"#/$defs/{definition}"}).iter_errors(value):
            errors.append(f"全北美基准 Schema 失败 {filename}: {error.message}")
            if len(errors) >= 50:
                break
    aligned = values["north_america_benchmark_alignment.json"]
    rules = values["north_america_application_rules.json"]
    summary = load(data_dir / "north_america_benchmark_summary.json")
    manifest = load(data_dir / "manifest.json")
    raw_masters = load(data_dir / "programs.json")
    doctoral = load(data_dir / "doctoral_programs.json")
    source_ids = {item["id"] for item in load(data_dir / "sources.json")}
    expected = {item["id"] for item in raw_masters + doctoral}
    aligned_ids = [item["programId"] for item in aligned]
    rule_ids = [item["id"] for item in rules]
    if len(aligned_ids) != len(set(aligned_ids)):
        errors.append("全北美 programId 重复")
    if len(rule_ids) != len(set(rule_ids)):
        errors.append("全北美 rule id 重复")
    if set(aligned_ids) != expected:
        errors.append("全北美对齐项目集合不完整")
    if len(aligned) != 438:
        errors.append(f"全北美项目数应为 438：{len(aligned)}")
    if {item["programId"] for item in rules} != expected:
        errors.append("全北美规则项目覆盖不完整")
    raw_by_id = {item["id"]: item for item in raw_masters + doctoral}
    for item in aligned:
        if set(item["values"]) != set(item["fieldStatus"]):
            errors.append(f"全北美字段值与状态键不一致：{item['programId']}")
        expected_missing = sorted(field for field, value in item["values"].items() if value is None)
        if item["missingFields"] != expected_missing:
            errors.append(f"全北美缺失字段列表不一致：{item['programId']}")
    for rule in rules:
        if not rule["sourceIds"] or not set(rule["sourceIds"]) <= source_ids:
            errors.append(f"全北美规则来源无效：{rule['id']}")
        if not rule["reconciliation"]["provisional"] or rule["reconciliation"]["isAdmissionGate"]:
            errors.append(f"全北美规则执行状态错误：{rule['id']}")
        if rule["legacyFields"]["sourceRecordId"] != raw_by_id[rule["programId"]]["provenance"]["sourceRecordId"]:
            errors.append(f"全北美原记录谱系不一致：{rule['id']}")
        if rule["eventDatetime"] and ("23:59" in rule["eventDatetime"] or "T00:00" in rule["eventDatetime"]):
            errors.append(f"全北美日期被擅自补时刻：{rule['id']}")
    if summary.get("alignedPrograms") != len(aligned) or summary.get("applicationRules") != len(rules):
        errors.append("全北美 summary 计数不一致")
    if summary.get("usPrograms") != 289 or summary.get("canadaPrograms") != 17 or summary.get("doctoralPrograms") != 132:
        errors.append("全北美 summary 分区计数不一致")
    if manifest["counts"].get("northAmericaBenchmarkPrograms") != len(aligned):
        errors.append("manifest 全北美项目计数不一致")
    if manifest["counts"].get("northAmericaBenchmarkRules") != len(rules):
        errors.append("manifest 全北美规则计数不一致")
    for filename, records in [
        ("north_america_benchmark_alignment.json", len(aligned)),
        ("north_america_application_rules.json", len(rules)),
        ("north_america_benchmark_summary.json", None),
    ]:
        path = data_dir / filename
        entry = next((item for item in manifest["files"] if item["path"] == filename), None)
        if not entry:
            errors.append(f"manifest 未登记 {filename}")
            continue
        raw = path.read_bytes()
        if entry["bytes"] != len(raw) or entry["sha256"] != hashlib.sha256(raw).hexdigest():
            errors.append(f"manifest 全北美文件哈希/字节数不一致：{filename}")
        if records is not None and entry["records"] != records:
            errors.append(f"manifest 全北美文件记录数不一致：{filename}")
    quality = load(data_dir / "data_quality.json")
    if quality.get("northAmericaBenchmarkAlignment") != summary:
        errors.append("data_quality 全北美摘要不一致")
    return {
        "errors": sorted(set(errors)),
        "summary": {
            "alignedPrograms": len(aligned),
            "applicationRules": len(rules),
            "usPrograms": summary.get("usPrograms"),
            "canadaPrograms": summary.get("canadaPrograms"),
            "doctoralPrograms": summary.get("doctoralPrograms"),
            "ruleCategories": summary.get("ruleCategories", {}),
            "missingFieldCounts": summary.get("missingFieldCounts", {}),
        },
    }


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data/north-america")
    args = parser.parse_args()
    report = validate_north_america_benchmark(args.data_dir)
    report["ok"] = not report["errors"]
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
