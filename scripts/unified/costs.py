from __future__ import annotations

import re

from .common import stable_id, value_status


CURRENCY_CODES = {
    "USD", "CAD", "CNY", "RMB", "HKD", "SGD", "AUD", "EUR", "GBP", "CHF",
    "SEK", "NOK", "DKK", "JPY", "KRW",
}
CURRENCY_ALIASES = {
    "RMB": "CNY", "US$": "USD", "C$": "CAD", "HK$": "HKD", "S$": "SGD",
    "A$": "AUD", "€": "EUR", "£": "GBP", "¥": "CNY", "￥": "CNY", "人民币": "CNY", "$": "USD",
}
CURRENCY_PATTERN = r"USD|CAD|CNY|RMB|HKD|SGD|AUD|EUR|GBP|CHF|SEK|NOK|DKK|JPY|KRW|US\$|C\$|HK\$|S\$|A\$|人民币|€|£|¥|￥|\$"
NUMBER_PATTERN = r"\d[\d,]*(?:\.\d+)?"
AMOUNT_RE = re.compile(
    rf"(?P<currency>{CURRENCY_PATTERN})\s*(?P<first>{NUMBER_PATTERN})"
    rf"(?:\s*[–—-]\s*(?:(?P<second_currency>{CURRENCY_PATTERN})\s*)?(?P<second>{NUMBER_PATTERN}))?",
    re.IGNORECASE,
)
YEAR_RE = re.compile(r"(?<!\d)20\d{2}(?:\s*[–—/-]\s*(?:20)?\d{2})?(?!\s*[-–—/]\s*\d{2})")
FULL_DATE_RE = re.compile(r"20\d{2}-\d{2}-\d{2}")
COST_KEYWORDS = [
    ("health_insurance", ("健康保险", "医疗保险", "保险")),
    ("application_fee", ("申请费", "application fee")),
    ("housing", ("住宿", "住房", "accommodation")),
    ("living", ("生活", "living")),
    ("deposit", ("留位费", "押金", "deposit")),
    ("other", ("国际生费", "国际学生费", "学期杂费", "注册费", "学生会", "附加费", "student levy", "student contribution", "slc")),
    ("tuition", ("学费", "费率", "tuition")),
]
SUMMARY_LINE_RE = re.compile(r"原币(?:申请费|学费|费用)")
DISTINCT_STAGE_RE = re.compile(
    r"第[一二三四五12345](?:阶段|轮|批|学期|年)|round\s*\d+|stage\s*\d+|\bM[12]\b|"
    r"材料审核(?:阶段)?|初审(?:阶段)?|复审(?:阶段)?|面试(?:阶段)?|笔试(?:阶段)?|审核(?:阶段)?|"
    r"评估(?:阶段)?|网申(?:阶段)?|提交(?:阶段)?|补交(?:阶段)?|review|interview|"
    r"单一方向|两个方向|本地生|本地学生|国际生|国际学生|非欧盟|海外本科|认可高校",
    re.IGNORECASE,
)


def normalize_currency(value: str | None, default: str | None = None):
    if value == "$" and default in {"USD", "CAD"}:
        return default
    if value:
        upper = value.upper()
        if upper in CURRENCY_CODES:
            return CURRENCY_ALIASES.get(upper, upper)
        if value in CURRENCY_ALIASES:
            return CURRENCY_ALIASES[value]
        if upper in CURRENCY_ALIASES:
            return CURRENCY_ALIASES[upper]
    if default and re.fullmatch(r"[A-Z]{3}", default) and default in CURRENCY_CODES:
        return default
    return None


def cost_type_for(clause: str, start: int, end: int, default_type: str):
    post = re.match(r"\s*(?:/|／)?\s*(学期杂费|杂费|(?:入学)?注册费)", clause[end:])
    if post:
        return "other", post.group(1)
    prefix = re.sub(r"学生活动", "学生XX", clause[max(0, start - 50):start])
    matches = []
    for cost_type, keywords in COST_KEYWORDS:
        for keyword in keywords:
            if keyword.isascii() and keyword.isalpha() and len(keyword) <= 4:
                found = list(re.finditer(rf"\b{re.escape(keyword)}\b", prefix, re.IGNORECASE))
                position = found[-1].start() if found else -1
            else:
                position = prefix.lower().rfind(keyword.lower())
            if position >= 0:
                matches.append((position, cost_type, keyword))
    if not matches:
        return default_type, default_type
    _, cost_type, label = max(matches, key=lambda item: item[0])
    return cost_type, label


def applicant_group_for(clause: str, start: int):
    prefix = clause[max(0, start - 55):start]
    markers = []
    for group, keywords in {
        "international": ("国际学生", "国际生", "非欧盟", "海外本科"),
        "local": ("本地学生", "本地生"),
        "domestic": ("国内学生", "本国学生", "domestic"),
    }.items():
        for keyword in keywords:
            position = prefix.lower().rfind(keyword.lower())
            if position >= 0:
                markers.append((position, group))
    return max(markers, key=lambda item: item[0])[1] if markers else None


