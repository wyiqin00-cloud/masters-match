#!/usr/bin/env python3
"""从飞书多维表格导出北美硕士项目决策库为规范化 JSON 数据集。"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

BASE_TOKEN = "Ie8AbzpRfahIarsFU0Xc5p3tnTb"
BASE_URL = f"https://ocnnwlopftk2.feishu.cn/base/{BASE_TOKEN}"
TABLES = {
    "schools": ("00_院校池", "tbl6TkAvNmzlMEZJ"),
    "programs": ("01_硕士项目决策表", "tbl4YiZdQE58Bvek"),
    "phd": ("02_本科直博", "tblIDCZKkysZsvvD"),
    "archive": ("03_剔除归档", "tblpYka0n8xN1uhI"),
    "scope": ("Scope & Sources", "tbl6ugmZYK3dQptx"),
    "summary": ("Summary", "tbl5ej1cMKJAV2pd"),
}

URL_RE = re.compile(r"https?://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+")
GAP_MARKERS = (
    "官网未公开",
    "官网未获取",
    "未核验",
    "无法访问",
    "未找到",
    "未公布",
    "待核实",
    "未提供",
    "未单列",
)

FIELD_MAPPING = {
    "schools": [
        ("序号", "sequence", "number", "原表顺序"),
        ("学校标准名", "name", "string", "唯一学校名称，亦用于生成 schoolId"),
        ("国家／地区", "country", "string", "美国或加拿大"),
        ("商学院／相关院系", "businessSchoolOrDepartments", "string", "商学院或相关院系"),
        ("QS 2027 世界排名", "rankings.qs2027World.rank", "string|null", "保留 = 并列标记"),
        ("US News 2027 美国综合排名", "rankings.usNews2027National.rank", "string|null", "美国综合大学榜"),
        ("FT 2026 MiM 名次", "rankings.ft2026MiM.rank", "string|null", "仅 FT 2026 MiM"),
        ("FT 2026 MiF pre-experience 名次", "rankings.ft2026MiFPreExperience.rank", "string|null", "仅 FT 2026 MiF 职前榜"),
        ("入池依据", "qualification.basis", "string[]", "满足的排名条件"),
        ("院校资格状态", "qualification.status", "string", "符合／不符合／待核验"),
        ("资格核验日期", "qualification.verifiedAt", "string", "ISO 日期"),
        ("资格备注", "qualification.notes", "string", "口径与例外说明"),
        ("QS 2027 官方来源", "rankings.qs2027World.source", "string", "官方排名 URL"),
        ("US News 2027 官方来源", "rankings.usNews2027National.source", "string", "官方排名 URL"),
        ("FT 2026 MiM 官方来源", "rankings.ft2026MiM.source", "string", "官方排名 URL 与学校交叉核验"),
        ("FT 2026 MiF 官方来源", "rankings.ft2026MiFPreExperience.source", "string", "官方排名 URL 与学校交叉核验"),
        ("FT 2026 MiM 上榜项目", "rankings.ft2026MiM.program", "string", "FT 上榜项目"),
        ("FT 2026 MiF 上榜项目", "rankings.ft2026MiFPreExperience.program", "string", "FT 上榜项目"),
        ("项目总条目", "counts.programsTotal", "number", "有效硕士＋本科直博"),
        ("授课型硕士（含可选研究）", "counts.masterTaughtIncludingOptionalResearch", "number", "院校池快照"),
        ("独立研究型硕士", "counts.masterResearch", "number", "院校池快照"),
        ("博士（PhD）", "counts.directPhD", "number", "本科直博表数量"),
    ],
    "programs": [
        ("学校", "schoolId", "string", "经院校标准名映射到 schools[].id"),
        ("项目", "identity.name", "string", "官方英文项目名称"),
        ("学院", "identity.college", "string", "学院／系"),
        ("学位层次", "identity.degreeType", "string", "原表学位分类"),
        ("培养类型", "identity.cultivationType", "string", "授课型／研究型／可选研究"),
        ("专业领域", "identity.discipline", "string", "专业领域"),
        ("职业方向标签", "identity.careerTracks", "string[]", "规则筛选标签"),
        ("校区", "delivery.campus", "string", "校区与城市"),
        ("授课形式", "delivery.format", "string", "全日制、线上线下等"),
        ("项目时长", "delivery.duration", "string", "学制"),
        ("开学季", "delivery.intake", "string", "入学季"),
        ("STEM", "delivery.stem", "string", "STEM 认定及 OPT 口径"),
        ("2027学费与费用", "delivery.tuitionAndCosts2027", "string", "年份、币种和费用口径"),
        ("授课方式／申请限制", "delivery.legacySummary", "string", "旧表合并说明，保留作兼容"),
        ("课程设置与量化强度", "curriculum.courseworkAndQuantIntensity", "string", "课程结构与量化要求"),
        ("实践／Capstone", "curriculum.practicumAndCapstone", "string", "实践、实习或毕业项目"),
        ("班级画像", "curriculum.classProfile", "string", "班级规模与背景"),
        ("GPA硬性要求", "admissions.gpa.hardRequirement", "string", "最低 GPA 或明确无最低要求"),
        ("GPA竞争参考", "admissions.gpa.competitiveReference", "string", "官方班级画像，不是硬门槛"),
        ("论文／科研", "admissions.researchAndThesis", "string", "论文、科研或 writing sample"),
        ("实习／工作经验", "admissions.internshipAndWorkExperience", "string", "硬门槛与建议分开"),
        ("推荐信", "admissions.recommendations", "string", "数量与推荐人要求"),
        ("先修课", "admissions.prerequisites", "string", "课程、成绩与完成时间"),
        ("岭南适配与补课", "admissions.lingnanFitAndPreparation", "string", "按背景给出补课建议"),
        ("本科专业限制", "admissions.undergraduateMajorRestriction", "string", "专业背景限制"),
        ("GRE／GMAT", "admissions.standardizedTests", "string", "标化要求及豁免"),
        ("英语要求与豁免", "admissions.englishProficiency", "string", "语言要求及豁免"),
        ("国际生资格", "admissions.internationalStudentEligibility", "string", "签证与国际生路径"),
        ("2027申请轮次与截止", "admissions.applicationRoundsAndDeadlines2027", "string", "目标申请季"),
        ("其他申请材料", "admissions.otherMaterials", "string", "文书、面试等"),
        ("录取要求官方来源", "admissions.sources", "string[]", "官方 URL 列表"),
        ("关键规则原文摘录", "admissions.evidenceExcerpt", "string", "官方英文原文摘录"),
        ("就业报告届别", "outcomes.reportCohort", "string", "就业数据届别"),
        ("就业证据类型", "outcomes.evidenceType", "string", "项目独立／合并／官网就业页"),
        ("重点行业", "outcomes.industries", "string", "行业去向"),
        ("典型岗位", "outcomes.roles", "string", "岗位名称"),
        ("代表性雇主", "outcomes.employers", "string", "雇主"),
        ("主要就业地区", "outcomes.regions", "string", "地区分布"),
        ("就业结果与口径", "outcomes.employmentResults", "string", "就业率、样本与时间点"),
        ("薪资与口径", "outcomes.salaryAndBasis", "string", "币种与统计口径"),
        ("国际生就业证据", "outcomes.internationalStudentEvidence", "string", "国际生专项证据"),
        ("重点就业去向", "outcomes.summary", "string", " concise 摘要"),
        ("就业官方来源", "outcomes.sources", "string[]", "官方 URL 列表"),
        ("推荐级别", "recommendation.level", "string", "重点关注／有条件关注／待核验"),
        ("信息状态", "recommendation.infoStatus", "string", "已核验／待核验"),
        ("风险与注意事项", "recommendation.riskNotes", "string", "限制与缺口"),
        ("官网链接", "provenance.sourceUrl", "string", "项目官网"),
        ("官网来源", "provenance.sourceDescription", "string", "来源描述"),
        ("核验日期", "provenance.pageVerifiedAt", "string", "页面核验日期"),
        ("信息核验日期", "provenance.fieldsVerifiedAt", "string", "字段核验日期"),
        ("原record_id谱系", "provenance.lineageId", "string", "原始或新增谱系键"),
        ("新增／拆分说明", "provenance.changeNote", "string", "记录来源说明"),
        ("关联院校", "provenance.schoolSourceRecordId", "string", "飞书院校池 record_id"),
    ],
    "phd": [
        ("项目官方名称", "name", "string", "PhD 项目名称"),
        ("关联院校", "schoolId", "string", "映射到 schools[].id"),
        ("培养类型", "cultivationType", "string", "本科直博（PhD）"),
        ("学院", "college", "string", "学院／系"),
        ("专业领域", "discipline", "string", "领域"),
        ("研究方向", "researchAreas", "string", "细分研究方向"),
        ("本科直博资格", "admission.directBachelorEligibility", "string", "本科直博硬资格"),
        ("GPA硬性要求", "admission.gpaRequirement", "string", "GPA 要求"),
        ("科研／论文要求", "admission.researchAndWriting", "string", "科研、论文与写作样本"),
        ("先修课", "admission.prerequisites", "string", "数学、统计等先修"),
        ("学术推荐信", "admission.academicRecommendations", "string", "推荐信数量与来源"),
        ("GRE／GMAT", "admission.standardizedTests", "string", "标化要求"),
        ("英语要求与豁免", "admission.englishProficiency", "string", "语言要求"),
        ("导师／套磁规则", "admission.supervisorContactPolicy", "string", "导师联系与轮转"),
        ("2027申请截止", "admission.deadline2027", "string", "申请截止"),
        ("岭南科研适配", "admission.lingnanResearchFit", "string", "岭南科研背景适配"),
        ("funding保证与年限", "funding.guaranteeAndDuration", "string", "资助保证与年限"),
        ("学费减免与stipend", "funding.tuitionWaiverAndStipend", "string", "学费与生活资助"),
        ("学术placement与去向", "outcomes.academicPlacement", "string", "博士／学术与行业去向"),
        ("官方来源", "provenance.sources", "string[]", "官方 URL 列表"),
        ("关键规则原文摘录", "provenance.evidenceExcerpt", "string", "原文摘录"),
        ("官网链接", "provenance.sourceUrl", "string", "项目官网"),
        ("信息状态", "provenance.infoStatus", "string", "已核验／待核验"),
        ("风险与注意事项", "provenance.riskNotes", "string", "风险与未知项"),
        ("信息核验日期", "provenance.fieldsVerifiedAt", "string", "核验日期"),
        ("原record_id谱系", "provenance.lineageId", "string", "原始 record_id"),
    ],
    "archive": [
        ("原项目", "programName", "string", "被剔除项目"),
        ("原学校", "schoolName", "string", "原学校"),
        ("原学位层次", "originalDegreeLevel", "string", "原学位层次"),
        ("标准剔除类别", "category", "string", "标准化剔除理由"),
        ("具体理由", "reason", "string", "证据化理由"),
        ("合并至／新去向", "replacement", "string|null", "合并去向"),
        ("官方证据", "evidenceUrls", "string[]", "官方 URL"),
        ("原链接", "sourceUrl", "string", "原链接"),
        ("原record_id", "originalRecordId", "string", "原始 record_id"),
        ("核验日期", "verifiedAt", "string", "核验日期"),
        ("来源分组", "sourceGroup", "string", "审核来源"),
    ],
}


def as_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return "；".join(as_text(item) for item in value if item is not None)
    if isinstance(value, dict):
        return as_text(value.get("text") or value.get("name") or value.get("id"))
    return str(value)


def as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [as_text(item) for item in value if as_text(item)]
    text = as_text(value)
    return [text] if text else []


def as_int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def extract_urls(value: Any) -> list[str]:
    urls: list[str] = []
    for raw in URL_RE.findall(as_text(value)):
        url = raw.rstrip(".,;:!?)]}")
        if url and url not in urls:
            urls.append(url)
    return urls


def slugify(value: str) -> str:
    value = value.replace("&", " and ").replace("–", "-").replace("—", "-")
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def rank_entry(raw: str, list_name: str, source: str, program: str | None = None) -> dict[str, Any]:
    raw = raw.strip()
    listed = raw not in ("", "不适用", "未上榜", "未上榜（2026 MiM）", "未上榜（2026 MiF pre-experience）", "未入前50")
    match = re.search(r"\d+", raw)
    return {
        "list": list_name,
        "listed": listed,
        "rank": int(match.group()) if listed and match else None,
        "displayRank": raw if raw else None,
        "tied": raw.startswith("=") if listed else False,
        "program": program if listed and program else None,
        "source": source if listed else None,
    }


def lark_cli() -> str:
    exe = shutil.which("lark-cli") or shutil.which("lark-cli.cmd")
    if not exe:
        raise RuntimeError("未找到 lark-cli。请先安装并完成 lark-cli auth login。")
    return exe


def run_lark(args: list[str]) -> dict[str, Any]:
    result = subprocess.run([lark_cli(), "base", *args, "--as", "user"], capture_output=True, timeout=120)
    raw = result.stdout or result.stderr
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(raw.decode("utf-8", errors="replace")) from exc
    if result.returncode or not payload.get("ok"):
        raise RuntimeError(payload)
    return payload


def read_table(table_id: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        payload = run_lark([
            "+record-list", "--base-token", BASE_TOKEN, "--table-id", table_id,
            "--format", "json", "--limit", "200", "--offset", str(offset),
        ])["data"]
        fields = payload["fields"]
        for record_id, values in zip(payload["record_id_list"], payload["data"]):
            row = {"_id": record_id}
            row.update(dict(zip(fields, values)))
            rows.append(row)
        if not payload.get("has_more"):
            return rows
        offset += len(payload["data"])


def read_revisions() -> dict[str, int]:
    tables = run_lark(["+table-list", "--base-token", BASE_TOKEN])["data"]["tables"]
    return {table["id"]: table.get("rev", 0) for table in tables}


def normalize(raw: dict[str, list[dict[str, Any]]], revisions: dict[str, int], generated_at: str):
    raw_schools = raw["schools"]
    school_by_name: dict[str, dict[str, Any]] = {}
    school_by_base_id: dict[str, dict[str, Any]] = {}
    schools: list[dict[str, Any]] = []
    for row in raw_schools:
        name = as_text(row.get("学校标准名"))
        school_id = slugify(name)
        school = {
            "id": school_id,
            "name": name,
            "sequence": as_int(row.get("序号")),
            "country": as_text(row.get("国家／地区")),
            "businessSchoolOrDepartments": as_text(row.get("商学院／相关院系")),
            "rankings": {
                "qs2027World": rank_entry(as_text(row.get("QS 2027 世界排名")), "QS World University Rankings 2027", as_text(row.get("QS 2027 官方来源"))),
                "usNews2027National": rank_entry(as_text(row.get("US News 2027 美国综合排名")), "U.S. News Best National Universities 2027", as_text(row.get("US News 2027 官方来源"))),
                "ft2026MiM": rank_entry(as_text(row.get("FT 2026 MiM 名次")), "Financial Times Masters in Management 2026", as_text(row.get("FT 2026 MiM 官方来源")), as_text(row.get("FT 2026 MiM 上榜项目"))),
                "ft2026MiFPreExperience": rank_entry(as_text(row.get("FT 2026 MiF pre-experience 名次")), "Financial Times Masters in Finance pre-experience 2026", as_text(row.get("FT 2026 MiF 官方来源")), as_text(row.get("FT 2026 MiF 上榜项目"))),
            },
            "qualification": {
                "basis": as_list(row.get("入池依据")),
                "status": as_text(row.get("院校资格状态")),
                "verifiedAt": as_text(row.get("资格核验日期")),
                "notes": as_text(row.get("资格备注")),
            },
            "counts": {
                "programsTotal": 0,
                "masterTaughtIncludingOptionalResearch": 0,
                "masterResearch": 0,
                "directPhD": 0,
            },
            "sourceRecordId": row["_id"],
            "sourceTable": TABLES["schools"][0],
        }
        schools.append(school)
        school_by_name[name] = school
        school_by_base_id[row["_id"]] = school

    def short_school_id(row: dict[str, Any]) -> str | None:
        links = row.get("关联院校") or []
        if links and isinstance(links[0], dict):
            school = school_by_base_id.get(links[0].get("id"))
            return school["id"] if school else None
        return None

    source_refs: dict[str, list[dict[str, str]]] = defaultdict(list)

    def register_sources(urls: list[str], entity_type: str, entity_id: str):
        for url in urls:
            ref = {"entityType": entity_type, "entityId": entity_id}
            if ref not in source_refs[url]:
                source_refs[url].append(ref)

    programs: list[dict[str, Any]] = []
    for row in raw["programs"]:
        school_name = as_text(row.get("学校"))
        school = school_by_name.get(school_name)
        if not school:
            raise ValueError(f"硕士记录 {row['_id']} 的学校无法映射：{school_name!r}")
        rid = row["_id"]
        lineage = as_text(row.get("原record_id谱系"))
        admissions_sources = extract_urls(row.get("录取要求官方来源"))
        outcomes_sources = extract_urls(row.get("就业官方来源"))
        primary_urls = extract_urls(row.get("官网链接"))
        entity = {
            "id": f"masters.{rid}",
            "kind": "master",
            "schoolId": school["id"],
            "name": as_text(row.get("项目")),
            "identity": {
                "college": as_text(row.get("学院")),
                "degreeLevel": "master",
                "degreeType": as_text(row.get("学位层次")),
                "cultivationType": as_text(row.get("培养类型")),
                "discipline": as_text(row.get("专业领域")),
                "careerTracks": as_list(row.get("职业方向标签")),
            },
            "delivery": {
                "campus": as_text(row.get("校区")),
                "format": as_text(row.get("授课形式")),
                "duration": as_text(row.get("项目时长")),
                "intake": as_text(row.get("开学季")),
                "stem": as_text(row.get("STEM")),
                "tuitionAndCosts2027": as_text(row.get("2027学费与费用")),
                "legacySummary": as_text(row.get("授课方式／申请限制")),
            },
            "curriculum": {
                "courseworkAndQuantIntensity": as_text(row.get("课程设置与量化强度")),
                "practicumAndCapstone": as_text(row.get("实践／Capstone")),
                "classProfile": as_text(row.get("班级画像")),
            },
            "admissions": {
                "gpa": {
                    "hardRequirement": as_text(row.get("GPA硬性要求")),
                    "competitiveReference": as_text(row.get("GPA竞争参考")),
                },
                "researchAndThesis": as_text(row.get("论文／科研")),
                "internshipAndWorkExperience": as_text(row.get("实习／工作经验")),
                "recommendations": as_text(row.get("推荐信")),
                "prerequisites": as_text(row.get("先修课")),
                "lingnanFitAndPreparation": as_text(row.get("岭南适配与补课")),
                "undergraduateMajorRestriction": as_text(row.get("本科专业限制")),
                "standardizedTests": as_text(row.get("GRE／GMAT")),
                "englishProficiency": as_text(row.get("英语要求与豁免")),
                "internationalStudentEligibility": as_text(row.get("国际生资格")),
                "applicationRoundsAndDeadlines2027": as_text(row.get("2027申请轮次与截止")),
                "otherMaterials": as_text(row.get("其他申请材料")),
                "sources": admissions_sources,
                "evidenceExcerpt": as_text(row.get("关键规则原文摘录")),
            },
            "outcomes": {
                "reportCohort": as_text(row.get("就业报告届别")),
                "evidenceType": as_text(row.get("就业证据类型")),
                "industries": as_text(row.get("重点行业")),
                "roles": as_text(row.get("典型岗位")),
                "employers": as_text(row.get("代表性雇主")),
                "regions": as_text(row.get("主要就业地区")),
                "employmentResults": as_text(row.get("就业结果与口径")),
                "salaryAndBasis": as_text(row.get("薪资与口径")),
                "internationalStudentEvidence": as_text(row.get("国际生就业证据")),
                "summary": as_text(row.get("重点就业去向")),
                "sources": outcomes_sources,
            },
            "recommendation": {
                "level": as_text(row.get("推荐级别")),
                "infoStatus": as_text(row.get("信息状态")),
                "riskNotes": as_text(row.get("风险与注意事项")),
            },
            "provenance": {
                "sourceUrl": as_text(row.get("官网链接")),
                "sourceDescription": as_text(row.get("官网来源")),
                "pageVerifiedAt": as_text(row.get("核验日期")),
                "fieldsVerifiedAt": as_text(row.get("信息核验日期")),
                "lineageId": lineage,
                "recordOrigin": "new" if lineage.startswith("new:") else ("original" if lineage == rid else "derived"),
                "changeNote": as_text(row.get("新增／拆分说明")),
                "schoolSourceRecordId": short_school_id(row),
                "sourceRecordId": rid,
            },
        }
        register_sources(primary_urls + admissions_sources + outcomes_sources, "master", entity["id"])
        programs.append(entity)

    doctoral_programs: list[dict[str, Any]] = []
    for row in raw["phd"]:
        rid = row["_id"]
        sid = short_school_id(row)
        if not sid:
            raise ValueError(f"直博记录 {rid} 的院校关联为空")
        source_urls = extract_urls(row.get("官方来源"))
        entity = {
            "id": f"phd.{rid}",
            "kind": "doctoral",
            "schoolId": sid,
            "name": as_text(row.get("项目官方名称")),
            "cultivationType": as_text(row.get("培养类型")),
            "college": as_text(row.get("学院")),
            "discipline": as_text(row.get("专业领域")),
            "researchAreas": as_text(row.get("研究方向")),
            "admission": {
                "directBachelorEligibility": as_text(row.get("本科直博资格")),
                "gpaRequirement": as_text(row.get("GPA硬性要求")),
                "researchAndWriting": as_text(row.get("科研／论文要求")),
                "prerequisites": as_text(row.get("先修课")),
                "academicRecommendations": as_text(row.get("学术推荐信")),
                "standardizedTests": as_text(row.get("GRE／GMAT")),
                "englishProficiency": as_text(row.get("英语要求与豁免")),
                "supervisorContactPolicy": as_text(row.get("导师／套磁规则")),
                "deadline2027": as_text(row.get("2027申请截止")),
                "lingnanResearchFit": as_text(row.get("岭南科研适配")),
            },
            "funding": {
                "guaranteeAndDuration": as_text(row.get("funding保证与年限")),
                "tuitionWaiverAndStipend": as_text(row.get("学费减免与stipend")),
            },
            "outcomes": {
                "academicPlacement": as_text(row.get("学术placement与去向")),
            },
            "provenance": {
                "sources": source_urls,
                "evidenceExcerpt": as_text(row.get("关键规则原文摘录")),
                "sourceUrl": as_text(row.get("官网链接")),
                "infoStatus": as_text(row.get("信息状态")),
                "riskNotes": as_text(row.get("风险与注意事项")),
                "fieldsVerifiedAt": as_text(row.get("信息核验日期")),
                "lineageId": as_text(row.get("原record_id谱系")),
                "sourceRecordId": rid,
            },
        }
        register_sources(source_urls + extract_urls(row.get("官网链接")), "doctoral", entity["id"])
        doctoral_programs.append(entity)

    archived_programs: list[dict[str, Any]] = []
    for row in raw["archive"]:
        old_id = as_text(row.get("原record_id"))
        school_name = as_text(row.get("原学校"))
        url = as_text(row.get("原链接"))
        evidence_urls = extract_urls(row.get("官方证据"))
        entity = {
            "id": f"archived.{old_id}",
            "kind": "archived",
            "schoolId": school_by_name.get(school_name, {}).get("id"),
            "schoolName": school_name,
            "programName": as_text(row.get("原项目")),
            "originalDegreeLevel": as_text(row.get("原学位层次")),
            "category": as_text(row.get("标准剔除类别")),
            "reason": as_text(row.get("具体理由")),
            "replacement": as_text(row.get("合并至／新去向")) or None,
            "evidenceUrls": evidence_urls,
            "sourceUrl": url,
            "originalRecordId": old_id,
            "verifiedAt": as_text(row.get("核验日期")),
            "sourceGroup": as_text(row.get("来源分组")),
            "sourceRecordId": row["_id"],
        }
        register_sources(evidence_urls + extract_urls(url), "archived", entity["id"])
        archived_programs.append(entity)

    for school in schools:
        sid = school["id"]
        masters = [p for p in programs if p["schoolId"] == sid]
        doctorates = [p for p in doctoral_programs if p["schoolId"] == sid]
        school["counts"] = {
            "programsTotal": len(masters) + len(doctorates),
            "masterTaughtIncludingOptionalResearch": sum(1 for p in masters if p["identity"]["degreeType"] != "研究型硕士"),
            "masterResearch": sum(1 for p in masters if p["identity"]["degreeType"] == "研究型硕士"),
            "directPhD": len(doctorates),
        }

    schools.sort(key=lambda x: (x["name"].lower(), x["id"]))
    programs.sort(key=lambda x: (x["schoolId"], x["name"].lower(), x["id"]))
    doctoral_programs.sort(key=lambda x: (x["schoolId"], x["name"].lower(), x["id"]))
    archived_programs.sort(key=lambda x: (x["schoolName"], x["programName"], x["id"]))

    sources = [{
        "id": "src." + hashlib.sha1(url.encode("utf-8")).hexdigest()[:12],
        "url": url,
        "host": urlparse(url).netloc,
        "references": refs,
    } for url, refs in sorted(source_refs.items())]
    source_id_by_url = {source["url"]: source["id"] for source in sources}
    for program in programs:
        program["admissions"]["sourceIds"] = [source_id_by_url[u] for u in program["admissions"]["sources"]]
        program["outcomes"]["sourceIds"] = [source_id_by_url[u] for u in program["outcomes"]["sources"]]
    for program in doctoral_programs:
        program["provenance"]["sourceIds"] = [source_id_by_url[u] for u in program["provenance"]["sources"]]
        if program["provenance"]["sourceUrl"] in source_id_by_url:
            program["provenance"]["primarySourceId"] = source_id_by_url[program["provenance"]["sourceUrl"]]

    scope_items = [{
        "topic": as_text(row.get("主题")),
        "verifiedAt": as_text(row.get("核验日期")),
        "note": as_text(row.get("备注")),
        "description": as_text(row.get("说明")),
    } for row in raw["scope"]]
    summary = [{"metric": as_text(row.get("指标")), "value": row.get("数值")} for row in raw["summary"]]

    taxonomies = {
        "countries": sorted({p["country"] for p in schools if p["country"]}),
        "masterDegreeLevels": sorted({p["identity"]["degreeType"] for p in programs}),
        "masterCultivationTypes": sorted({p["identity"]["cultivationType"] for p in programs}),
        "careerTracks": sorted({tag for p in programs for tag in p["identity"]["careerTracks"]}),
        "disciplines": sorted({p["identity"]["discipline"] for p in programs}),
        "recommendationLevels": sorted({p["recommendation"]["level"] for p in programs}),
        "informationStatuses": sorted({p["recommendation"]["infoStatus"] for p in programs}),
        "employmentEvidenceTypes": sorted({p["outcomes"]["evidenceType"] for p in programs}),
        "archiveCategories": sorted({p["category"] for p in archived_programs}),
        "doctoralInformationStatuses": sorted({p["provenance"]["infoStatus"] for p in doctoral_programs}),
    }

    def leaf_gaps(value: Any, path: str, result: Counter):
        if isinstance(value, dict):
            for key, child in value.items():
                if key in {"sources", "sourceIds"}:
                    continue
                leaf_gaps(child, f"{path}.{key}" if path else key, result)
        elif isinstance(value, list):
            for index, child in enumerate(value):
                leaf_gaps(child, f"{path}[{index}]", result)
        elif isinstance(value, str) and any(marker in value for marker in GAP_MARKERS):
            short = re.sub(r"\[\d+\]", "[]", path)
            result[short] += 1

    gap_counts: Counter = Counter()
    for program in programs:
        leaf_gaps(program["admissions"], "admissions", gap_counts)
        leaf_gaps(program["outcomes"], "outcomes", gap_counts)
    unresolved = [{
        "programId": p["id"],
        "schoolId": p["schoolId"],
        "programName": p["name"],
        "infoStatus": p["recommendation"]["infoStatus"],
        "recommendationLevel": p["recommendation"]["level"],
        "riskNotes": p["recommendation"]["riskNotes"],
    } for p in programs if p["recommendation"]["infoStatus"] != "已核验" or p["recommendation"]["level"] == "待核验"]

    data_quality = {
        "programCounts": {
            "total": len(programs),
            "byInfoStatus": dict(sorted(Counter(p["recommendation"]["infoStatus"] for p in programs).items())),
            "byRecommendationLevel": dict(sorted(Counter(p["recommendation"]["level"] for p in programs).items())),
            "byDegreeType": dict(sorted(Counter(p["identity"]["degreeType"] for p in programs).items())),
        },
        "doctoralProgramCounts": {
            "total": len(doctoral_programs),
            "byInfoStatus": dict(sorted(Counter(p["provenance"]["infoStatus"] for p in doctoral_programs).items())),
        },
        "archivedProgramCounts": {
            "total": len(archived_programs),
            "byCategory": dict(sorted(Counter(p["category"] for p in archived_programs).items())),
        },
        "unresolvedPrograms": unresolved,
        "uncertainValueCounts": dict(sorted(gap_counts.items())),
        "notes": [
            "uncertainValueCounts 统计文本中出现官网未公开、未核验、未获取等标记的字段路径，可能包含已核验但部分未公开的项目。",
            "官网未公开不等于不要求；申请前须回查官方来源。",
        ],
    }

    field_mapping = {
        "baseToken": BASE_TOKEN,
        "tables": [
            {
                "logicalName": logical,
                "baseTableName": name,
                "baseTableId": TABLES[logical][1],
                "fields": [
                    {"sourceField": source, "targetPath": target, "type": data_type, "notes": notes}
                    for source, target, data_type, notes in mapping
                ],
            }
            for logical, mapping in FIELD_MAPPING.items()
        ],
    }

    return {
        "schools": schools,
        "programs": programs,
        "doctoralPrograms": doctoral_programs,
        "archivedPrograms": archived_programs,
        "sources": sources,
        "scopeAndSources": scope_items,
        "baseSummary": summary,
        "taxonomies": taxonomies,
        "dataQuality": data_quality,
        "fieldMapping": field_mapping,
        "revisions": revisions,
        "generatedAt": generated_at,
    }


def write_json(path: Path, value: Any) -> None:
    path.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def file_record(path: Path, records: int) -> dict[str, Any]:
    raw = path.read_bytes()
    return {
        "path": path.name,
        "records": records,
        "bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def export(output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    revisions = read_revisions()
    raw = {logical: read_table(table_id) for logical, (_, table_id) in TABLES.items()}
    generated_at = datetime.now(ZoneInfo("Asia/Shanghai")).replace(microsecond=0).isoformat()
    data = normalize(raw, revisions, generated_at)

    outputs = {
        "schools.json": (data["schools"], len(data["schools"])),
        "programs.json": (data["programs"], len(data["programs"])),
        "doctoral_programs.json": (data["doctoralPrograms"], len(data["doctoralPrograms"])),
        "archived_programs.json": (data["archivedPrograms"], len(data["archivedPrograms"])),
        "sources.json": (data["sources"], len(data["sources"])),
        "scope_and_sources.json": (data["scopeAndSources"], len(data["scopeAndSources"])),
        "base_summary.json": (data["baseSummary"], len(data["baseSummary"])),
        "taxonomies.json": (data["taxonomies"], None),
        "data_quality.json": (data["dataQuality"], None),
        "field_mapping.json": (data["fieldMapping"], None),
    }
    files = []
    for name, (value, count) in outputs.items():
        path = output_dir / name
        write_json(path, value)
        files.append(file_record(path, count))

    master_original_lineages = [p["provenance"]["lineageId"] for p in data["programs"] if not p["provenance"]["lineageId"].startswith("new:")]
    doctoral_lineages = [p["provenance"]["lineageId"] for p in data["doctoralPrograms"]]
    archived_lineages = [p["originalRecordId"] for p in data["archivedPrograms"]]
    all_original_lineages = master_original_lineages + doctoral_lineages + archived_lineages
    manifest = {
        "datasetId": "north-america-masters-match",
        "schemaVersion": "1.0.0",
        "generatedAt": generated_at,
        "source": {
            "system": "Feishu Bitable",
            "baseToken": BASE_TOKEN,
            "baseUrl": BASE_URL,
            "tables": [
                {"logicalName": logical, "name": name, "id": table_id, "records": len(raw[logical]), "revision": revisions.get(table_id)}
                for logical, (name, table_id) in TABLES.items()
            ],
        },
        "scope": {
            "countries": ["美国", "加拿大"],
            "targetIntake": "2027 Fall",
            "curriculumType": "硕士项目定位与决策",
            "originalBaselineRecords": 492,
            "rankingBasis": [
                "QS World University Rankings 2027 世界前50",
                "U.S. News Best National Universities 2027 前50",
                "Financial Times 2026 MiM 或 MiF pre-experience 上榜商学院",
            ],
        },
        "counts": {
            "schools": len(data["schools"]),
            "masters": len(data["programs"]),
            "doctoralPrograms": len(data["doctoralPrograms"]),
            "archivedPrograms": len(data["archivedPrograms"]),
            "sources": len(data["sources"]),
            "originalRetainedMasters": len(master_original_lineages),
            "newMasters": len(data["programs"]) - len(master_original_lineages),
            "originalRecordsReconciled": len(all_original_lineages),
            "originalRecordsUnique": len(set(all_original_lineages)),
        },
        "files": files,
        "integrity": {
            "original492Reconciled": len(all_original_lineages) == 492 and len(set(all_original_lineages)) == 492,
            "noDuplicateEntityIds": len({p["id"] for p in data["programs"]}) == len(data["programs"]) and len({p["id"] for p in data["doctoralPrograms"]}) == len(data["doctoralPrograms"]),
            "allProgramSchoolsLinked": all(p["schoolId"] in {s["id"] for s in data["schools"]} for p in data["programs"]),
            "allDoctoralSchoolsLinked": all(p["schoolId"] in {s["id"] for s in data["schools"]} for p in data["doctoralPrograms"]),
            "schemaValidationRequired": True,
        },
    }
    write_json(output_dir / "manifest.json", manifest)
    print(json.dumps({"output": str(output_dir), "counts": manifest["counts"], "files": len(files) + 1}, ensure_ascii=False, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "north-america")
    args = parser.parse_args()
    export(args.output.resolve())


if __name__ == "__main__":
    main()
