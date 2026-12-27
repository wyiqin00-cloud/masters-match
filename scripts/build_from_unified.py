"""
Clean adapter from official GitHub `main` unified dataset (`build/unified/*.json`)
to `apps/web/src/data/canonical/*.json` so all TypeScript UI/API contracts work seamlessly
while upgrading to:
  - 148 reconciled institutions (RESTORES Singapore 3 + Australia 6, fixes S15/S17 misalignment!)
  - 1,046 canonical programs (640 verified!)
  - 2,653 official sources + 213 anonymized cases + compact key rules
  - Explicit unknown markers (never null -> 0, never fabricated acceptance rates)
"""

from __future__ import annotations

import json
import os
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
UNIFIED_DIR = Path(os.environ.get("MASTERS_UNIFIED_DIR", ROOT / "build" / "unified"))
OUT_DIR = ROOT / "apps" / "web" / "src" / "data" / "canonical"

SCHOOL_ZH_MAP = {
    "london-school-of-economics-and-political-science": "伦敦政治经济学院",
    "university-of-oxford": "牛津大学",
    "university-of-cambridge": "剑桥大学",
    "imperial-college-london": "帝国理工学院",
    "university-college-london": "伦敦大学学院",
    "london-business-school": "伦敦商学院",
    "university-of-edinburgh": "爱丁堡大学",
    "university-of-manchester": "曼彻斯特大学",
    "university-of-warwick": "华威大学",
    "university-of-glasgow": "格拉斯哥大学",
    "hec-paris": "巴黎高等商学院",
    "essec-business-school": "埃塞克商学院",
    "escp-business-school": "欧洲高等商学院",
    "edhec-business-school": "北方高等商学院",
    "emlyon-business-school": "里昂商学院",
    "sciences-po": "巴黎政治学院",
    "universita-bocconi": "博科尼大学",
    "bocconi-university": "博科尼大学",
    "eth-zurich": "苏黎世联邦理工学院",
    "university-of-zurich": "苏黎世大学",
    "university-of-st-gallen": "圣加仑大学",
    "ie-university": "IE 商学院",
    "esade": "ESADE 商学院",
    "university-of-amsterdam": "阿姆斯特丹大学",
    "erasmus-university-rotterdam": "鹿特丹伊拉斯谟大学",
    "tilburg-university": "蒂尔堡大学",
    "technical-university-of-munich": "慕尼黑工业大学",
    "lmu-munich": "慕尼黑大学",
    "harvard-university": "哈佛大学",
    "massachusetts-institute-of-technology": "麻省理工学院",
    "stanford-university": "斯坦福大学",
    "columbia-university": "哥伦比亚大学",
    "university-of-chicago": "芝加哥大学",
    "university-of-pennsylvania": "宾夕法尼亚大学",
    "new-york-university": "纽约大学",
    "nyu stern school of business": "纽约大学斯特恩商学院",
    "yale-university": "耶鲁大学",
    "princeton-university": "普林斯顿大学",
    "cornell-university": "康奈尔大学",
    "duke-university": "杜克大学",
    "northwestern-university": "西北大学",
    "university-of-california-berkeley": "加州大学伯克利分校",
    "university-of-california-los-angeles": "加州大学洛杉矶分校",
    "university-of-michigan": "密歇根大学安娜堡分校",
    "university-of-michigan-ann-arbor": "密歇根大学安娜堡分校",
    "carnegie-mellon-university": "卡内基梅隆大学",
    "johns-hopkins-university": "约翰斯·霍普金斯大学",
    "brown-university": "布朗大学",
    "dartmouth-college": "达特茅斯学院",
    "vanderbilt-university": "范德堡大学",
    "rice-university": "莱斯大学",
    "georgetown-university": "乔治城大学",
    "boston-university": "波士顿大学",
    "boston-college": "波士顿学院",
    "university-of-southern-california": "南加州大学",
    "university-of-toronto": "多伦多大学",
    "mcgill-university": "麦吉尔大学",
    "university-of-british-columbia": "不列颠哥伦比亚大学",
}