def period_for(clause: str, start: int, end: int, cost_type: str):
    matches = list(AMOUNT_RE.finditer(clause))
    previous_end = max((match.end() for match in matches if match.end() <= start), default=0)
    next_start = min((match.start() for match in matches if match.start() >= end), default=len(clause))
    after = clause[end:min(next_start, end + 18)]
    before = clause[max(previous_end, start - 24):start]
    combined = before + after
    if re.search(r"(?:/|／)\s*(?:项目|全程)|每项目|项目总|全程学费|总学费|两年四学期学费|(?:两|三|四)学期(?:总)?学费", combined):
        return "total"
    if re.search(r"(?:/|／)\s*学期|每学期", after):
        return "term"
    if re.search(r"(?:/|／)\s*(?:年|学年)|每年|每学年|第[一二12]年", combined):
        return "year"
    if re.search(r"(?:/|／)\s*学期|每学期", combined):
        return "term"
    if re.search(r"(?:/|／)\s*月|每月", combined):
        return "month"
    if re.search(r"(?:/|／)\s*学分|每学分", combined):
        return "credit"
    if re.search(r"(?:/|／)\s*(?:门课|课程)|每门课|每门课程", combined):
        return "course"
    if cost_type == "application_fee" or re.search(r"(?:/|／)\s*(?:申请|人)|一次性|不可退|不退", combined):
        return "one_off"
    return "unknown"


def academic_year_for(clause: str, full_text: str, default: str | None, start: int | None = None):
    if start is not None:
        local_start = max(
            clause.rfind(sep, 0, start) + 1
            for sep in ("，", ",", "、", "\n")
        )
        local_year = YEAR_RE.search(clause[local_start:start])
        if local_year:
            return local_year.group().replace(" ", "")
    match = YEAR_RE.search(clause)
    if match:
        return match.group().replace(" ", "")
    full_years = {item.group().replace(" ", "") for item in YEAR_RE.finditer(full_text)}
    if full_years:
        if default and default.replace(" ", "") in full_years:
            return default
        return None
    if FULL_DATE_RE.search(full_text):
        return None
    return default


def parse_cost_text(
    text: str,
    source_record_id: str,
    intake_id: str,
    route_id: str | None = None,
    default_currency: str | None = None,
    default_type: str = "tuition",
    academic_year: str | None = None,
    id_prefix: str | None = None,
    fx: dict | None = None,
):
    text = (text or "").strip()
    id_prefix = id_prefix or f"{source_record_id}:{route_id or intake_id}:{default_type}"
    clauses = [item.strip() for item in re.split(r"[；;。]", text) if item.strip()] or [text]
    rows = []
    counter = 0

    def add_row(clause, match=None, clause_index=0, match_index=0):
        nonlocal counter
        if match:
            currency = normalize_currency(match.group("currency"), default_currency)
            first = float(match.group("first").replace(",", ""))
            second = match.group("second")
            amount_max = float(second.replace(",", "")) if second else None
            second_currency = normalize_currency(match.group("second_currency"), default_currency)
            mixed_currency = bool(
                second and second_currency and currency and second_currency != currency
            )
            if mixed_currency:
                first = None
                amount_max = None
                currency = None
            cost_type, label = cost_type_for(clause, match.start(), match.end(), default_type)
            applicant_group = applicant_group_for(clause, match.start())
            period = period_for(clause, match.start(), match.end(), cost_type)
            status = "pending_verification" if mixed_currency or has_pending(clause) else "published"
            is_estimate = bool(re.search(r"估算|约|预计|参考|estimated?", clause, re.IGNORECASE))
            original_text = clause
            year = academic_year_for(clause, text, academic_year, match.start())
        else:
            currency = normalize_currency(None, default_currency)
            first = None
            amount_max = None
            cost_type = default_type
            label = default_type
            applicant_group = None
            period = "one_off" if default_type == "application_fee" else "unknown"
            status = value_status(clause or text)
            is_estimate = False
            original_text = clause or text
            year = academic_year_for(clause, text, academic_year)
        suffix = "" if counter == 0 else f":{counter}"
        counter += 1
        row = {
            "id": stable_id("cost", f"{id_prefix}{suffix}"),
            "intakeId": intake_id,
            "routeId": route_id,
            "costType": cost_type,
            "amountMin": first,
            "amountMax": amount_max,
            "currency": currency,
            "period": period,
            "academicYear": year,
            "isEstimate": is_estimate,
            "originalText": original_text,
            "fx": fx if counter == 1 else None,
            "sourceRecordIds": [source_record_id],
            "applicantGroup": applicant_group,
            "amountStatus": status,
            "label": label,
        }
        rows.append(row)
        return row

    has_any_amount = any(AMOUNT_RE.search(clause) for clause in clauses)
    if not has_any_amount:
        add_row(text)
        return rows
    for clause_index, clause in enumerate(clauses):
        matches = list(AMOUNT_RE.finditer(clause))
        if matches:
            clause_start = len(rows)
            entries = []
            for match_index, match in enumerate(matches):
                row = add_row(clause, match, clause_index, match_index)
                entries.append((row, match))
            deduped = _dedupe_equivalent_clause_entries(clause, entries)
            if len(deduped) != len(entries):
                rows[clause_start:] = deduped
        elif has_pending(clause) or "未公布" in clause or "未公开" in clause:
            add_row(clause, clause_index=clause_index)
    return rows


