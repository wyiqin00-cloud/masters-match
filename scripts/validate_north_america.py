#!/usr/bin/env python3
"""校验北美 JSON 数据集、美国硕士基准对齐、来源引用和可解释规则约束。"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from jsonschema import Draft202012Validator
from scripts.validate_us_benchmark import validate_us_benchmark
from scripts.validate_north_america_benchmark import validate_north_america_benchmark

FILE_SCHEMAS = {
    "schools.json": "schoolsFile",
    "programs.json": "masterFile",
    "doctoral_programs.json": "doctoralFile",
    "archived_programs.json": "archiveFile",
    "sources.json": "sourcesFile",
    "scope_and_sources.json": "scopeFile",
    "base_summary.json": "summaryFile",
    "taxonomies.json": "objectFile",
    "data_quality.json": "objectFile",
    "field_mapping.json": "objectFile",
}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def validate(data_dir: Path) -> dict:
    manifest = load(data_dir / "manifest.json")
    schema = load(data_dir / "schema.json")
    errors: list[str] = []
    schema_validator = Draft202012Validator(schema)

    arrays = {}
    for filename, key in FILE_SCHEMAS.items():
        path = data_dir / filename
        if not path.exists():
            errors.append(f"缺少文件：{filename}")
            continue
        value = load(path)
        try:
            schema_validator.evolve(schema={"$ref": f"#/$defs/{key}"}).validate(value)
        except Exception as exc:
            errors.append(f"Schema 校验失败：{filename}: {exc}")
        arrays[filename] = value
        if filename.endswith(".json"):
            manifest_file = next((x for x in manifest["files"] if x["path"] == filename), None)
            if not manifest_file:
                errors.append(f"manifest 未登记 {filename}")
            else:
                raw = path.read_bytes()
                if manifest_file["bytes"] != len(raw):
                    errors.append(f"字节数不符：{filename}")
                if manifest_file["sha256"] != hashlib.sha256(raw).hexdigest():
                    errors.append(f"SHA-256 不符：{filename}")
                if isinstance(value, list) and manifest_file["records"] != len(value):
                    errors.append(f"记录数不符：{filename}")

    schools = arrays.get("schools.json", [])
    programs = arrays.get("programs.json", [])
    doctorates = arrays.get("doctoral_programs.json", [])
    archives = arrays.get("archived_programs.json", [])
    sources = arrays.get("sources.json", [])
    manifest_counts = manifest["counts"]
    actual_counts = {
        "schools": len(schools),
        "masters": len(programs),
        "doctoralPrograms": len(doctorates),
        "archivedPrograms": len(archives),
        "sources": len(sources),
    }
    for key, count in actual_counts.items():
        if manifest_counts.get(key) != count:
            errors.append(f"manifest 计数不符：{key}: {manifest_counts.get(key)} != {count}")

    school_ids = [x["id"] for x in schools]
    program_ids = [x["id"] for x in programs]
    doctoral_ids = [x["id"] for x in doctorates]
    archive_ids = [x["id"] for x in archives]
    for name, ids in (("schools", school_ids), ("programs", program_ids), ("doctoral", doctoral_ids), ("archive", archive_ids)):
        if len(ids) != len(set(ids)):
            errors.append(f"实体 ID 重复：{name}")

    school_set = set(school_ids)
    allowed_archive_categories = {"MBA／EMBA／Executive", "工作经验硬门槛", "非本科直博", "纯线上／在职", "身份或本校生限制", "院校排名不符合", "项目停招／不存在", "重复合并", "培养定位不适配", "学科范围外", "非北美路径", "其他"}
    for school in schools:
        if school["id"] not in school_set:
            errors.append("schoolId 无效")
        if not any(school["rankings"][key]["listed"] for key in ("qs2027World", "usNews2027National", "ft2026MiM", "ft2026MiFPreExperience")):
            errors.append(f"合格院校无入池排名：{school['id']}")
        school_counts = {
            "programsTotal": sum(1 for p in programs if p["schoolId"] == school["id"]) + sum(1 for p in doctorates if p["schoolId"] == school["id"]),
            "masterTaughtIncludingOptionalResearch": sum(1 for p in programs if p["schoolId"] == school["id"] and p["identity"]["degreeType"] != "研究型硕士"),
            "masterResearch": sum(1 for p in programs if p["schoolId"] == school["id"] and p["identity"]["degreeType"] == "研究型硕士"),
            "directPhD": sum(1 for p in doctorates if p["schoolId"] == school["id"]),
        }
        if school["counts"] != school_counts:
            errors.append(f"院校统计不符：{school['id']}")

    source_ids = {x["id"]: x for x in sources}
    for source in sources:
        if not source["references"]:
            errors.append(f"来源无引用：{source['id']}")
        if " ".join(reference["entityId"] for reference in source["references"]) == "":
            errors.append(f"来源引用为空：{source['id']}")

    for program in programs:
        if program["schoolId"] not in school_set:
            errors.append(f"项目未关联院校：{program['id']}")
        if program["identity"]["degreeLevel"] != "master":
            errors.append(f"硕士表混入非硕士：{program['id']}")
        for source_id in program["admissions"]["sourceIds"] + program["outcomes"]["sourceIds"]:
            if source_id not in source_ids:
                errors.append(f"项目引用未知来源：{program['id']} -> {source_id}")
        status = program["recommendation"]["infoStatus"]
        level = program["recommendation"]["level"]
        if status == "待核验" and level == "重点关注":
            errors.append(f"待核验项目不得为重点关注：{program['id']}")
        if status == "已核验" and level == "待核验":
            errors.append(f"已核验项目推荐级别仍为待核验：{program['id']}")
        if any(word in program["name"] for word in ("PhD", "Doctor of Philosophy")) and program["identity"]["degreeLevel"] == "master":
            errors.append(f"硕士表可能混入博士：{program['id']}")

    for program in doctorates:
        if program["schoolId"] not in school_set:
            errors.append(f"直博未关联院校：{program['id']}")
        if program["cultivationType"] != "本科直博（PhD）":
            errors.append(f"直博培养类型错误：{program['id']}")
        for source_id in program["provenance"]["sourceIds"]:
            if source_id not in source_ids:
                errors.append(f"直博引用未知来源：{program['id']} -> {source_id}")

    for item in archives:
        if item["schoolId"] is not None and item["schoolId"] not in school_set:
            errors.append(f"归档院校关联无效：{item['id']}")
        if item["category"] not in allowed_archive_categories:
            errors.append(f"归档类别不在枚举中：{item['id']}")

    original_masters = [p["provenance"]["lineageId"] for p in programs if not p["provenance"]["lineageId"].startswith("new:")]
    original_doctorates = [p["provenance"]["lineageId"] for p in doctorates]
    original_archives = [p["originalRecordId"] for p in archives]
    all_original = original_masters + original_doctorates + original_archives
    if len(all_original) != manifest["scope"]["originalBaselineRecords"]:
        errors.append(f"原始记录对账数量错误：{len(all_original)} != {manifest['scope']['originalBaselineRecords']}")
    if len(set(all_original)) != len(all_original):
        errors.append("原始记录对账存在重复 record_id")

    quality = arrays.get("data_quality.json", {})
    status_counts = dict(sorted(Counter(p["recommendation"]["infoStatus"] for p in programs).items()))
    level_counts = dict(sorted(Counter(p["recommendation"]["level"] for p in programs).items()))
    if quality.get("programCounts", {}).get("byInfoStatus") != status_counts:
        errors.append("data_quality 信息状态统计不符")
    if quality.get("programCounts", {}).get("byRecommendationLevel") != level_counts:
        errors.append("data_quality 推荐等级统计不符")

    if len(doctorates) != 132:
        errors.append(f"直博记录数应为 132：{len(doctorates)}")
    if any(p["cultivationType"] != "本科直博（PhD）" for p in doctorates):
        errors.append("直博培养类型存在异常")

    retrieval_manifest_path = data_dir / "retrieval" / "manifest.json"
    retrieval_summary = {"present": retrieval_manifest_path.exists(), "chunks": 0, "files": 0}
    if retrieval_manifest_path.exists():
        retrieval_manifest = load(retrieval_manifest_path)
        retrieval_summary["chunks"] = retrieval_manifest.get("totalChunks", 0)
        retrieval_summary["files"] = len(retrieval_manifest.get("files", []))
        seen_chunk_ids: set[str] = set()
        counted_chunks = 0
        for item in retrieval_manifest.get("files", []):
            path = data_dir / "retrieval" / item["path"]
            if not path.exists():
                errors.append(f"缺少检索文件：{item['path']}")
                continue
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != item["sha256"] or len(raw) != item["bytes"]:
                errors.append(f"检索文件哈希或字节数不符：{item['path']}")
            lines = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
            if len(lines) != item["chunks"]:
                errors.append(f"检索分块数不符：{item['path']}")
            for chunk in lines:
                counted_chunks += 1
                if chunk["chunkId"] in seen_chunk_ids:
                    errors.append(f"chunkId 重复：{chunk['chunkId']}")
                seen_chunk_ids.add(chunk["chunkId"])
                if chunk["metadata"].get("isActive") is not True:
                    errors.append(f"检索块未标记 isActive：{chunk['chunkId']}")
                if not chunk.get("text", "").strip():
                    errors.append(f"检索块正文为空：{chunk['chunkId']}")
        if counted_chunks != retrieval_manifest.get("totalChunks"):
            errors.append(f"检索总块数不符：{counted_chunks} != {retrieval_manifest.get('totalChunks')}")

    us_benchmark = validate_us_benchmark(data_dir)
    errors.extend(us_benchmark["errors"])
    north_america_benchmark = validate_north_america_benchmark(data_dir)
    errors.extend(north_america_benchmark["errors"])

    return {
        "ok": not errors,
        "errors": errors,
        "counts": actual_counts,
        "programStatus": status_counts,
        "programRecommendationLevels": level_counts,
        "originalRecordsReconciled": len(all_original),
        "originalRecordsUnique": len(set(all_original)),
        "sourcesWithoutReference": sum(1 for x in sources if not x["references"]),
        "retrievalIndex": retrieval_summary,
        "usBenchmark": us_benchmark["summary"],
        "northAmericaBenchmark": north_america_benchmark["summary"],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "north-america")
    args = parser.parse_args()
    report = validate(args.data_dir.resolve())
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(0 if report["ok"] else 1)


if __name__ == "__main__":
    main()
