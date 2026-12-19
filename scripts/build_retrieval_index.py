#!/usr/bin/env python3
"""从规范化北美数据构建只读检索分块（JSONL），供全文搜索或 RAG 使用。"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def section(title: str, labels_and_values: list[tuple[str, object]]) -> str:
    lines = [f"【{title}】"]
    for label, value in labels_and_values:
        if isinstance(value, list):
            value = "；".join(str(item) for item in value)
        lines.append(f"{label}：{value}")
    return "\n".join(lines)


def write_jsonl(path: Path, rows: list[dict]) -> dict:
    content = "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)
    raw = content.encode("utf-8")
    path.write_bytes(raw)
    return {"path": path.name, "chunks": len(rows), "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}


def build(data_dir: Path) -> dict:
    retrieval_dir = data_dir / "retrieval"
    retrieval_dir.mkdir(parents=True, exist_ok=True)
    schools = load(data_dir / "schools.json")
    programs = load(data_dir / "programs.json")
    doctorates = load(data_dir / "doctoral_programs.json")
    school_by_id = {school["id"]: school for school in schools}

    school_chunks = []
    for school in schools:
        rankings = []
        for key in ("qs2027World", "usNews2027National", "ft2026MiM", "ft2026MiFPreExperience"):
            item = school["rankings"][key]
            rankings.append(f"{item['list']}：{item['displayRank'] if item['listed'] else '未入榜/不适用'}（listed={str(item['listed']).lower()}）")
        text = section("院校资格与统计", [
            ("学校", school["name"]),
            ("国家", school["country"]),
            ("商学院或相关院系", school["businessSchoolOrDepartments"]),
            ("排名资格", "；".join(rankings)),
            ("入池依据", school["qualification"]["basis"]),
            ("资格状态", school["qualification"]["status"]),
            ("资格备注", school["qualification"]["notes"]),
        ])
        school_chunks.append({
            "chunkId": f"school.{school['id']}::eligibility",
            "documentId": f"school.{school['id']}",
            "entityType": "school",
            "entityId": school["id"],
            "section": "eligibility",
            "title": f"{school['name']}｜院校资格",
            "text": text,
            "metadata": {"schoolId": school["id"], "schoolName": school["name"], "country": school["country"], "isActive": True, "infoStatus": school["qualification"]["status"]},
        })

    master_chunks = []
    for program in programs:
        school = school_by_id[program["schoolId"]]
        base_meta = {
            "entityType": "master",
            "entityId": program["id"],
            "schoolId": program["schoolId"],
            "schoolName": school["name"],
            "country": school["country"],
            "programName": program["name"],
            "degreeLevel": program["identity"]["degreeLevel"],
            "degreeType": program["identity"]["degreeType"],
            "cultivationType": program["identity"]["cultivationType"],
            "discipline": program["identity"]["discipline"],
            "careerTracks": program["identity"]["careerTracks"],
            "infoStatus": program["recommendation"]["infoStatus"],
            "recommendationLevel": program["recommendation"]["level"],
            "employmentEvidenceType": program["outcomes"]["evidenceType"],
            "isActive": True,
        }
        sections = [
            ("profile", "项目定位、课程与交付", section("项目定位、课程与交付", [
                ("项目名称", program["name"]),
                ("学校", school["name"]),
                ("学院", program["identity"]["college"]),
                ("学位层次", program["identity"]["degreeType"]),
                ("培养类型", program["identity"]["cultivationType"]),
                ("专业领域", program["identity"]["discipline"]),
                ("职业方向", program["identity"]["careerTracks"]),
                ("校区", program["delivery"]["campus"]),
                ("授课形式", program["delivery"]["format"]),
                ("项目时长", program["delivery"]["duration"]),
                ("开学季", program["delivery"]["intake"]),
                ("STEM", program["delivery"]["stem"]),
                ("2027学费与费用", program["delivery"]["tuitionAndCosts2027"]),
                ("课程与量化强度", program["curriculum"]["courseworkAndQuantIntensity"]),
                ("实践与Capstone", program["curriculum"]["practicumAndCapstone"]),
                ("班级画像", program["curriculum"]["classProfile"]),
            ]), []),
            ("admissions", "录取要求与岭南适配", section("录取要求与岭南适配", [
                ("GPA硬性要求", program["admissions"]["gpa"]["hardRequirement"]),
                ("GPA竞争参考", program["admissions"]["gpa"]["competitiveReference"]),
                ("先修课", program["admissions"]["prerequisites"]),
                ("本科专业限制", program["admissions"]["undergraduateMajorRestriction"]),
                ("实习与工作经验", program["admissions"]["internshipAndWorkExperience"]),
                ("论文与科研", program["admissions"]["researchAndThesis"]),
                ("推荐信", program["admissions"]["recommendations"]),
                ("GRE或GMAT", program["admissions"]["standardizedTests"]),
                ("英语要求与豁免", program["admissions"]["englishProficiency"]),
                ("国际生资格", program["admissions"]["internationalStudentEligibility"]),
                ("2027申请轮次与截止", program["admissions"]["applicationRoundsAndDeadlines2027"]),
                ("其他申请材料", program["admissions"]["otherMaterials"]),
                ("岭南适配与补课", program["admissions"]["lingnanFitAndPreparation"]),
                ("官方规则摘录", program["admissions"]["evidenceExcerpt"]),
            ]), program["admissions"]["sourceIds"]),
            ("outcomes", "就业结果与证据口径", section("就业结果与证据口径", [
                ("就业证据类型", program["outcomes"]["evidenceType"]),
                ("报告届别", program["outcomes"]["reportCohort"]),
                ("重点就业去向", program["outcomes"]["summary"]),
                ("重点行业", program["outcomes"]["industries"]),
                ("典型岗位", program["outcomes"]["roles"]),
                ("代表性雇主", program["outcomes"]["employers"]),
                ("主要就业地区", program["outcomes"]["regions"]),
                ("就业结果与口径", program["outcomes"]["employmentResults"]),
                ("薪资与口径", program["outcomes"]["salaryAndBasis"]),
                ("国际生就业证据", program["outcomes"]["internationalStudentEvidence"]),
                ("风险与注意事项", program["recommendation"]["riskNotes"]),
            ]), program["outcomes"]["sourceIds"]),
        ]
        for suffix, title, text, source_ids in sections:
            master_chunks.append({
                "chunkId": f"{program['id']}::{suffix}",
                "documentId": program["id"],
                "entityType": "master",
                "entityId": program["id"],
                "section": suffix,
                "title": f"{program['name']}｜{title}",
                "text": text,
                "sourceIds": source_ids,
                "metadata": base_meta,
            })

    doctoral_chunks = []
    for program in doctorates:
        school = school_by_id[program["schoolId"]]
        base_meta = {
            "entityType": "doctoral",
            "entityId": program["id"],
            "schoolId": program["schoolId"],
            "schoolName": school["name"],
            "country": school["country"],
            "programName": program["name"],
            "cultivationType": program["cultivationType"],
            "discipline": program["discipline"],
            "infoStatus": program["provenance"]["infoStatus"],
            "isActive": True,
        }
        parts = [
            ("admissions", "本科直博申请与培养", section("本科直博申请与培养", [
                ("项目名称", program["name"]),
                ("学校", school["name"]),
                ("学院", program["college"]),
                ("专业领域", program["discipline"]),
                ("研究方向", program["researchAreas"]),
                ("本科直博资格", program["admission"]["directBachelorEligibility"]),
                ("GPA要求", program["admission"]["gpaRequirement"]),
                ("科研与论文要求", program["admission"]["researchAndWriting"]),
                ("先修课", program["admission"]["prerequisites"]),
                ("学术推荐信", program["admission"]["academicRecommendations"]),
                ("GRE或GMAT", program["admission"]["standardizedTests"]),
                ("英语要求与豁免", program["admission"]["englishProficiency"]),
                ("导师与套磁规则", program["admission"]["supervisorContactPolicy"]),
                ("2027申请截止", program["admission"]["deadline2027"]),
                ("岭南科研适配", program["admission"]["lingnanResearchFit"]),
            ])),
            ("funding_outcomes", "资助、学术去向与风险", section("资助、学术去向与风险", [
                ("funding保证与年限", program["funding"]["guaranteeAndDuration"]),
                ("学费减免与stipend", program["funding"]["tuitionWaiverAndStipend"]),
                ("学术placement与去向", program["outcomes"]["academicPlacement"]),
                ("官方规则摘录", program["provenance"]["evidenceExcerpt"]),
                ("风险与注意事项", program["provenance"]["riskNotes"]),
            ])),
        ]
        for suffix, title, text in parts:
            doctoral_chunks.append({
                "chunkId": f"{program['id']}::{suffix}",
                "documentId": program["id"],
                "entityType": "doctoral",
                "entityId": program["id"],
                "section": suffix,
                "title": f"{program['name']}｜{title}",
                "text": text,
                "sourceIds": program["provenance"]["sourceIds"],
                "metadata": base_meta,
            })

    files = [
        write_jsonl(retrieval_dir / "school_chunks.jsonl", school_chunks),
        write_jsonl(retrieval_dir / "master_chunks.jsonl", master_chunks),
        write_jsonl(retrieval_dir / "doctoral_chunks.jsonl", doctoral_chunks),
    ]
    manifest = {
        "format": "jsonl",
        "description": "从规范化 JSON 派生的只读检索分块；归档项目不进入索引。",
        "files": files,
        "totalChunks": sum(f["chunks"] for f in files),
        "usage": {
            "keywordSearch": "对 title/text 建全文索引或按 schoolId、recommendationLevel、infoStatus 过滤",
            "vectorSearch": "对 text 做 embedding，metadata 一并入库，过滤 isActive=true",
        },
    }
    (retrieval_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "north-america")
    args = parser.parse_args()
    manifest = build(args.data_dir.resolve())
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