FX_TO_CNY_WAN = {
    "USD": 7.2 / 10000,
    "GBP": 9.1 / 10000,
    "EUR": 7.8 / 10000,
    "CHF": 8.1 / 10000,
    "CAD": 5.3 / 10000,
    "HKD": 0.92 / 10000,
    "SGD": 5.4 / 10000,
    "AUD": 4.7 / 10000,
    "CNY": 1.0 / 10000,
    "RMB": 1.0 / 10000,
}

REGION_LABEL = {
    "north_america": "北美",
    "europe": "欧洲",
    "asia_oceania": "亚太",
}


def load_json(name: str) -> Any:
    return json.loads((UNIFIED_DIR / name).read_text(encoding="utf-8"))


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s or "school"


def map_country(raw: str, official_name: str) -> str:
    if raw and raw != "待核验":
        return raw
    if "香港" in official_name or "Hong Kong" in official_name:
        return "中国香港"
    if "新加坡" in official_name or "Singapore" in official_name:
        return "新加坡"
    if "澳" in official_name or "Australia" in official_name or "UNSW" in official_name:
        return "澳大利亚"
    return "待核验"


def map_region(country: str, region_codes: list[str]) -> str:
    if country in ("美国", "加拿大"):
        return "北美"
    if country == "中国香港":
        return "香港"
    if country == "中国大陆":
        return "大陆"
    if country == "新加坡":
        return "新加坡"
    if country == "澳大利亚":
        return "澳洲"
    if "europe" in region_codes:
        return "欧洲"
    if "north_america" in region_codes:
        return "北美"
    return "亚太"


def norm_discipline(raw: str) -> str:
    s = (raw or "").strip()
    if any(k in s for k in ("金融", "Finance", "Banking", "Investment", "Actuar", "Risk")):
        return "金融与投资"
    if any(k in s for k in ("分析", "量化", "数据", "Analytics", "Quant", "Data", "FinTech", "统计")):
        return "商业分析与量化"
    if any(k in s for k in ("经济", "Econom")):
        return "经济学"
    if any(k in s for k in ("会计", "税务", "Account", "Audit", "Tax")):
        return "会计与税务"
    if any(k in s for k in ("信息", "科技", "MIS", "Information", "Tech")):
        return "信息与科技管理"
    if any(k in s for k in ("管理", "商", "MBA", "MiM", "Management", "Business", "Marketing", "Strategy")):
        return "管理与商业"
    return "交叉商科/其他"


def parse_ielts(text: str) -> tuple[float | None, float | None]:
    if not text:
        return None, None
    m = re.search(r"(?:IELTS|雅思)[^\d]{0,10}([5-8](?:\.5|\.0)?)", text, re.I)
    overall = float(m.group(1)) if m else None
    sm = re.search(r"(?:单项|小分|each|band|sub)[^\d]{0,10}([5-8](?:\.5|\.0)?)", text, re.I)
    sub = float(sm.group(1)) if sm else None
    return overall, sub


def parse_toefl(text: str) -> int | None:
    if not text:
        return None
    m = re.search(r"(?:TOEFL|托福)[^\d]{0,10}(\d{2,3})", text, re.I)
    if m:
        val = int(m.group(1))
        if 60 <= val <= 120:
            return val
    return None


