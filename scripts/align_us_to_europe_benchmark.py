#!/usr/bin/env python3

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.unified.costs import parse_cost_text
from scripts.unified.common import extract_urls, value_status


BENCHMARK_VERSION = "europe-legacy-26-v1"
ENGLISH_RE = re.compile(
    r"(?<![A-Za-z])(TOEFL(?:\s+iBT)?|IELTS(?:\s+Academic)?|Duolingo|PTE(?:\s+Academic)?|CET-?6)\b"
    r"[^\d\n/／,，、;；|]{0,20}(\d+(?:\.\d+)?)",
    re.IGNORECASE,
)
ENGLISH_SCORE_MAX = {"TOEFL": 120, "IELTS": 9, "DUOLINGO": 160, "PTE": 90, "CET": 710}
DATE_RE = re.compile(r"20\d{2}-\d{2}-\d{2}")
DATE_FIELD_MARKERS = [
    ("application_open_date", ("开放", "开始申请", "申请开始", "opens")),
    ("decision_date", ("放榜", "决定", "结果", "通知", "decision", "notification", "release")),
    ("intake_start_date", ("开学", "入学", "开课", "报到", "term start", "classes begin")),
    ("application_deadline", ("截止", "关闭", "deadline", "closes")),
]
DATE_FIELD_TITLES = {
    "application_open_date": "申请开放日期",
    "application_deadline": "申请截止日期",
    "decision_date": "放榜/决定日期",
    "intake_start_date": "入学/开学日期",
}


def date_context(text: str, match: re.Match):
    return f"{text[max(0, match.start() - 35):match.start()]}<DATE>{text[match.end():match.end() + 20]}"


