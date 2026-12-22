#!/usr/bin/env python3

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CURRENCY_AMOUNT = re.compile(r"(?:USD|CAD|CNY|RMB|HKD|SGD|AUD|EUR|GBP|CHF|SEK|NOK|DKK|JPY|KRW|US\$|C\$|HK\$|S\$|A\$|€|£|¥|￥|\$)\s*\d", re.IGNORECASE)
NA_GAP_MARKERS = ("尚未公布", "未公布", "待核", "未获取", "无法访问")
EU_GAP_MARKERS = ("待核", "未公布", "未确认", "尚未")


def read_csv(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def has_any(text: str, markers) -> bool:
    return any(marker in text for marker in markers)


def completed_north_america_schools(na_schools, records):
    evidence = defaultdict(lambda: defaultdict(set))
    for record in records:
        raw = record["rawPayload"]
        evidence[raw["schoolId"]][raw["kind"]].add(raw["programId"])
    return {
        school for school, stats in na_schools.items()
        if all(
            len(evidence[school][kind]) >= stats[field]
            for kind, field in (("fee", "currentFeeVerify"), ("living", "livingMissing"))
        )
    }


def build_checklist(root: Path, cost_coverage=None):
    root = Path(root).resolve()
    entry = read_csv(root / "data/entry/programs.csv")
    evidence = read_json(root / "data/details/evidence.json")
    unit_rows = read_csv(root / "data/discovery/units.csv")
    discovery = read_csv(root / "data/discovery/programs.csv")

    school_names = {}
    for row in unit_rows:
        school_names.setdefault(row["ID"], row["学校"])
    school_names["S09"] = "上海纽约大学"
    school_names["S10"] = "中欧国际工商学院"
    school_regions = {}
    for row in discovery:
        school_regions.setdefault(row["范围ID"], row["地区"])
    school_regions.update({"Y01": "香港", "Y02": "香港"})

    evidence_by_path = defaultdict(list)
    for row in evidence:
        evidence_by_path[tuple(row["key"])].append(row)

    asia_schools = defaultdict(Counter)
    asia_regions = defaultdict(Counter)
    for row in entry:
        school = row["ID"]
        region = school_regions.get(school, "待确认")
        key = (school, row["招生单位或入口"], row["项目或专业"], row["路径"])
        blocks = evidence_by_path.get(key, [])
        fee_texts = [
            str(block["fields"][field])
            for block in blocks
            for field in block.get("fields", {})
            if field == "学费"
        ]
        fee_text = "\n".join(fee_texts)
        has_fee_amount = bool(CURRENCY_AMOUNT.search(fee_text))
        fee_pending = has_fee_amount and has_any(fee_text, ("待批", "待核", "待最终审批"))
        living_text = "\n".join(
            f"{field} {value}"
            for block in blocks
            for field, value in block.get("fields", {}).items()
        )
        has_living = has_any(living_text, ("生活成本", "生活费", "住宿", "宿舍"))
        for stats in (asia_schools[school], asia_regions[region]):
            stats["paths"] += 1
            if not blocks:
                stats["detailsMissing"] += 1
            if not has_fee_amount:
                stats["feeMissing"] += 1
            else:
                stats["feeTextPresent"] += 1
            if fee_pending:
                stats["feePending"] += 1
            if not has_living:
                stats["livingMissing"] += 1

    asia_summary = Counter()
    for stats in asia_regions.values():
        asia_summary.update(stats)

    na_programs = read_json(root / "data/north-america/programs.json")
    na_school_rows = read_json(root / "data/north-america/schools.json")
    na_names = {row["id"]: row["name"] for row in na_school_rows}
    na_schools = defaultdict(Counter)
    na_summary = Counter()
    for row in na_programs:
        text = row["delivery"]["tuitionAndCosts2027"]
        current_verify = has_any(text, NA_GAP_MARKERS)
        living_missing = not has_any(text, ("生活", "住宿"))
        for stats in (na_schools[row["schoolId"]], na_summary):
            stats["programs"] += 1
            if current_verify:
                stats["currentFeeVerify"] += 1
            if living_missing:
                stats["livingMissing"] += 1
            else:
                stats["livingTextPresent"] += 1
            stats["feeTextPresent"] += 1

    eu_programs = read_json(root / "data/europe/programs.json")
    eu_school_rows = read_json(root / "data/europe/schools.json")
    eu_names = {row["id"]: row["name"] for row in eu_school_rows}
    eu_schools = defaultdict(Counter)
    eu_summary = Counter()
    for row in eu_programs:
        regional = row["europe"]
        costs = regional["costs"]
        tuition = costs.get("tuitionOriginal", "")
        fee = regional["applicationProcess"].get("applicationFeeOriginal", "")
        budget_missing = all(
            costs.get(field) is None
            for field in ("totalBudgetCnyEstimate", "totalBudgetLowCny", "totalBudgetHighCny")
        )
        legacy = regional.get("legacyProgram") or {}
        budget_basis = costs.get("budgetBasis", "")
        living_present = bool(legacy.get("monthly_living_gbp_estimate")) or (
            has_any(budget_basis, ("生活", "住宿")) and not has_any(budget_basis, EU_GAP_MARKERS)
        )
        tuition_pending = has_any(costs.get("currency", ""), EU_GAP_MARKERS) or has_any(tuition, EU_GAP_MARKERS)
        fee_verify = has_any(fee, EU_GAP_MARKERS)
        for stats in (eu_schools[row["schoolId"]], eu_summary):
            stats["programs"] += 1
            if tuition_pending:
                stats["tuitionPending"] += 1
            elif CURRENCY_AMOUNT.search(tuition):
                stats["tuitionTextPresent"] += 1
            if fee_verify:
                stats["applicationFeeVerify"] += 1
            if budget_missing:
                stats["totalBudgetMissing"] += 1
            if not living_present:
                stats["livingMissing"] += 1
            else:
                stats["livingTextPresent"] += 1

    lines = [
        "# 数据缺失 Checklist（费用、预算、生活配套与亚太详版）",
        "",
        "> 本清单只统计当前仓库的原始 JSON/CSV，不联网补采，也不把“尚未解析”当作“官网未公布”。完成一所学校的补采或核验后，再勾选对应项目。",
        "",
        "## 汇总",
        "",
        "| 检查项 | 当前缺口 | 下一步 |",
        "| --- | ---: | --- |",
        f"| 亚太详版证据 | 缺失 **{asia_summary['detailsMissing']}/{asia_summary['paths']}** 条路径 | 按学校补齐年度要求、费用、课程和结果证据 |",
        f"| 亚太学费金额文本 | **{asia_summary['feeMissing']}/{asia_summary['paths']}** 条无金额文本；另有 **{asia_summary['feePending']}** 条已有金额但待批/待核 | 无金额文本的补采，待批的核验当届正式公告 |",
        f"| 亚太生活/住宿 | **{asia_summary['livingMissing']}/{asia_summary['paths']}** 条无详版信息 | 补采官方生活成本、住宿和医疗保险口径 |",
        f"| 北美当届费用 | **{na_summary['currentFeeVerify']}/{na_summary['programs']}** 条带未公布/待核标记 | 原文已有，先核验当届费用，不需要重新采集全部记录 |",
        f"| 北美生活/住宿 | **{na_summary['livingMissing']}/{na_summary['programs']}** 条原文未提及 | 补采官方生活/住宿信息 |",
        f"| 欧洲学费 | **{eu_summary['tuitionPending']}/{eu_summary['programs']}** 条待核 | 核验当届官方学费 |",
        f"| 欧洲申请费 | **{eu_summary['applicationFeeVerify']}/{eu_summary['programs']}** 条待核 | 核验当届申请费及豁免 |",
        f"| 欧洲总预算 | **{eu_summary['totalBudgetMissing']}/{eu_summary['programs']}** 条无结构化预算估算 | 先补官方原币费用，再按明确口径估算 |",
        f"| 欧洲生活/住宿 | **{eu_summary['livingMissing']}/{eu_summary['programs']}** 条无可用生活文本 | 补采官方生活/住宿信息 |",
        "",
        "## 亚太：按学校补采与核验",
        "",
    ]
    region_order = {"大陆": 0, "香港": 1, "新加坡": 2, "澳洲": 3, "待确认": 4}
    for school in sorted(
        asia_schools,
        key=lambda item: (
            region_order.get(school_regions.get(item, "待确认"), 9),
            -asia_schools[item]["detailsMissing"],
            school_names.get(item, item),
        ),
    ):
        stats = asia_schools[school]
        region = school_regions.get(school, "待确认")
        lines.append(
            f"- [ ] **{region}｜{school_names.get(school, school)}**（{school}）："
            f"详版缺失 {stats['detailsMissing']}/{stats['paths']}；"
            f"学费无金额文本 {stats['feeMissing']}/{stats['paths']}；"
            f"已有金额但待批/待核 {stats['feePending']}；"
            f"生活/住宿缺失 {stats['livingMissing']}/{stats['paths']}。"
        )

    enrichment_path = root / "data/north-america/cost_enrichment.json"
    enrichment_completed = completed_north_america_schools(
        na_schools,
        read_json(enrichment_path) if enrichment_path.exists() else [],
    )

    lines.extend([
        "",
        "## 北美：核验当届费用并补生活信息",
        "",
        "下列 `[x]` 表示每个原始缺口项目均已留下本轮官方页面核验或补采证据。原始记录仍保留历史费率、待批和未公开状态；生活/住宿指引不等于项目专项预算。",
        "",
    ])
    for school_id in sorted(na_schools, key=lambda item: (-na_schools[item]["currentFeeVerify"], na_names.get(item, item))):
        stats = na_schools[school_id]
        if not stats["currentFeeVerify"] and not stats["livingMissing"]:
            continue
        checked = school_id in enrichment_completed
        lines.append(
            f"- {'[x]' if checked else '[ ]'} **北美｜{na_names.get(school_id, school_id)}**："
            f"当届费用需核验 {stats['currentFeeVerify']}/{stats['programs']}；"
            f"生活/住宿原文缺失 {stats['livingMissing']}/{stats['programs']}。"
            + ("（本轮已核验/补充）" if checked else "")
        )

    lines.extend(["", "## 欧洲：核验费用与预算口径", ""])
    for school_id in sorted(eu_schools, key=lambda item: (-eu_schools[item]["tuitionPending"], eu_names.get(item, item))):
        stats = eu_schools[school_id]
        if not any(stats[key] for key in ("tuitionPending", "applicationFeeVerify", "totalBudgetMissing", "livingMissing")):
            continue
        lines.append(
            f"- [ ] **欧洲｜{eu_names.get(school_id, school_id)}**："
            f"学费待核 {stats['tuitionPending']}/{stats['programs']}；"
            f"申请费待核 {stats['applicationFeeVerify']}/{stats['programs']}；"
            f"总预算缺失 {stats['totalBudgetMissing']}/{stats['programs']}；"
            f"生活/住宿缺失 {stats['livingMissing']}/{stats['programs']}。"
        )

    if cost_coverage:
        by_dataset = cost_coverage["byDataset"]
        na_costs = by_dataset["north-america"]
        eu_costs = by_dataset["europe"]
        asia_costs = by_dataset["asia-oceania"]
        lines.extend(
            [
                "",
                "## 已有原文，不是缺失（已完成本轮结构化解析）",
                "",
                f"- [x] 北美 {na_summary['feeTextPresent']} 条项目费用原文已处理：生成 {na_costs['rows']} 条费用记录，{na_costs['numeric']} 条含数值、{na_costs['textOnly']} 条仅文本/待核。",
                f"- [x] 北美 {na_summary['livingTextPresent']} 条含生活/住宿信息的原文已纳入同一解析流程，按生活、住宿、保险等类型保留。",
                f"- [x] 欧洲 {eu_summary['tuitionTextPresent']} 条明确金额文本及现有预算字段已处理：生成 {eu_costs['rows']} 条费用记录，{eu_costs['numeric']} 条含数值、{eu_costs['textOnly']} 条仅文本/待核。",
                f"- [x] 亚太 {asia_summary['feeTextPresent']} 条学费文本已处理：生成 {asia_costs['numeric']} 条路径级数值记录，其中 {cost_coverage['pendingNumeric']} 条仍待批/待核。",
                "",
            ]
        )
    else:
        lines.extend(
            [
                "",
                "## 已有原文，不是缺失（后续结构化解析）",
                "",
                f"- [ ] 北美 {na_summary['feeTextPresent']} 条项目费用原文：保留原币、周期、学年、适用人群和估算状态后解析。",
                f"- [ ] 北美 {na_summary['livingTextPresent']} 条含生活/住宿信息的原文：拆分为生活、住宿、保险等费用类型。",
                f"- [ ] 欧洲 {eu_summary['tuitionTextPresent']} 条已带明确币种金额的学费文本，以及现有总预算字段：校验后结构化。",
                f"- [ ] 亚太 {asia_summary['feeTextPresent']} 条已有币种金额的学费文本：按原路径关联，不跨路径套用。",
                "",
            ]
        )
    lines.extend(
        [
            "## 完成口径",
            "",
            "- 有金额但标注“拟定、待批、待最终审批”的记录仍需核验，不能视为当届正式费用。",
            "- 生活/住宿缺失表示当前原始详版未记录，不推断官网一定未公布。",
            "- 已有原文但无法可靠提取数值的，保留原文和状态，不重复补采或强行猜值。",
            "- 每个补采结论必须带官方 URL、适用年度、申请路径、查阅日和原文口径。",
            "- 自动提取的金额在未逐条人工复核前标为 `pending_verification`；人工核对的金额保留学年、适用人群、估算和待批状态。",
            "",
        ]
    )
    summary = {
        "asia": dict(asia_summary),
        "asiaRegions": {region: dict(stats) for region, stats in asia_regions.items()},
        "northAmerica": dict(na_summary),
        "europe": dict(eu_summary),
    }
    return "\n".join(lines), summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/data/missing-data-checklist.md")
    parser.add_argument("--unified-input", type=Path)
    args = parser.parse_args()
    cost_coverage = None
    if args.unified_input:
        cost_coverage = read_json(args.unified_input)["summary"]["costCoverage"]
    markdown, summary = build_checklist(args.root, cost_coverage)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(markdown, encoding="utf-8")
    print(json.dumps({"output": str(args.output), "summary": summary}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