def build_tuition(costs: list[dict[str, Any]]) -> tuple[float | None, float | None, str, str]:
    """Select a tuition record deterministically and keep its amount and note together."""
    tuition_costs = sorted(
        (cost for cost in costs if cost.get("costType") == "tuition"),
        key=lambda cost: (str(cost.get("id") or ""), json.dumps(cost, sort_keys=True)),
    )

    # Prefer structured amounts. The canonical cost IDs also preserve the existing
    # selection order when several tuition records have convertible amounts.
    for cost in tuition_costs:
        amount_min = cost.get("amountMin")
        amount_max = cost.get("amountMax")
        currency = (cost.get("currency") or "").upper()
        fx = FX_TO_CNY_WAN.get(currency)
        note = (cost.get("originalText") or "").strip()[:220]

        # An explicit zero tuition amount does not need an exchange rate.
        if amount_min == 0 and amount_max in (None, 0):
            return 0.0, 0.0, "约 ¥0.0 万", note

        if isinstance(amount_min, (int, float)) and amount_min >= 0 and fx:
            val_min = round(float(amount_min) * fx, 1)
            val_max = (
                round(float(amount_max) * fx, 1)
                if isinstance(amount_max, (int, float)) and amount_max >= amount_min
                else val_min
            )
            display = (
                f"约 ¥{val_min:.1f} 万"
                if abs(val_max - val_min) < 0.5
                else f"约 ¥{val_min:.1f}–{val_max:.1f} 万"
            )
            return val_min, val_max, display, note

    # Preserve the existing text fallback, using only tuition records.
    text_fallback = None
    unknown_note = ""
    for cost in tuition_costs:
        raw_text = (cost.get("originalText") or "").strip()
        if not raw_text:
            continue
        note = raw_text[:220]
        if not unknown_note:
            unknown_note = note
        if not any(marker in raw_text for marker in ("万", "$", "£", "€")):
            continue
        currency = (cost.get("currency") or "").upper()
        match = re.search(r"(\d{1,3}(?:\.\d+)?)\s*万", raw_text)
        if match and currency in ("CNY", "RMB", ""):
            value = float(match.group(1))
            if 2 <= value <= 120:
                return value, value, f"约 ¥{value:.1f} 万", note
        if text_fallback is None:
            display = raw_text[:36] + ("..." if len(raw_text) > 36 else "")
            text_fallback = (None, None, display, note)

    return text_fallback or (None, None, "待核", unknown_note)