def _line_span_for(text: str, pos: int) -> tuple[int, int]:
    line_start = text.rfind("\n", 0, pos) + 1
    line_end = text.find("\n", pos)
    return line_start, len(text) if line_end < 0 else line_end


def _local_segment_label(line: str, rel_start: int, rel_end: int) -> set[str]:
    window = line[max(0, rel_start - 20):min(len(line), rel_end + 12)]
    return {m.group().lower() for m in DISTINCT_STAGE_RE.finditer(window)}


def _is_equivalent_restatement(clause: str, left_entry, right_entry) -> bool:
    left_row, left_match = left_entry
    right_row, right_match = right_entry
    if left_row["amountMin"] is None or right_row["amountMin"] is None:
        return False
    if (
        left_row["costType"] != right_row["costType"]
        or left_row["currency"] != right_row["currency"]
        or left_row["amountMin"] != right_row["amountMin"]
        or left_row["amountMax"] != right_row["amountMax"]
        or left_row["period"] != right_row["period"]
        or left_row["academicYear"] != right_row["academicYear"]
    ):
        return False
    if (
        left_row["applicantGroup"] is not None
        and right_row["applicantGroup"] is not None
        and left_row["applicantGroup"] != right_row["applicantGroup"]
    ):
        return False
    left_span = _line_span_for(clause, left_match.start())
    right_span = _line_span_for(clause, right_match.start())
    if left_span == right_span:
        return False
    left_line = clause[left_span[0]:left_span[1]]
    right_line = clause[right_span[0]:right_span[1]]
    # Check distinct stage / applicability markers BEFORE summary-line matching
    # so different stages (e.g. stage 1 vs stage 2, document review vs interview)
    # are never collapsed even when one line carries an "原币申请费" note.
    left_stages = _local_segment_label(left_line, left_match.start() - left_span[0], left_match.end() - left_span[0])
    right_stages = _local_segment_label(right_line, right_match.start() - right_span[0], right_match.end() - right_span[0])
    if left_stages and right_stages and left_stages != right_stages:
        return False
    left_is_summary = bool(SUMMARY_LINE_RE.search(left_line))
    right_is_summary = bool(SUMMARY_LINE_RE.search(right_line))
    if (left_is_summary and right_is_summary) or (left_stages != right_stages and not (left_is_summary or right_is_summary)):
        return False
    if left_is_summary or right_is_summary:
        return True
    left_token = (left_match.group("currency") or "").strip().upper()
    right_token = (right_match.group("currency") or "").strip().upper()
    return left_token != right_token


def _dedupe_equivalent_clause_entries(clause: str, entries: list[tuple[dict, re.Match]]) -> list[dict]:
    kept_entries: list[tuple[dict, re.Match]] = []
    for entry in entries:
        row, match = entry
        merged = False
        for index, existing_entry in enumerate(kept_entries):
            existing_row, _ = existing_entry
            if _is_equivalent_restatement(clause, existing_entry, entry):
                existing_is_summary = bool(SUMMARY_LINE_RE.search(clause[slice(*_line_span_for(clause, existing_entry[1].start()))]))
                row_is_summary = bool(SUMMARY_LINE_RE.search(clause[slice(*_line_span_for(clause, match.start()))]))
                primary_row, secondary_row = (row, existing_row) if existing_is_summary and not row_is_summary else (existing_row, row)
                primary_entry = (primary_row, match if primary_row is row else existing_entry[1])
                if primary_row["applicantGroup"] is None and secondary_row["applicantGroup"] is not None:
                    primary_row["applicantGroup"] = secondary_row["applicantGroup"]
                if secondary_row["isEstimate"]:
                    primary_row["isEstimate"] = True
                if secondary_row["amountStatus"] == "pending_verification":
                    primary_row["amountStatus"] = "pending_verification"
                if primary_row["fx"] is None and secondary_row["fx"] is not None:
                    primary_row["fx"] = secondary_row["fx"]
                kept_entries[index] = primary_entry
                merged = True
                break
        if not merged:
            kept_entries.append(entry)
    return [row for row, _ in kept_entries]


def has_pending(text: str):
    return any(marker in text for marker in ("待批", "待最终审批", "待核", "待确认", "未确认"))