def application_date_field(context: str):
    token = re.search(r"<DATE>", context) or DATE_RE.search(context)
    token_start, token_end = (token.span() if token else (len(context) // 2, len(context) // 2))
    lower = context.lower()
    best = None
    for field, markers in DATE_FIELD_MARKERS:
        for marker in markers:
            position = lower.find(marker.lower())
            while position >= 0:
                if position + len(marker) <= token_start:
                    gap = token_start - (position + len(marker))
                elif position >= token_end:
                    gap = position - token_end
                else:
                    gap = 0
                candidate = (gap, position, field)
                if best is None or candidate < best:
                    best = candidate
                position = lower.find(marker.lower(), position + 1)
    return best[2] if best else "application_event_date"
BENCHMARK_FIELDS = [
    "program_id", "program_code", "institution", "country", "campus", "intake_year",
    "program_name_zh", "program_name_en", "department", "teaching_language",
    "duration_months", "checked_on", "admissions_status_at_check", "application_open_month",
    "admissions_deadline_type", "admissions_deadline_date", "autumn_term_start_date",
    "tuition_total_original", "currency", "monthly_living_original_estimate",
    "application_fee_original", "total_budget_cny_estimate", "budget_assumptions",
    "curriculum_summary", "program_source_url", "degree", "attendance", "application_route",
    "english_requirement_summary", "english_requirement_source_url", "curriculum_overview",
    "activities_overview", "application_profile_focus", "application_profile_basis",
]


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def rule_id(program_id: str, field: str, index: int, suffix: str = ""):
    digest = hashlib.sha1(f"{program_id}:{field}:{index}:{suffix}".encode("utf-8")).hexdigest()[:12]
    return f"rule.us-{digest}"


def source_id(url: str):
    return "src." + hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]


def known_source_ids():
    path = ROOT / "data/north-america/sources.json"
    if not path.exists():
        return set()
    return {item["id"] for item in load(path)}


def duration_months(text: str):
    matches = re.findall(r"(\d+(?:\.\d+)?)\s*(?:个月|months?)\b", text, re.IGNORECASE)
    return float(matches[0]) if len(matches) == 1 else None


def derived_status(value, pending=False):
    if value is not None:
        return "pending_verification" if pending else "published"
    return "pending_verification" if pending else "missing"


def make_rule(program, field, index, category, title, detail, **overrides):
    admissions = program["admissions"]
    verified = program["recommendation"]["infoStatus"] == "已核验"
    numeric = overrides.get("thresholdNumber") is not None
    reconciliation_status = "snapshot_review" if not verified else ("consistent" if numeric else "retained")
    rule = {
        "id": rule_id(program["id"], field, index, overrides.get("alternativeOption") or overrides.get("eventDatetime") or str(overrides.get("thresholdNumber"))),
        "kind": "applicationRule",
        "programId": program["id"],
        "relatedProgramId": None,
        "legacyRuleId": f"US-{program['provenance']['sourceRecordId']}-{field}-{index}",
        "legacyProgramId": program["id"],
        "intakeYear": "2027 Fall",
        "category": category,
        "requirementLevel": "待核实",
        "evidenceClass": "待核验",
        "stage": "申请",
        "systemAction": "人工核实",
        "applicability": "按原始项目、申请人群与豁免条件适用",
        "applicabilityKey": "source_scope_review",
        "alternativeGroup": None,
        "alternativeOption": None,
        "title": title,
        "detail": detail,
        "studentField": field,
        "comparison": "TEXT_RULE",
        "thresholdNumber": None,
        "thresholdUnit": None,
        "thresholdText": None,
        "eventDatetime": None,
        "sourceTitle": program["name"],
        "sourceSection": field,
        "sources": admissions["sources"],
        "sourceIds": admissions["sourceIds"],
        "checkedOn": program["provenance"]["fieldsVerifiedAt"] or program["provenance"]["pageVerifiedAt"],
        "reconciliation": {
            "status": reconciliation_status,
            "note": detail,
            "evaluationStatus": "保留适用规则" if verified else "待人工核验",
            "isAdmissionGate": False,
            "provisional": True,
        },
        "legacyFields": {
            "sourceRecordId": program["provenance"]["sourceRecordId"],
            "sourceField": field,
            "rawText": detail,
        },
    }
    rule.update(overrides)
    return rule


def build_rules(program):
    admissions = program["admissions"]
    rules = []
    gpa_text = admissions["gpa"]["hardRequirement"]
    if any(marker in gpa_text for marker in ("无官方最低", "无最低", "不设最低")):
        rules.append(
            make_rule(
                program, "gpa_minimum", 0, "学历", "无官方最低 GPA", gpa_text,
                requirementLevel="必需", evidenceClass="官方硬性要求", systemAction="提示",
                comparison="NONE_REQUIRED", applicability="全部该项目申请者", applicabilityKey="always",
            )
        )
    else:
        gpa_match = re.search(r"(?:最低|至少|minimum|at least)[^\d]{0,20}(\d\.\d+)", gpa_text, re.IGNORECASE)
        rules.append(
            make_rule(
                program, "gpa_minimum", 0, "学历", "GPA 原始要求", gpa_text,
                requirementLevel="必需" if gpa_match else "待核实",
                evidenceClass="官方硬性要求" if gpa_match else "待核验",
                systemAction="适用时检查" if gpa_match else "人工核实",
                comparison=">=" if gpa_match else "TEXT_RULE",
                thresholdNumber=float(gpa_match.group(1)) if gpa_match else None,
                thresholdUnit="GPA" if gpa_match else None,
            )
        )

    english_text = admissions["englishProficiency"]
    english_matches = list(ENGLISH_RE.finditer(english_text))
    english_group = f"english-{program['provenance']['sourceRecordId']}" if len(english_matches) > 1 else None
    field_names = {
        "TOEFL": "toefl_ibt_total", "IELTS": "ielts_total", "DUOLINGO": "duolingo_total",
        "PTE": "pte_total", "CET": "cet6_total",
    }
    for index, match in enumerate(english_matches):
        test = match.group(1)
        prefix = next((key for key in field_names if test.upper().startswith(key)), "ENGLISH")
        score = float(match.group(2))
        context_start = max(
            (english_text.rfind(separator, 0, match.start()) for separator in "；;。\n"),
            default=-1,
        ) + 1
        context_end = min(
            (
                position
                for separator in "；;。\n"
                if (position := english_text.find(separator, match.end())) >= 0
            ),
            default=len(english_text),
        )
        context = english_text[
            max(context_start, match.start() - 28):min(context_end, match.end() + 36)
        ].lower()
        match_context = english_text[
            max(context_start, match.start() - 8):min(context_end, match.end() + 28)
        ].lower()
        max_score = ENGLISH_SCORE_MAX.get(prefix)
        invalid = bool(
            (max_score is not None and not 0 < score <= max_score)
            or 2000 <= score <= 2099
            or re.search(r"送分|代码|\bcode\b|\bETS\b", match_context, re.IGNORECASE)
            or re.search(r"新制|旧制|revised", match_context, re.IGNORECASE)
        )
        competitive = bool(
            re.search(r"平均|均值|中位|往届|录取画像|class profile|average|median|competitive", context, re.IGNORECASE)
        )
        recommended = bool(
            re.search(r"建议|推荐|recommended|suggested|preferred", context, re.IGNORECASE)
        )
        overrides = {}
        if invalid or competitive:
            overrides = {
                "requirementLevel": "待核实",
                "evidenceClass": "待核验",
                "systemAction": "人工核实",
                "comparison": "TEXT_RULE",
                "thresholdNumber": None,
                "thresholdUnit": None,
            }
            title = f"{test} 成绩待核"
        elif recommended:
            overrides = {
                "requirementLevel": "建议",
                "evidenceClass": "官方建议",
                "systemAction": "提示",
            }
            title = f"{test} 建议成绩"
        else:
            title = f"{test} 成绩要求"
        rules.append(
            make_rule(
                program, field_names.get(prefix, "english_score"), index, "语言",
                title, english_text,
                requirementLevel=overrides.pop("requirementLevel", "必需"),
                evidenceClass=overrides.pop("evidenceClass", "官方硬性要求"),
                systemAction=overrides.pop("systemAction", "适用时检查"),
                applicability="需要英语证明且未获豁免的申请者", applicabilityKey="english_proof_required",
                alternativeGroup=english_group, alternativeOption=test,
                comparison=overrides.pop("comparison", ">="),
                thresholdNumber=overrides.pop("thresholdNumber", score),
                thresholdUnit=overrides.pop("thresholdUnit", "score"),
                sourceSection="English proficiency",
                **overrides,
            )
        )
    rules.append(
        make_rule(
            program, "english_waiver_raw", 0, "语言", "英语豁免与原始口径", english_text,
            sourceSection="English proficiency and waivers",
        )
    )

    for field, category, title in [
        ("prerequisites", "先修", "先修课"),
        ("undergraduateMajorRestriction", "学历", "本科专业限制"),
        ("researchAndThesis", "背景", "科研与论文"),
        ("internshipAndWorkExperience", "背景", "实习与工作经验"),
        ("recommendations", "材料", "推荐信原始要求"),
        ("standardizedTests", "标化", "GRE/GMAT 原始要求"),
        ("internationalStudentEligibility", "学历", "国际生资格"),
        ("applicationRoundsAndDeadlines2027", "时间", "申请轮次原始口径"),
        ("otherMaterials", "材料", "其他申请材料"),
    ]:
        text = admissions.get(field, "")
        if text:
            rules.append(make_rule(program, field, 0, category, title, text, sourceSection=field))

    recommendation_text = admissions.get("recommendations", "")
    recommender_count = re.search(r"(\d+)\s*位\s*推荐人", recommendation_text)
    if recommender_count:
        context_start = max(
            (recommendation_text.rfind(separator, 0, recommender_count.start()) for separator in "；;。\n"),
            default=-1,
        ) + 1
        context_end = min(
            (
                position
                for separator in "；;。\n"
                if (position := recommendation_text.find(separator, recommender_count.end())) >= 0
            ),
            default=len(recommendation_text),
        )
        context = recommendation_text[context_start:context_end]
        optional = bool(re.search(r"可选|非必需|不必|不强制|建议", context))
        rules.append(
            make_rule(
                program, "recommender_count", 0, "材料", "推荐人数", recommendation_text,
                requirementLevel="建议" if optional else "必需",
                evidenceClass="官方建议" if optional else "官方硬性要求",
                systemAction="提示" if optional else "适用时检查",
                comparison="EQ", thresholdNumber=int(recommender_count.group(1)), thresholdUnit="people",
            )
        )
    count = re.search(r"(\d+)\s*封", recommendation_text)
    if count:
        context_start = max(
            (recommendation_text.rfind(separator, 0, count.start()) for separator in "；;。\n"),
            default=-1,
        ) + 1
        context_end = min(
            (
                position
                for separator in "；;。\n"
                if (position := recommendation_text.find(separator, count.end())) >= 0
            ),
            default=len(recommendation_text),
        )
        context = recommendation_text[context_start:context_end]
        optional = bool(re.search(r"可选|非必需|不必|不强制|建议", context))
        rules.append(
            make_rule(
                program, "recommendation_letters", 0, "材料",
                "可选推荐信数量" if optional else "推荐信数量",
                recommendation_text,
                requirementLevel="建议" if optional else "必需",
                evidenceClass="官方建议" if optional else "官方硬性要求",
                systemAction="提示" if optional else "适用时检查",
                comparison="EQ", thresholdNumber=int(count.group(1)), thresholdUnit="letters",
            )
        )

    deadline_text = admissions.get("applicationRoundsAndDeadlines2027", "")
    for index, match in enumerate(DATE_RE.finditer(deadline_text)):
        context = date_context(deadline_text, match)
        field = application_date_field(context)
        rules.append(
            make_rule(
                program, field, index, "时间", DATE_FIELD_TITLES.get(field, "申请相关日期"), context,
                requirementLevel="必需" if field == "application_deadline" else "建议",
                evidenceClass="官方硬性要求" if field == "application_deadline" else "官方建议",
                systemAction="提示",
                comparison="DATE_EVIDENCE", eventDatetime=match.group(),
                sourceSection="Application rounds and deadlines",
            )
        )

    cost_text = program["delivery"]["tuitionAndCosts2027"]
    cost_rows = parse_cost_text(
        cost_text,
        source_record_id=program["provenance"]["sourceRecordId"],
        intake_id=program["id"],
        default_currency="USD",
        academic_year="2027 Fall",
        id_prefix=f"benchmark:{program['id']}",
    )
    existing_source_ids = known_source_ids()
    cost_urls = [
        url
        for url in dict.fromkeys(extract_urls(cost_text))
        if source_id(url) in existing_source_ids
    ]
    cost_sources = cost_urls or admissions["sources"]
    cost_source_ids = [source_id(url) for url in cost_urls] if cost_urls else admissions["sourceIds"]
    for index, cost in enumerate(cost_rows):
        if cost["amountMin"] is None:
            continue
        field = "application_fee_original" if cost["costType"] == "application_fee" else f"{cost['costType']}_original"
        category = "住宿" if cost["costType"] in {"living", "housing"} else "费用"
        rules.append(
            make_rule(
                program, field, index, category, cost["label"], cost["originalText"],
                requirementLevel="必需" if cost["costType"] == "application_fee" else "建议",
                evidenceClass="官方硬性要求" if cost["costType"] == "application_fee" else "官方建议",
                systemAction="适用时检查" if cost["costType"] == "application_fee" else "提示",
                comparison="EQ", thresholdNumber=cost["amountMin"], thresholdUnit=cost["currency"],
                thresholdText=cost["period"], sourceSection="Tuition and costs",
                sources=cost_sources, sourceIds=cost_source_ids,
            )
        )
    return rules


def build_program(program, school):
    admissions = program["admissions"]
    delivery = program["delivery"]
    deadline_text = admissions["applicationRoundsAndDeadlines2027"]
    application_dates = [
        (application_date_field(date_context(deadline_text, match)), match.group())
        for match in DATE_RE.finditer(deadline_text)
    ]
    deadline_dates = sorted({date for field, date in application_dates if field == "application_deadline"})
    open_dates = sorted({date for field, date in application_dates if field == "application_open_date"})
    intake_dates = sorted(set(DATE_RE.findall(delivery["intake"])))
    if "滚动" in deadline_text:
        deadline_type = "rolling"
    elif "Round" in deadline_text or "轮次" in deadline_text:
        deadline_type = "rounds"
    elif deadline_dates:
        deadline_type = "fixed_or_rounded_dates"
    else:
        deadline_type = "unknown"
    cost_rows = parse_cost_text(
        delivery["tuitionAndCosts2027"],
        source_record_id=program["provenance"]["sourceRecordId"],
        intake_id=program["id"],
        default_currency="USD",
        academic_year="2027 Fall",
        id_prefix=f"benchmark-values:{program['id']}",
    )
    total_tuition = [
        item for item in cost_rows
        if item["costType"] == "tuition" and item["period"] == "total" and item["amountMin"] is not None
    ]
    monthly_living = [
        item for item in cost_rows
        if item["costType"] in {"living", "housing"} and item["period"] == "month" and item["amountMin"] is not None
    ]
    application_fees = [item for item in cost_rows if item["costType"] == "application_fee" and item["amountMin"] is not None]
    currency = next((item["currency"] for item in cost_rows if item["currency"]), "USD")
    materials = admissions.get("otherMaterials", "")
    direct_application = "direct_application" if any(marker in materials.lower() for marker in ("online", "网申")) else "unknown"
    values = {
        "program_id": program["id"],
        "program_code": None,
        "institution": school["name"],
        "country": school["country"],
        "campus": delivery["campus"] or None,
        "intake_year": "2027 Fall",
        "program_name_zh": None,
        "program_name_en": program["name"],
        "department": program["identity"]["college"] or None,
        "teaching_language": "英语" if any(marker in delivery["format"].lower() for marker in ("英语", "english")) else None,
        "duration_months": duration_months(delivery["duration"]),
        "checked_on": program["provenance"]["fieldsVerifiedAt"] or program["provenance"]["pageVerifiedAt"],
        "admissions_status_at_check": program["recommendation"]["infoStatus"],
        "application_open_month": open_dates[0][:7] if len(open_dates) == 1 else None,
        "admissions_deadline_type": deadline_type,
        "admissions_deadline_date": deadline_dates[0] if len(deadline_dates) == 1 else None,
        "autumn_term_start_date": intake_dates[0] if len(intake_dates) == 1 else None,
        "tuition_total_original": total_tuition[0]["amountMin"] if len(total_tuition) == 1 else None,
        "currency": currency,
        "monthly_living_original_estimate": monthly_living[0]["amountMin"] if len(monthly_living) == 1 else None,
        "application_fee_original": application_fees[0]["amountMin"] if len(application_fees) == 1 else None,
        "total_budget_cny_estimate": None,
        "budget_assumptions": delivery["tuitionAndCosts2027"] or None,
        "curriculum_summary": program["curriculum"]["courseworkAndQuantIntensity"] or None,
        "program_source_url": program["provenance"]["sourceUrl"] or None,
        "degree": None,
        "attendance": delivery["format"] or None,
        "application_route": direct_application,
        "english_requirement_summary": admissions["englishProficiency"] or None,
        "english_requirement_source_url": admissions["sources"][0] if admissions["sources"] else None,
        "curriculum_overview": program["curriculum"]["courseworkAndQuantIntensity"] or None,
        "activities_overview": program["curriculum"]["practicumAndCapstone"] or None,
        "application_profile_focus": admissions.get("lingnanFitAndPreparation") or None,
        "application_profile_basis": "原表岭南适配分析，不是官方门槛" if admissions.get("lingnanFitAndPreparation") else None,
    }
    field_status = {}
    for field, value in values.items():
        if field in {"program_code", "program_name_zh", "degree", "application_open_month", "total_budget_cny_estimate"}:
            field_status[field] = "missing" if value is None else "published"
        elif field == "admissions_deadline_date" and len(deadline_dates) > 1:
            field_status[field] = "qualitative_only"
        elif field == "application_route":
            field_status[field] = derived_status(None if value == "unknown" else value, value == "unknown")
        elif isinstance(value, str) and value:
            field_status[field] = value_status(value) if any(marker in value for marker in ("待核", "未公开", "未公布")) else "published"
        else:
            field_status[field] = derived_status(value)
    return {
        "programId": program["id"],
        "schoolId": program["schoolId"],
        "benchmarkVersion": BENCHMARK_VERSION,
        "values": values,
        "fieldStatus": field_status,
        "missingFields": sorted(field for field in BENCHMARK_FIELDS if values[field] is None),
        "costItems": cost_rows,
        "narratives": {
            "degreeType": program["identity"]["degreeType"],
            "applicationRoundsAndDeadlines2027": deadline_text,
            "recommendationRiskNotes": program["recommendation"]["riskNotes"],
        },
        "sourceRecordId": program["provenance"]["sourceRecordId"],
    }


def build_alignment(root: Path):
    root = Path(root).resolve()
    directory = root / "data/north-america"
    schools = {item["id"]: item for item in load(directory / "schools.json")}
    raw_programs = load(directory / "programs.json")
    us_programs = [item for item in raw_programs if schools[item["schoolId"]]["country"] == "美国"]
    aligned = [build_program(item, schools[item["schoolId"]]) for item in us_programs]
    rules = [rule for item in us_programs for rule in build_rules(item)]
    aligned.sort(key=lambda item: item["programId"])
    rules.sort(key=lambda item: item["id"])
    missing_counts = Counter(field for item in aligned for field in item["missingFields"])
    return {
        "programs": aligned,
        "rules": rules,
        "summary": {
            "benchmarkPrograms": 26,
            "benchmarkVersion": BENCHMARK_VERSION,
            "alignedPrograms": len(aligned),
            "excludedCanadaPrograms": len(raw_programs) - len(us_programs),
            "excludedDoctoralPrograms": len(load(directory / "doctoral_programs.json")),
            "applicationRules": len(rules),
            "missingFieldCounts": dict(sorted(missing_counts.items())),
            "ruleCategories": dict(sorted(Counter(item["category"] for item in rules).items())),
        },
    }


def write_json(path: Path, value):
    path.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def file_record(path: Path, records):
    raw = path.read_bytes()
    return {
        "path": path.name,
        "records": records,
        "bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def update_metadata(root: Path, result):
    directory = root / "data/north-america"
    quality_path = directory / "data_quality.json"
    quality = load(quality_path)
    quality["usBenchmarkAlignment"] = result["summary"]
    write_json(quality_path, quality)

    manifest_path = directory / "manifest.json"
    manifest = load(manifest_path)
    manifest["schemaVersion"] = "1.1.0-us-benchmark.1"
    manifest["counts"]["usBenchmarkPrograms"] = len(result["programs"])
    manifest["counts"]["applicationRules"] = len(result["rules"])
    manifest["integrity"]["usBenchmarkOnlyUsMasters"] = True
    manifest["integrity"]["usBenchmarkAllRulesProvisional"] = True
    manifest["usBenchmark"] = {
        "benchmarkVersion": BENCHMARK_VERSION,
        "benchmarkSource": "data/europe legacyProgram and application_rules",
        "benchmarkPrograms": 26,
        "scope": "United States masters only; Canada and doctoral records excluded",
        "sourceDatasetGeneratedAt": manifest["generatedAt"],
    }
    records = {
        "us_benchmark_alignment.json": len(result["programs"]),
        "application_rules.json": len(result["rules"]),
        "us_benchmark_summary.json": None,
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
    parser.add_argument("--output-dir", type=Path)
    args = parser.parse_args()
    result = build_alignment(args.root)
    output = args.output_dir or args.root / "data/north-america"
    output.mkdir(parents=True, exist_ok=True)
    write_json(output / "us_benchmark_alignment.json", result["programs"])
    write_json(output / "application_rules.json", result["rules"])
    write_json(output / "us_benchmark_summary.json", result["summary"])
    if output.resolve() == (args.root / "data/north-america").resolve():
        update_metadata(args.root, result)
    print(json.dumps({"output": str(output), **result["summary"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
