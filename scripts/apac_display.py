"""APAC display boundaries shared by the two web data builders."""

LABELS = {"national_exam": "统考", "recommendation_exemption": "推免"}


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
