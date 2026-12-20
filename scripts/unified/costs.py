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
    ("other", ("国际生费", "国际学生费", "学期杂费", "杂费", "注册费")),
    ("tuition", ("学费", "费率", "tuition")),
]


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
    window_start = max(0, start - 50)
    before = clause[window_start:start]
    after = clause[end:end + 16]
    matches = []
    for cost_type, keywords in COST_KEYWORDS:
        for keyword in keywords:
            lower_keyword = keyword.lower()
            for region, offset, side in ((before, window_start, 0), (after, end, 1)):
                lower_region = region.lower()
                position = lower_region.find(lower_keyword)
                while position >= 0:
                    keyword_start = offset + position
                    keyword_end = keyword_start + len(keyword)
                    gap = start - keyword_end if side == 0 else keyword_start - end
                    matches.append((gap, side, keyword_start, cost_type, keyword))
                    position = lower_region.find(lower_keyword, position + 1)
    if not matches:
        return default_type, default_type
    _, _, _, cost_type, label = min(matches)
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


def academic_year_for(clause: str, full_text: str, default: str | None):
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
            year = academic_year_for(clause, text, academic_year)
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
        rows.append(
            {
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
        )

    has_any_amount = any(AMOUNT_RE.search(clause) for clause in clauses)
    if not has_any_amount:
        add_row(text)
        return rows
    for clause_index, clause in enumerate(clauses):
        matches = list(AMOUNT_RE.finditer(clause))
        if matches:
            for match_index, match in enumerate(matches):
                add_row(clause, match, clause_index, match_index)
        elif has_pending(clause) or "未公布" in clause or "未公开" in clause:
            add_row(clause, clause_index=clause_index)
    return rows


def has_pending(text: str):
    return any(marker in text for marker in ("待批", "待最终审批", "待核", "待确认", "未确认"))
