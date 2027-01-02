"""APAC display boundaries shared by the two web data builders."""

import re

LABELS = {"national_exam": "统考", "recommendation_exemption": "推免"}


def teaching_language(field: str, description: str) -> str:
    """Only project-wide statements count, not test waivers or individual tracks."""
    if field and field.strip():
        parts = {s.strip() for s in re.split(r"[；;]", field) if s.strip()}
        if re.search("中文|汉语", field) and re.search("英语|英文", field):
            return "待核"
        if len(parts) == 1:
            return parts.pop()
        aliases = {"英语": "英语", "英文": "英语", "中文": "中文", "汉语": "中文"}
        values = set()
        for part in parts:
            m = re.fullmatch(r"全?(中文|汉语|英文|英语)(?:授课|教学)?", part)
            if not m:
                return "待核"
            values.add(aliases[m[1]])
        return values.pop() if len(values) == 1 else "待核"
    languages = set()
    for clause in re.split(r"[，,；;。\n]", description or ""):
        match = re.fullmatch(r"(?:本项目|该项目|课程)?(?:采用|使用)?全?(英语|英文|中文|汉语)(?:授课|教学)", clause.strip())
        if match:
            languages.add("英语" if match[1] in ("英语", "英文") else "中文")
    return languages.pop() if len(languages) == 1 else "待核"


def scoped_path(path):
    return "推免" in path


def route_sections(routes):
    sections = []
    for route in routes:
        details = route["details"]
        label = LABELS.get(route["routeType"], details["originalPath"])
        lines = []
        for block in details["evidenceFields"]:
            scope = block.get("_scope", "")
            for category, value in block.items():
                if category.startswith("_") or category in {"学费", "住宿", "医保", "生活费"}:
                    continue
                lines.append(f"{scope} · {category}　{value}")
        lines.extend(route.get("eventLines", []))
        sections.append({"label": label, "lines": list(dict.fromkeys(lines))})
    return sorted(sections, key=lambda section: section["label"])


def unit_quote(text):
    """No numeric project budget for per-unit prices or unconfirmed totals."""
    return {"minWan": None, "maxWan": None, "display": text or "待核",
            "note": "项目总额待核，不用于总预算比较" if text else ""}


def apac_costs(costs):
    tuition = [c for c in costs if c["costType"] == "tuition"]
    totals = [c for c in tuition if c["period"] == "total"]
    quotes = {c["originalText"] for c in totals or tuition}
    if len(quotes) > 1:
        return [], unit_quote("多种收费口径，须按路径核对")
    if totals and all(c["amountStatus"] == "published" for c in totals):
        return totals, None
    return [], unit_quote(next(iter(quotes), ""))