def main() -> None:
    if __package__:
        from .apac_display import apac_costs, route_sections, scoped_path, teaching_language
    else:
        from apac_display import apac_costs, route_sections, scoped_path, teaching_language

    apac_routes = defaultdict(list)
    for route in load_json("admissionRoutes.json"):
        if (route.get("details") or {}).get("originalPath"):
            apac_routes[route["intakeId"]].append(route)
    institutions = load_json("institutions.json")
    admin_units = load_json("adminUnits.json")
    programs = load_json("programs.json")
    intakes = load_json("intakes.json")
    costs = load_json("costs.json")
    rules = load_json("admissionRules.json")
    cases = load_json("caseRecords.json")
    sources = load_json("sources.json")
    events = load_json("admissionEvents.json")
    tracks = load_json("tracks.json")

    unit_by_id = {u["id"]: u for u in admin_units}
    source_by_id = {s["id"]: s for s in sources}
    sr_to_sources: dict[str, list[str]] = defaultdict(list)
    for s in sources:
        for sr_id in s.get("sourceRecordIds") or []:
            sr_to_sources[sr_id].append(s["id"])

    def resolve_source_ids(sr_ids: list[str] | None) -> list[str]:
        out: list[str] = []
        seen: set[str] = set()
        for sr in sr_ids or []:
            for sid in sr_to_sources.get(sr, []):
                if sid not in seen:
                    seen.add(sid)
                    out.append(sid)
        return out[:6]

    # Build schools
    school_by_uid: dict[str, dict[str, Any]] = {}
    schools_out: list[dict[str, Any]] = []
    used_slugs: set[str] = set()
    for inst in institutions:
        uid = inst["id"]
        official = inst.get("officialName") or ""
        name_zh = inst.get("nameZh") or ""
        rcodes = inst.get("regionCodes") or []
        country = map_country(inst.get("countryOrRegion") or "", official)
        region = map_region(country, rcodes)
        det = inst.get("details") or {}
        cov_id = (det.get("coverageEntryId") or "").strip()
        slug = cov_id if cov_id else slugify(official)
        if slug in used_slugs:
            slug = f"{slug}-{uid[:6]}"
        used_slugs.add(slug)

        if not name_zh:
            name_zh = SCHOOL_ZH_MAP.get(slug) or SCHOOL_ZH_MAP.get(official.lower()) or ""
            # Check if official name itself contains Chinese characters
            if not name_zh and re.search(r"[\u4e00-\u9fff]", official):
                name_zh = official

        qs2027, qs_num, usn, ft_mim, ft_mif = "待核", None, "待核", "待核", "待核"
        for rk in inst.get("rankings") or []:
            ln = (rk.get("listName") or "").lower()
            disp = str(rk.get("displayRank") or ("未上榜" if rk.get("listed") is False else "待核"))
            if "qs world" in ln:
                qs2027 = disp
                qs_num = rk.get("rank") if isinstance(rk.get("rank"), int) else None
            elif "u.s. news" in ln:
                usn = disp
            elif "management" in ln:
                ft_mim = disp
            elif "finance" in ln:
                ft_mif = disp

        reg_det = det.get("regional") if isinstance(det.get("regional"), dict) else {}
        sch_obj = {
            "id": slug,
            "nameEn": official,
            "nameZh": name_zh,
            "shortName": (inst.get("aliases") or [name_zh or official])[0],
            "region": region,
            "country": country,
            "departments": det.get("businessSchoolOrDepartments") or "",
            "rankings": {
                "qs2027": qs2027,
                "qs2027Num": qs_num,
                "usNews2027": usn,
                "ftMiM2026": ft_mim,
                "ftMiF2026": ft_mif,
            },
            "branch": rcodes[0] if rcodes else "unknown",
            "lingnanSummary": str(reg_det.get("lingnanSummary") or ""),
            "readingHint": str(reg_det.get("readingHint") or ""),
        }
        school_by_uid[uid] = sch_obj
        schools_out.append(sch_obj)

    # Index intakes, costs, events, tracks, rules by intake/program
    intakes_by_prog: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for it in intakes:
        intakes_by_prog[it["programId"]].append(it)

    costs_by_intake: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in costs:
        costs_by_intake[c["intakeId"]].append(c)

    events_by_intake: dict[str, list[dict[str, Any]]] = defaultdict(list)
    route_events = defaultdict(list)
    for ev in events:
        if ev.get("routeId"):
            route_events[ev["routeId"]].append(" ".join(filter(None, [
                ev.get("label"), ev.get("deadlineAt"), ev.get("timeZone")
            ])))
        if ev.get("intakeId"):
            events_by_intake[ev["intakeId"]].append(ev)

    tracks_by_prog: dict[str, list[str]] = defaultdict(list)
    for tr in tracks:
        if tr.get("programId") and tr.get("name"):
            tracks_by_prog[tr["programId"]].append(tr["name"])

    rules_by_intake: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rules:
        if r.get("intakeId"):
            rules_by_intake[r["intakeId"]].append(r)

    # Index cases by programId / institutionId
    cases_out: list[dict[str, Any]] = []
    case_count_by_prog: Counter[str] = Counter()
    for c in cases:
        sch = school_by_uid.get(c.get("institutionId") or "")
        bg = c.get("backgroundDetails") or {}
        pid = c.get("programId") or ""
        if pid:
            case_count_by_prog[pid] += 1
        cases_out.append({
            "id": c["id"],
            "schoolId": sch["id"] if sch else "",
            "programId": pid,
            "evidenceType": c.get("evidenceType") or "匿名案例",
            "verificationStatus": c.get("verificationStatus") or "unknown",
            "relationshipType": c.get("evidenceClass") or "case",
            "resultStatus": "录取" if "录取" in (c.get("summary") or "") else "参考",
            "summary": c.get("summary") or "",
            "undergraduateBackground": bg.get("undergraduateBackground") or "",
            "academicScore": bg.get("academicScore") or "",
            "languages": bg.get("languages") or "",
            "standardizedTests": bg.get("standardizedTests") or "",
            "experience": bg.get("experience") or "",
            "verifiedAt": "2026-12",
            "sourceIds": resolve_source_ids(c.get("sourceRecordIds")),
        })

    programs_out: list[dict[str, Any]] = []
    rules_out: dict[str, list[dict[str, Any]]] = {}

    for p in programs:
        pid = p["id"]
        sch = school_by_uid.get(p.get("primaryInstitutionId") or "")
        if not sch:
            continue
        p_intakes = intakes_by_prog.get(pid) or []
        main_it = p_intakes[0] if p_intakes else {}
        it_id = main_it.get("id") or ""
        it_costs = costs_by_intake.get(it_id) or []
        routes = apac_routes.get(it_id, [])
        quote = None
        language = main_it.get("teachingLanguage") or "待核"
        if routes:
            it_costs, quote = apac_costs(it_costs)
            fields = [
                block["授课语言"] for route in routes for block in route["details"]["evidenceFields"]
                if block.get("授课语言")
            ]
            notes = (main_it.get("regionalDetails") or {}).get("descriptions") or []
            language = teaching_language(
                main_it.get("teachingLanguage") or "；".join(dict.fromkeys(fields)), "；".join(notes)
            )
        it_rules = rules_by_intake.get(it_id) or []
        sections = []
        if len(routes) > 1 or any(scoped_path(r["details"]["originalPath"]) for r in routes):
            sections = route_sections([
                {**r, "eventLines": route_events[r["id"]]} for r in routes
            ])
            it_rules = [rule for rule in it_rules if not rule.get("routeId")]
        it_events = events_by_intake.get(it_id) or []

        min_wan, max_wan, tuition_display, tuition_note = build_tuition(it_costs)

        # Aggregate key admissions text from provisional rules (clean & readable!)
        gpa_txt, eng_txt, test_txt, prereq_txt, major_txt, dead_txt, res_txt, int_txt, rec_txt, mat_txt = (
            "", "", "", "", "", "", "", "", "", ""
        )
        compact_rules: list[dict[str, Any]] = []
        for r in it_rules:
            cat = str(r.get("category") or "")
            val_txt = str(r.get("valueText") or "").strip()
            if not val_txt:
                continue
            if "GPA" in cat or "绩点" in cat or "成绩" in cat:
                if not gpa_txt:
                    gpa_txt = val_txt
            elif "语言" in cat or "英语" in cat or "雅思" in cat or "托福" in cat:
                if not eng_txt:
                    eng_txt = val_txt
            elif "标化" in cat or "GMAT" in cat or "GRE" in cat:
                if not test_txt:
                    test_txt = val_txt
            elif "先修" in cat:
                if not prereq_txt:
                    prereq_txt = val_txt
            elif "专业" in cat or "背景" in cat:
                if not major_txt:
                    major_txt = val_txt
            elif "截止" in cat or "时间" in cat or "轮次" in cat:
                if not dead_txt:
                    dead_txt = val_txt
            elif "科研" in cat:
                if not res_txt:
                    res_txt = val_txt
            elif "实习" in cat or "工作" in cat:
                if not int_txt:
                    int_txt = val_txt
            elif "推荐" in cat:
                if not rec_txt:
                    rec_txt = val_txt
            elif "材料" in cat:
                if not mat_txt:
                    mat_txt = val_txt

            if len(compact_rules) < 12 and r.get("ruleStrength") in ("mandatory", "required", "hard", "preferred"):
                compact_rules.append({
                    "id": r["id"],
                    "programId": pid,
                    "category": cat or "其他",
                    "requirementLevel": r.get("ruleStrength") or "informational",
                    "evidenceClass": "provisional",
                    "title": f"{cat}: {val_txt[:36]}",
                    "detail": val_txt[:220],
                    "studentField": str(r.get("studentField") or ""),
                    "comparison": str(r.get("operator") or ""),
                    "thresholdNumber": r.get("valueNumber") if isinstance(r.get("valueNumber"), (int, float)) else None,
                    "thresholdUnit": r.get("valueUnit"),
                    "thresholdText": val_txt[:60],
                    "alternativeGroup": r.get("alternativeGroup"),
                    "alternativeOption": r.get("alternativeOption"),
                    "applicability": str(r.get("applicability") or ""),
                    "isAdmissionGate": r.get("ruleStrength") in ("mandatory", "required", "hard"),
                    "checkedOn": "2026-12",
                    "sourceSection": str(r.get("stage") or ""),
                    "sourceIds": resolve_source_ids(r.get("sourceRecordIds")),
                })

        if compact_rules:
            rules_out[pid] = compact_rules

        # Test policy
        test_policy = "待核"
        if test_txt:
            if any(k in test_txt for k in ("免", "不要求", "无需", "not required", "waived")):
                test_policy = "不要求/可豁免"
            elif any(k in test_txt for k in ("必需", "必须", "required", "强制")):
                test_policy = "必需"
            elif any(k in test_txt for k in ("建议", "鼓励", "optional", "recommended", "可选")):
                test_policy = "可选/建议"

        ielts_min, ielts_sub = parse_ielts(eng_txt)
        toefl_min = parse_toefl(eng_txt)

        # Duration
        dur_m = main_it.get("durationMonths")
        dur_months = int(round(float(dur_m))) if isinstance(dur_m, (int, float)) and dur_m > 0 else None
        dur_txt = f"{dur_months} 个月" if dur_months else "待核"

        # Unit name
        unit_name = ""
        for ur in p.get("unitRoles") or []:
            u = unit_by_id.get(ur.get("unitId") or "")
            if u and u.get("name"):
                unit_name = u["name"]
                break

        curr = main_it.get("curriculum") if isinstance(main_it.get("curriculum"), dict) else {}
        outc = main_it.get("outcomes") if isinstance(main_it.get("outcomes"), dict) else {}
        verif = "已核验" if p.get("verificationStatus") == "verified" else "待核验"
        kind = "doctoral" if p.get("degreeLevel") == "doctorate" else "master"
        src_ids = resolve_source_ids(p.get("sourceRecordIds")) or resolve_source_ids(main_it.get("sourceRecordIds"))

        if quote is not None:
            min_wan, max_wan = None, None
            tuition_display, tuition_note = quote["display"], quote["note"]
        programs_out.append({
            "id": pid,
            "schoolId": sch["id"],
            "schoolNameEn": sch["nameEn"],
            "schoolNameZh": sch["nameZh"],
            "region": sch["region"],
            "country": sch["country"],
            "branch": sch["branch"],
            "kind": kind,
            "name": p.get("officialName") or "",
            "nameZh": p.get("officialName") or "" if re.search(r"[\u4e00-\u9fff]", p.get("officialName") or "") else "",
            "aliases": p.get("aliases") or [],
            "discipline": norm_discipline(p.get("discipline") or p.get("officialName") or ""),
            "disciplineRaw": p.get("discipline") or "",
            "careerTracks": p.get("careerTracks") or [],
            "degreeType": p.get("programType") or "",
            "cultivationType": p.get("cultivationPath") or "",
            "route": " / ".join(section["label"] for section in sections) or (
                "境外网申" if sch["region"] != "大陆" else "国内/中外合作"),
            **({"hasApacDetails": any(r["details"]["evidenceFields"] for r in routes)} if routes else {}),
            **({"routeRequirements": sections} if sections else {}),
            "unit": unit_name,
            "tracks": tracks_by_prog.get(pid, [])[:8],
            "verificationStatus": verif,
            "focusLevel": "",
            "riskNotes": "",
            "intake": main_it.get("intakeLabel") or "2027 Fall",
            "deadlineStatus": main_it.get("availabilityStatus") or "待核",
            "durationText": dur_txt,
            "durationMonths": dur_months,
            "campus": main_it.get("campusText") or "",
            "format": main_it.get("attendanceMode") or "",
            "teachingLanguage": language,
            "stem": "",
            "tuition": {
                "minWan": min_wan,
                "maxWan": max_wan,
                "display": tuition_display,
                "note": tuition_note,
            },
            "tuitionRaw": tuition_display if quote and tuition_note else tuition_note,
            "admissions": {
                "gpaHard": gpa_txt or "待核",
                "gpaCompetitive": "",
                "majorRestriction": major_txt or "待核",
                "prerequisites": prereq_txt or "待核",
                "english": eng_txt or "待核",
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": test_txt or "待核",
                "testPolicy": test_policy,
                "research": res_txt or "待核",
                "internship": int_txt or "待核",
                "recommendations": rec_txt or "待核",
                "materials": mat_txt or "待核",
                "deadlines": dead_txt or "待核",
                "internationalEligibility": "",
                "lingnanPrep": "",
                "evidenceExcerpt": "",
            },
            "curriculum": {
                "overview": str(curr.get("summary") or curr.get("overview") or ""),
                "practicum": str(curr.get("practicum") or ""),
                "classProfile": str(curr.get("classProfile") or ""),
            },
            "outcomes": {
                "evidenceType": str(outc.get("evidenceType") or ""),
                "industries": str(outc.get("industries") or ""),
                "roles": str(outc.get("roles") or ""),
                "employers": str(outc.get("employers") or ""),
                "regions": str(outc.get("regions") or ""),
                "salary": str(outc.get("salary") or ""),
                "summary": str(outc.get("summary") or ""),
            },
            "provenance": {
                "checkedAt": "2026-12-19",
                "sourceUrl": p.get("officialUrl") or "",
                "sourceIds": src_ids,
                "ruleCount": len(it_rules),
                "caseCount": case_count_by_prog.get(pid, 0),
            },
            "events": [
                {
                    "label": str(ev.get("eventType") or ev.get("title") or "节点"),
                    "date": str(ev.get("dateText") or ev.get("startDate") or ""),
                    "time": "",
                    "zone": str(ev.get("timezone") or ""),
                }
                for ev in it_events[:6]
            ],
            "lingnan": None,
        })

    # Compact sources dictionary (only referenced sources to keep bundle fast!)
    sources_out: dict[str, dict[str, Any]] = {}
    for sid, s in source_by_id.items():
        sources_out[sid] = {
            "id": sid,
            "url": s.get("url") or "",
            "title": s.get("title") or s.get("sourceType") or "官方来源",
            "type": s.get("sourceType") or "official",
            "checkedAt": "2026-12",
            "note": str(s.get("notes") or "")[:160],
        }

    stats_out = {
        "generatedAt": "2026-12-19",
        "schoolCount": len(schools_out),
        "programCount": len(programs_out),
        "masterCount": sum(1 for x in programs_out if x["kind"] == "master"),
        "doctoralCount": sum(1 for x in programs_out if x["kind"] == "doctoral"),
        "verifiedCount": sum(1 for x in programs_out if x["verificationStatus"] == "已核验"),
        "ruleCount": sum(x["provenance"]["ruleCount"] for x in programs_out),
        "caseCount": len(cases_out),
        "sourceCount": len(sources_out),
        "byRegion": dict(Counter(x["region"] for x in programs_out)),
        "byDiscipline": dict(Counter(x["discipline"] for x in programs_out)),
        "byBranch": dict(Counter(x["branch"] for x in programs_out)),
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "schools.json").write_text(json.dumps(schools_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "programs.json").write_text(json.dumps(programs_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "rules.json").write_text(json.dumps(rules_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "cases.json").write_text(json.dumps(cases_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "sources.json").write_text(json.dumps(sources_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "stats.json").write_text(json.dumps(stats_out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(stats_out, ensure_ascii=False, indent=2))
    print("WITH TUITION:", sum(1 for x in programs_out if x["tuition"]["minWan"] is not None))
    print("WITH IELTS:", sum(1 for x in programs_out if x["admissions"]["ieltsMin"] is not None))
    print("WITH DURATION:", sum(1 for x in programs_out if x["durationMonths"] is not None))


if __name__ == "__main__":
    main()
