"""
Unified Canonical Data Adapter for masters-match.
Reads the merged regional data on GitHub main (data/ of wyiqin00-cloud/masters-match):
  - data/north-america (Unified JSON 1.0.0)
  - data/europe (Unified JSON 1.0.0-europe.1 + atomic rules + anonymized cases)
  - data/entry + data/details (Asia-Pacific CSVs + Stage-4 evidence.json)
  - data/discovery (only used to look up Asia-Pacific school names and regions)

Outputs compact, normalized JSON files to apps/web/src/data/canonical/
following the memo's A-H semantic grouping while preserving every source URL,
verification status, and explicit unknown markers.
"""

from __future__ import annotations

import datetime
import csv
import hashlib
import json
import os
import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
# Raw data defaults to <project>/data; copy the data/ folder of the latest GitHub main there to refresh.
RAW_BASE = Path(os.environ.get("MASTERS_RAW_BASE", str(ROOT / "data")))
OUT_DIR = ROOT / "apps" / "web" / "src" / "data" / "canonical"

# Asia-Pacific school ID -> (English name, short name). Chinese names and regions come from
# data/discovery/units.csv and programs.csv — the same lookup the team's build_unified_data.py uses.
AO_SCHOOL_NAMES = {
    "S34": ("Sun Yat-sen University", "SYSU"),
    "S02": ("Peking University", "PKU"),
    "S01": ("Tsinghua University", "THU"),
    "S03": ("Fudan University", "FDU"),
    "S05": ("Renmin University of China", "RUC"),
    "S08": ("The Chinese University of Hong Kong, Shenzhen", "CUHK-Shenzhen"),
    "S04": ("Shanghai Jiao Tong University", "SJTU"),
    "S06": ("Zhejiang University", "ZJU"),
    "S07": ("Nanjing University", "NJU"),
    "S26": ("Central University of Finance and Economics", "CUFE"),
    "S27": ("Shanghai University of Finance and Economics", "SUFE"),
    "S11": ("The University of Hong Kong", "HKU"),
    "S12": ("The Chinese University of Hong Kong", "CUHK"),
    "S13": ("The Hong Kong University of Science and Technology", "HKUST"),
    "S14": ("National University of Singapore", "NUS"),
    "S15": ("Nanyang Technological University", "NTU"),
    "S16": ("Singapore Management University", "SMU"),
    "S17": ("University of New South Wales", "UNSW"),
    "S18": ("The University of Melbourne", "UniMelb"),
    "S19": ("The University of Sydney", "USYD"),
    "S20": ("The Australian National University", "ANU"),
    "S21": ("Monash University", "Monash"),
    "S22": ("The University of Queensland", "UQ"),
    "S09": ("NYU Shanghai", "NYU Shanghai"),
    "S10": ("China Europe International Business School", "CEIBS"),
    "X06": ("Duke Kunshan University", "DKU"),
    "Y01": ("The Hong Kong Polytechnic University", "PolyU"),
    "Y02": ("City University of Hong Kong", "CityUHK"),
}
# Match the official adapter's two overrides of the units.csv display names.
AO_SCHOOL_ZH_OVERRIDES = {"S09": "上海纽约大学", "S10": "中欧国际工商学院"}
# Y01/Y02 have no row in data/discovery/programs.csv, so their region has to be stated here.
AO_REGION_FALLBACK = {"Y01": "香港", "Y02": "香港"}
AO_COUNTRY_BY_REGION = {
    "大陆": "中国大陆",
    "香港": "中国香港",
    "新加坡": "新加坡",
    "澳洲": "澳大利亚",
}
AO_FOCUS_SCHOOLS = {"S34", "S02", "S01", "S03", "S04", "S08", "S10", "S11", "S12", "S13", "S14", "S15"}

SCHOOL_ZH_NAMES = {
    "london-school-of-economics-and-political-science": "伦敦政治经济学院",
    "university-of-oxford": "牛津大学",
    "university-of-cambridge": "剑桥大学",
    "imperial-college-london": "帝国理工学院",
    "university-college-london": "伦敦大学学院",
    "london-business-school": "伦敦商学院",
    "hec-paris": "巴黎高等商学院",
    "essec-business-school": "埃塞克商学院",
    "escp-business-school": "欧洲高等商学院",
    "edhec-business-school": "北方高等商学院",
    "emlyon-business-school": "里昂商学院",
    "universita-bocconi": "博科尼大学",
    "bocconi-university": "博科尼大学",
    "eth-zurich": "苏黎世联邦理工学院",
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
    "university-of-southern-california": "南加州大学",
    "university-of-toronto": "多伦多大学",
    "mcgill-university": "麦吉尔大学",
    "university-of-british-columbia": "不列颠哥伦比亚大学",
    "bentley-university": "本特利大学",
}

def src_id_for_url(url: str) -> str:
    return "src." + hashlib.sha1(url.strip().encode("utf-8")).hexdigest()[:12]

def clean_text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, list):
        return "；".join(str(x).strip() for x in v if x is not None and str(x).strip())
    return str(v).strip()

def clean_name(v: Any) -> str:
    """School names are single-line labels: fold any embedded line breaks."""
    return re.sub(r"\s+", " ", clean_text(v))

def is_pending_text(text: str) -> bool:
    if not text:
        return True
    lower = text.strip()
    return bool(re.match(r"^(待核|待核验|官网未公开|未知|不适用|尚未公布)", lower)) and len(lower) < 40

_PHD_FUNDING_NEGATIVE_RE = re.compile(
    r"待核|待确认|未确认|未能|无法|"
    r"竞争(?!力)|名额|未保证|不保证|非保证|非自动保证|非绝对|目标保证|不承诺|未承诺|"
    r"goal is to provide|未公开统一保证|未公开[^。；\n]{0,20}保证年限|未列明[^。；\n]{0,12}保证|"
    r"未公开学费减免|未公开[^。；\n]{0,20}学费减免|学费减免[^。；\n]{0,12}未公开|学费减免明细|"
    r"申请后评定|择优|酌情|通常|典型|多数|大部分|高覆盖|部分学费|部分减免|merit-based",
    re.I,
)
_PHD_TUITION_WAIVER_RE = re.compile(
    r"学费全免|全免学费|免学费|全学费免除|全额学费减免|全额学费奖学金|全额学费覆盖|全额学费资助|"
    r"全额学费(?=[＋+\s（(]|$)|全额学费支持|全额学费grant|覆盖全额学费|学费全额覆盖|学费与杂费全免|学费、杂费全免|"
    r"100%学费减免|全额fellowship（含学费|"
    r"tuition remission|full tuition (?:waiver|scholarship|remission|assistance|support|costs)|paid tuition",
    re.I,
)
_PHD_GUARANTEE_RE = re.compile(
    r"保证|所有录取|所有被录取|全部录取|所有获录|所有PhD|所有博士|所有学生|向所有|"
    r"100%全额资助|100% Fully-funded|所有入学新生|All entering students|all admitted students",
    re.I,
)

def phd_tuition_from_funding(fund: dict[str, Any]) -> dict[str, Any]:
    guarantee_text = clean_text(fund.get("guaranteeAndDuration"))
    waiver_text = clean_text(fund.get("tuitionWaiverAndStipend"))
    combined = f"{guarantee_text}\n{waiver_text}"
    guaranteed = (
        not _PHD_FUNDING_NEGATIVE_RE.search(combined)
        and bool(_PHD_TUITION_WAIVER_RE.search(combined))
        and bool(_PHD_GUARANTEE_RE.search(combined))
    )
    if guaranteed:
        return {
            "minWan": 0,
            "maxWan": 0,
            "display": "全奖资助（学费全免，附条件）",
            "note": guarantee_text[:60] or waiver_text[:60],
        }
    return {
        "minWan": None,
        "maxWan": None,
        "display": "学费/资助待核",
        "note": waiver_text[:60] or guarantee_text[:60],
    }

_ZH_DURATION_NUM = {"一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8}
_ZH_YEAR = re.compile(r"([一二两三四五六七八])\s*年\s*(半)?(?!级)")
# Lower bound of "两到三年" / "两年到三年": like "2–3年" above, a range keeps the bound next to 年.
_ZH_RANGE_START = re.compile(r"[一二两三四五六七八]\s*年?\s*(?:到|至|[~～–—－-])\s*(?=[一二两三四五六七八]\s*年)")

def source_urls(raw: str) -> list[str]:
    return list(dict.fromkeys(u.rstrip(";,；，。") for u in
        re.findall(r"https?://(?:(?!https?://)[^\s<>|；，])+",
                   raw or "")))


def parse_duration_months(text: str) -> int | None:
    if not text:
        return None
    text = re.split(r"最长|最迟|上限|maximum|must be completed within", text, flags=re.I)[0]
    if re.search(r"(?:\d+|[一二两三四])\s*学年", text) and not re.search(r"\d\s*(?:年|个月)", text):
        return None
    m = re.search(r"(\d+(?:\.\d+)?)\s*个月", text)
    if m:
        return int(round(float(m.group(1))))
    m = re.search(r"(\d+(?:\.\d+)?)\s*年", text)
    if m:
        val = float(m.group(1))
        if val <= 8:
            return int(round(val * 12))
    scoped = _ZH_RANGE_START.sub("", text)
    vals = set()
    for m in _ZH_YEAR.finditer(scoped):
        # 第一年 / 最后一年 / 一年级 say when or for whom something applies, not how long the program runs.
        if scoped[:m.start()].rstrip().endswith(("第", "最后")):
            continue
        vals.add(_ZH_DURATION_NUM[m.group(1)] + (0.5 if m.group(2) else 0.0))
    if len(vals) == 1:
        return int(round(next(iter(vals)) * 12))
    return None

_CNY_UNIT_AFTER = re.compile(
    r"\s*(?:元)?\s*(?:[/／]|每)\s*(?:学年|年|学期|学分|门|课程)"
    r"|\s*(?:元)?\s*(?:[/／]\s*|per\s+)(?:year|semester|term|credit)s?\b",
    re.I,
)
_CNY_UNIT_BEFORE = re.compile(r"每\s*(?:学年|年|学期|学分|门|课程)\s*[:：]?\s*$")
_CNY_NOT_TUITION = re.compile(r"生活费|预算|总费用")
_FUNDING_CONTEXT_RE = re.compile(
    r"奖学金|助教|助研|助管|津贴|学费奖|奖助|fellowship|scholarship|stipend|award|funding|\bTA\b|\bRA\b",
    re.I,
)
_TERM_UNIT_AFTER_RE = re.compile(
    r"\s*(?:[/／]\s*(?:期|学期|学分|credit|term|semester)(?![A-Za-z])|per\s+(?:term|semester|credit)\b)",
    re.I,
)
_MIN_TERMS_RE = re.compile(
    r"(?:最低|至少|最少)\s*(\d+)\s*(?:个\s*)?(?:期|学期)|minimum\s+(?:of\s+)?(\d+)\s*(?:terms?|semesters?)",
    re.I,
)

_DOLLAR_UNIT_AFTER = re.compile(
    r"\s*(?:元)?\s*(?:[/／]|每)\s*(?:学年|年|学期|期|学分|门|课程)"
    r"|\s*(?:[/／]\s*|per\s+)(?:year|semester|term|credit|instalment|installment)s?\b",
    re.I,
)
_DOLLAR_UNIT_BEFORE = re.compile(r"每\s*(?:学年|年|学期|期|学分|门|课程)\s*[:：]?\s*$")
_DOLLAR_NOT_TUITION = re.compile(
    r"生活费|生活成本|住宿|预算|总费用|押金|申请费|奖学金|stipend|保险|医保", re.I
)

_CAD_RATE = 4.67
_CAD_RATE_NOTE = (
    "汇率参考 1 CAD≈4.67 CNY（来源：中国银行外汇牌价 https://www.boc.cn/sourcedb/whpj/ "
    "2026-12-24 中行折算价 466.75/100=4.6675）"
)
_USD_RATE = 7.2

def is_program_total_dollar(text: str, start: int, end: int) -> bool:
    if _DOLLAR_UNIT_AFTER.match(text, end):
        return False
    clause = re.split(r"[，；;。\n]", text[:start])[-1]
    if _DOLLAR_UNIT_BEFORE.search(clause):
        return False
    if "学费" in clause or "tuition" in clause.lower():
        return not re.search(r"奖学金|stipend|押金|申请费|生活费", clause[-10:], re.I)
    return not _DOLLAR_NOT_TUITION.search(clause)

def _match_label_tuition(text: str, label_pattern: str) -> tuple[str | None, str, bool] | None:
    m = re.search(
        rf"(?:{label_pattern})[^0-9]{{0,24}}?((?:USD|CAD)\s*\$?|US\$|C\$|\$)\s*([\d,]+(?:\.\d+)?)",
        text,
        re.I,
    )
    if not m:
        return None
    cur_tok = m.group(1).upper().replace(" ", "")
    currency = "USD" if cur_tok.startswith(("USD", "US$")) else ("CAD" if cur_tok.startswith(("CAD", "C$")) else None)
    amt_str = m.group(2)
    is_periodic = bool(_DOLLAR_UNIT_AFTER.match(text, m.end()))
    return currency, amt_str, is_periodic

def is_program_total_cny(text: str, m: re.Match[str]) -> bool:
    """Whether a matched CNY amount is the program total, not a unit price or a budget line."""
    if _CNY_UNIT_AFTER.match(text, m.end()):
        return False
    clause = re.split(r"[，；;。\n]", text[:m.start()])[-1]
    return not (_CNY_UNIT_BEFORE.search(clause) or _CNY_NOT_TUITION.search(clause))

def parse_cny_tuition_wan(text: str, region: str) -> dict[str, Any]:
    """Extract conservative CNY range (in 10k CNY / 万元) for filtering."""
    if not text:
        return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
    # Direct RMB estimate (from EU dataset)
    m = re.search(r"人民币学费估算\s*([\d,]+(?:\.\d+)?)\s*元", text)
    if m:
        yuan = float(m.group(1).replace(",", ""))
        wan = round(yuan / 10000, 1)
        return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万", "note": "折算参考"}
    # RMB / 元
    m = re.search(r"(\d+(?:\.\d+)?)\s*万\s*元?", text)
    if m and ("人民币" in text or "RMB" in text or "CNY" in text or "¥" in text or region == "大陆"):
        wan = float(m.group(1))
        return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万", "note": "原币"}
    # CNY / RMB quoted in yuan (e.g. "CNY 318,000/项目"): take the first amount that is a program
    # total. A bare ¥ may be JPY, so it is only trusted for mainland programs.
    currency = r"(?:CNY|RMB|人民币)\s*[¥￥]?" + ("|[¥￥]" if region == "大陆" else "")
    for m in re.finditer(rf"(?:{currency})\s*([\d,]+(?:\.\d+)?)", text, re.I):
        if not is_program_total_cny(text, m):
            continue
        yuan = float(m.group(1).replace(",", ""))
        if yuan >= 1000:
            wan = round(yuan / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万", "note": "原币"}
    # North America periodic unit prices / 合计总价: prorate explicit minimum terms and pick
    # explicit program totals before generic international-pair and $ total rules.
    if region == "北美":
        na_wan = _parse_na_dollar_tuition_wan(text)
        if na_wan is not None:
            return na_wan
    # Explicit domestic vs international pair: cross-border applicants pay the international
    # amount. Periodic unit prices or unconfirmed currencies never fall through to $ fallback.
    if "本地生" in text and ("国际生" in text or "国际学生" in text) and "学费" in text:
        local = _match_label_tuition(text, r"本地生")
        intl = _match_label_tuition(text, r"国际生|国际学生")
        if local and intl:
            local_cur, local_amt, local_periodic = local
            intl_cur, intl_amt, intl_periodic = intl
            currency = intl_cur or local_cur
            if local_periodic or intl_periodic or not currency:
                return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
            v = float(intl_amt.replace(",", ""))
            if v < 8000:
                return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
            rate = _CAD_RATE if currency == "CAD" else _USD_RATE
            fx_note = _CAD_RATE_NOTE if currency == "CAD" else "汇率参考 1 USD≈7.2 CNY（沿用数据集既有粗估汇率）"
            local_label = f"{local_cur or currency} ${local_amt}"
            wan = round(v * rate / 10000, 1)
            return {
                "minWan": wan,
                "maxWan": wan,
                "display": f"约 ¥{wan}万 (国际生 {currency} ${intl_amt})",
                "note": f"国际生学费口径（本地生 {local_label}）；{fx_note}",
            }
        return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}

    # Dollar amounts: keep full decimal token, require currency-specific rate, and never let
    # per-term/per-year unit prices or non-tuition fee clauses enter program total tuition.
    for m in re.finditer(r"((?:USD|CAD)\s*\$?|US\$|C\$|\$)\s*([\d,]+(?:\.\d+)?)", text, re.I):
        amt_str = m.group(2)
        v = float(amt_str.replace(",", ""))
        if v < 8000:
            continue
        if not is_program_total_dollar(text, m.start(), m.end()):
            return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
        tok = m.group(1).upper().replace(" ", "")
        if tok.startswith(("CAD", "C$")):
            wan = round(v * _CAD_RATE / 10000, 1)
            return {
                "minWan": wan,
                "maxWan": wan,
                "display": f"约 ¥{wan}万 (CAD ${amt_str})",
                "note": _CAD_RATE_NOTE,
            }
        wan = round(v * _USD_RATE / 10000, 1)
        return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万 (按${int(v):,})", "note": "汇率参考 1 USD≈7.2 CNY"}
    # GBP approximate (1 GBP ≈ 9.1 CNY)
    m = re.search(r"(?:GBP|£)\s*([\d,]+(?:\.\d+)?)", text)
    if m:
        v = float(m.group(1).replace(",", ""))
        if v >= 5000:
            wan = round(v * 9.1 / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万 (按£{int(v):,})", "note": "汇率参考 1 GBP≈9.1 CNY"}
    # EUR approximate (1 EUR ≈ 7.8 CNY)
    m = re.search(r"(?:EUR|€)\s*([\d,]+(?:\.\d+)?)", text)
    if m:
        v = float(m.group(1).replace(",", ""))
        if v >= 1000:
            wan = round(v * 7.8 / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万 (按€{int(v):,})", "note": "汇率参考 1 EUR≈7.8 CNY"}
    # HKD approximate (1 HKD ≈ 0.92 CNY)
    m = re.search(r"(?:HKD|HK\$|港币)\s*([\d,]+(?:\.\d+)?)", text)
    if m:
        v = float(m.group(1).replace(",", ""))
        if v >= 10000:
            wan = round(v * 0.92 / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万", "note": "汇率参考 1 HKD≈0.92 CNY"}
    # SGD approximate (1 SGD ≈ 5.4 CNY)
    m = re.search(r"(?:SGD|(?<![A-Za-z])S\$|新币|新加坡元)\s*([\d,]+(?:\.\d+)?)", text)
    if m:
        v = float(m.group(1).replace(",", ""))
        if v >= 5000:
            wan = round(v * 5.4 / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万 (按S${int(v):,})", "note": "汇率参考 1 SGD≈5.4 CNY"}
    # AUD approximate (1 AUD ≈ 4.7 CNY)
    m = re.search(r"(?:AUD|A\$|澳元)\s*([\d,]+(?:\.\d+)?)", text)
    if m:
        v = float(m.group(1).replace(",", ""))
        if v >= 5000:
            wan = round(v * 4.7 / 10000, 1)
            return {"minWan": wan, "maxWan": wan, "display": f"约 ¥{wan}万 (按A${int(v):,})", "note": "汇率参考 1 AUD≈4.7 CNY"}
    return {"minWan": None, "maxWan": None, "display": "待核", "note": ""}

def _is_term_unit_price(text: str, m: re.Match[str]) -> bool:
    if _TERM_UNIT_AFTER_RE.match(text, m.end()):
        return True
    before = text[max(0, m.start() - 12):m.start()]
    return bool(re.search(r"(?:每\s*(?:期|学期|学分)|单期|每期|每学期)\s*[:：]?\s*(?:CAD|USD)?\s*$", before, re.I))

def _is_funding_amount(text: str, m: re.Match[str]) -> bool:
    before_seg = re.split(r"[，,；;。\n]|以及", text[max(0, m.start() - 60):m.start()])[-1]
    if _FUNDING_CONTEXT_RE.search(before_seg):
        return True
    after_seg = text[m.end():m.end() + 24]
    return bool(
        re.match(
            r"\s*(?:/[^\s（(]{1,8}\s*)?[（(]?\s*(?:stipend|scholarship|fellowship|award|funding)\b",
            after_seg,
            re.I,
        )
    )

def _parse_na_dollar_tuition_wan(text: str) -> dict[str, Any] | None:
    matches = list(re.finditer(r"(?:(CAD|USD)\s*)?\$\s*([\d,]+(?:\.\d+)?)", text, re.I))
    if not matches:
        return None
    pending = {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
    rates = [
        m for m in matches
        if _is_term_unit_price(text, m) and not _is_funding_amount(text, m)
    ]

    min_terms_m = _MIN_TERMS_RE.search(text)
    if min_terms_m:
        min_terms = int(min_terms_m.group(1) or min_terms_m.group(2))
        if min_terms > 0 and rates:
            def is_intl(m: re.Match[str]) -> bool:
                seg = re.split(r"[、，,；;（）()]", text[:m.start()])[-1]
                return bool(re.search(r"国际|international", seg, re.I))

            intl_rates = [m for m in rates if is_intl(m)]
            chosen = intl_rates[0] if intl_rates else rates[0]
            scope_label = "国际生" if intl_rates else "标准费率"
            cur = (chosen.group(1) or "USD").upper()
            rate = float(chosen.group(2).replace(",", ""))
            total = rate * min_terms
            fx_rate = _CAD_RATE if cur == "CAD" else _USD_RATE
            fx_note = _CAD_RATE_NOTE if cur == "CAD" else "汇率参考 1 USD≈7.2 CNY"
            wan = round(total * fx_rate / 10000, 1)
            return {
                "minWan": wan,
                "maxWan": wan,
                "display": f"约 ¥{wan}万 (按 {min_terms} 期核算（{cur} 单价 × 期数）)",
                "note": (
                    f"期数假设：按最少 {min_terms} 期核算（{scope_label}{cur} ${rate:,.2f}/期 × {min_terms}"
                    f" = {cur} ${total:,.2f}，未含杂费，延长学制另计）；{fx_note}"
                ),
            }
        return pending

    total_sum_m = None
    mixed_total = False
    for cand in re.finditer(r"合计约\s*(?:CAD|USD)?\s*\$?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*/\s*\$?\s*(\d[\d,]*(?:\.\d+)?))?", text, re.I):
        c_start = max(text.rfind("；", 0, cand.start()), text.rfind("。", 0, cand.start())) + 1
        c_end_m = re.search(r"[；;。]", text[cand.end():])
        c_end = cand.end() + c_end_m.start() if c_end_m else len(text)
        clause = text[c_start:c_end]
        if not _FUNDING_CONTEXT_RE.search(clause) and "分摊" not in clause and "生活费" not in clause and "杂费" not in clause:
            total_sum_m = cand
            break
        mixed_total = True
    if mixed_total and total_sum_m is None:
        return pending
    if total_sum_m:
        cur = "CAD" if "CAD" in total_sum_m.group(0).upper() else "USD"
        amt_str = total_sum_m.group(2) if total_sum_m.group(2) and ("非居民" in text or "国际生" in text) else total_sum_m.group(1)
        v = float(amt_str.replace(",", ""))
        if v >= 8000:
            fx_rate = _CAD_RATE if cur == "CAD" else _USD_RATE
            fx_note = _CAD_RATE_NOTE if cur == "CAD" else "汇率参考 1 USD≈7.2 CNY"
            wan = round(v * fx_rate / 10000, 1)
            return {
                "minWan": wan,
                "maxWan": wan,
                "display": f"约 ¥{wan}万 (按合计总价 {cur} ${int(v):,})",
                "note": f"项目合计学费口径；{fx_note}",
            }

    # Explicit residency-tier totals (only when >=2 distinct tiers with explicit $ totals).
    def tier_rank(label: str) -> int:
        if "国际" in label:
            return 0
        if "非居民" in label:
            return 1
        return 2
    total_tiers = []
    for m in re.finditer(r"(国际生|国际学生|非居民|州内居民|德州居民|本州居民)\s*(?:USD|CAD)?\s*\$\s*([\d,]{5,}(?:\.\d+)?)(?![\d.])", text):
        after = text[m.end():m.end() + 12]
        if _TERM_UNIT_AFTER_RE.match(after):
            continue
        if _FUNDING_CONTEXT_RE.search(text[max(0, m.start() - 20):m.start()]):
            continue
        cur = "CAD" if "CAD" in m.group(0) else "USD"
        total_tiers.append((tier_rank(m.group(1)), float(m.group(2).replace(",", "")), cur))
    tier_ranks = {t[0] for t in total_tiers}

    if total_tiers and len(tier_ranks) >= 2:
        total_tiers.sort(key=lambda x: x[0])
        _, v, cur = total_tiers[0]
        fx_rate = _CAD_RATE if cur == "CAD" else _USD_RATE
        fx_note = _CAD_RATE_NOTE if cur == "CAD" else "汇率参考 1 USD≈7.2 CNY"
        wan = round(v * fx_rate / 10000, 1)
        return {
            "minWan": wan,
            "maxWan": wan,
            "display": f"约 ¥{wan}万 (国际/非居民档 {cur} ${int(v):,})",
            "note": f"国际申请人群档位口径（非州内居民档）；{fx_note}",
        }

    def is_na_candidate_total(m: re.Match[str]) -> bool:
        before = text[max(0, m.start() - 20):m.start()]
        if re.search(r"(?:\b(?:Fall|Spring|Summer|Winter)|第?[一二三四]\s*学期)\s*$", before, re.I):
            return False
        if is_program_total_dollar(text, m.start(), m.end()):
            return True
        after = text[m.end():m.end() + 16]
        return bool(re.match(r"\s*/学年", after) and "（Fall" in text[m.end():m.end() + 60])

    vals = [
        (float(m.group(2).replace(",", "")), (m.group(1) or "USD").upper())
        for m in matches
        if float(m.group(2).replace(",", "")) >= 8000
        and is_na_candidate_total(m)
    ]
    has_pair_labels = "本地生" in text and ("国际生" in text or "国际学生" in text)
    if vals and not has_pair_labels:
        v, cur = vals[0]
        fx_rate = _CAD_RATE if cur == "CAD" else _USD_RATE
        fx_note = _CAD_RATE_NOTE if cur == "CAD" else "汇率参考 1 USD≈7.2 CNY"
        wan = round(v * fx_rate / 10000, 1)
        return {
            "minWan": wan,
            "maxWan": wan,
            "display": f"约 ¥{wan}万 (按{cur} ${int(v):,})" if cur == "CAD" else f"约 ¥{wan}万 (按${int(v):,})",
            "note": fx_note,
        }
    if rates:
        return pending
    return None
EXAM_KEYWORD_RE = re.compile(
    r"(?<![A-Za-z])(?:IELTS|TOEFL|PTE)(?![A-Za-z])|雅思|托福|Duolingo|多邻国",
    re.I,
)


def exam_segments(text: str, exam_pattern: str) -> list[tuple[str, str, str, int]]:
    matches = list(EXAM_KEYWORD_RE.finditer(text))
    segments: list[tuple[str, str, str]] = []
    for i, m in enumerate(matches):
        if not re.fullmatch(exam_pattern, m.group(0), re.I):
            continue
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        overall_end = end
        clause_stop = re.search(r"[；;。\n]", text[start:end])
        if clause_stop:
            overall_end = start + clause_stop.start()
        prefix = text[max(0, m.start() - 24):m.start()]
        segments.append((text[start:overall_end], text[start:end], prefix, m.start()))
    return segments


def _is_ielts_band(val: float) -> bool:
    return 4.5 <= val <= 9.0 and abs(val * 2 - round(val * 2)) < 1e-9


def _is_advisory_segment(text: str, start_pos: int, overall_seg: str) -> bool:
    clause_start = max(
        text.rfind("。", 0, start_pos),
        text.rfind("；", 0, start_pos),
        text.rfind("\n", 0, start_pos),
    ) + 1
    prefix = text[clause_start:start_pos]
    labels = list(re.finditer(r"(?:建议|指导线|指导性)[^。；\n]{0,4}[:：]", prefix))
    if labels:
        after_label = prefix[labels[-1].end():]
        if re.search(r"(?:但|然而|不过|而)[^。；\n]{0,16}(?:强制|必须|必需|要求|硬(?:性)?)", after_label):
            return False
        return True
    return bool(re.search(r"(?:建议|指导线|指导性)[^。；\n]{0,4}[:：]", overall_seg[:16]))


def has_no_hard_language_min(text: str, exam: str | None = None) -> bool:
    if not text:
        return False
    clauses = [c for c in re.split(r"[；;。\n]", text) if c.strip()]
    has_prog_min = any(
        (re.search(r"(?:本项目|该项目|项目|专业)[^；;。]{0,15}(?:要求|最低)", c)
         or re.search(r"requires?\s+|minimum\s*(?:of\s*)?", c, re.I))
        and re.search(r"(?:IELTS|雅思|TOEFL|托福)[^\d]{0,6}\d", c, re.I)
        for c in clauses
    )
    for c in clauses:
        m = re.search(
            r"无硬性最低|无最低分要求|不设(?:全校)?最低分|没有最低分要求|no\s+(?:hard\s+|official\s+)?minimum\b",
            c,
            re.I,
        )
        if not m:
            continue
        before_m = c[:m.start()]
        has_ielts_before = bool(re.search(r"IELTS|雅思", before_m, re.I))
        has_toefl_before = bool(re.search(r"TOEFL|托福", before_m, re.I))
        applies_to = None
        if has_toefl_before and not has_ielts_before:
            applies_to = "toefl"
        elif has_ielts_before and not has_toefl_before:
            applies_to = "ielts"
        if exam and applies_to and applies_to != exam:
            continue
        if ("全校" in c or "university level" in c.lower()) and has_prog_min:
            continue
        return True
    return False


def infer_ielts_min(text: str) -> tuple[float | None, float | None]:
    if not text or has_no_hard_language_min(text, "ielts"):
        return None, None
    overall = None
    sub = None
    for overall_seg, full_seg, prefix, pos in exam_segments(text, r"IELTS|雅思"):
        if re.search(r"(?:平均|均分)[^；;。]{0,20}$", prefix):
            continue
        if _is_advisory_segment(text, pos, overall_seg):
            continue
        if overall is None:
            for m in re.finditer(r"(?<!\d)(\d(?:\.\d)?)(?![\d.年月日])", overall_seg):
                if re.search(r"(?:单项|各项|四项)[^\d]{0,8}$", overall_seg[:m.start()]):
                    continue
                val = float(m.group(1))
                if _is_ielts_band(val):
                    overall = val
                    break
        if sub is None:
            m2 = re.search(r"(?:单项|各项|四项)[^\d]{0,8}(\d(?:\.\d)?)(?![\d.])", full_seg)
            if m2:
                val = float(m2.group(1))
                if _is_ielts_band(val):
                    sub = val
    if overall is None and sub is not None and "待核" not in text:
        overall = sub
    return overall, sub

def infer_toefl_min(text: str) -> int | None:
    if not text or has_no_hard_language_min(text, "toefl"):
        return None
    for overall_seg, _, prefix, pos in exam_segments(text, r"TOEFL|托福"):
        if re.search(r"(?:平均|均分)[^；;。]{0,20}$", prefix):
            continue
        if _is_advisory_segment(text, pos, overall_seg):
            continue
        for m in re.finditer(r"(?<![\d.])(\d{2,3})(?!\d)", overall_seg):
            before = overall_seg[:m.start()]
            after = overall_seg[m.end():]
            if before and before[-1] in "-–—":
                continue
            if re.match(r"\s*分制", after) or re.search(r"(?:代码|送分码|系码|机构码)[^，。；、]{0,12}$", before) or re.search(r"满分\s*$", before):
                continue
            val = int(m.group(1))
            if 60 <= val <= 120:
                return val
    return None

def infer_test_policy(text: str) -> str:
    if not text:
        return "待核"
    lower = text.lower()
    if re.search(r"未列明[^；。]{0,12}强制要求|未明确是否必须", text):
        return "待核"
    no_waiver = bool(re.search(
        r"不可豁免|不提供豁免|无豁免|不能豁免|不豁免|不接受(?:任何)?豁免"
        r"|waivers?\s+(?:is\s+|are\s+)?not\s+available|no\s+waiver|not\s+waivable"
        r"|not\s+eligible\s+for\s+(?:a\s+)?waiver|cannot\s+be\s+waived|do\s+not\s+waive",
        lower,
    ))
    if no_waiver:
        if any(k in text for k in ["必需", "必须", "强制", "强烈优先", "必交"]) or "required" in lower:
            if not any(k in text for k in ["不要求", "不强制", "非必需", "非强制"]) and "not required" not in lower:
                return "必需"
        return "待核"
    cleaned = re.sub(r"豁免[^；。，,]{0,8}不适用", "", text)
    cleaned_en = re.sub(r"waivers?[^.;]{0,30}(?:not applicable|does not apply|do not apply)", "", cleaned, flags=re.I).lower()
    if any(k in cleaned for k in ["不要求", "无需", "不适用", "exempt", "免考"]):
        return "免除/不要求"
    if "自愿提交" in cleaned or "voluntary" in cleaned_en or "optional submission" in cleaned_en:
        return "可选/可豁免"
    if any(k in cleaned for k in ["可选", "optional", "不强制", "waiver", "可豁免", "非必需"]):
        return "可选/可豁免"
    if any(k in cleaned for k in ["必需", "必须", "required", "强制", "强烈优先"]):
        if "可选" in cleaned or "豁免" in cleaned:
            return "可选/可豁免"
        return "必需"
    if "待核" in cleaned or "未公开" in cleaned:
        return "待核"
    return "待核"

_APAC_NEG_WAIVER_RE = re.compile(
    r"不可豁免|不提供豁免|不能豁免|无豁免|no\s+waiver|waiver\s+(?:not\s+allowed|not\s+available)|not\s+waivable",
    re.I,
)


def infer_apac_test_policy(exam_text: str, lang_text: str) -> str:
    if exam_text:
        neg_waiver = bool(_APAC_NEG_WAIVER_RE.search(exam_text))
        if neg_waiver:
            if any(k in exam_text for k in ("必需", "必须", "required", "强制", "须")):
                return "必需"
            return "待核"
        if infer_test_policy(exam_text) == "可选/可豁免":
            return "可选/可豁免"
    return infer_test_policy(lang_text)

def infer_deadline_status(intake_text: str, deadline_text: str, eu_availability: str | None = None) -> str:
    if eu_availability == "closed":
        return "已截止"
    joined = f"{intake_text} {deadline_text}"
    if "已截止" in joined or "已关闭" in joined:
        return "已截止"
    today = datetime.date.today()
    # Explicit close date or range end date already in the past (no "已关闭" wording needed).
    for m in re.finditer(r"(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:23:\d{2}\s*(?:PT|ET|UTC)?\s*)?\s*(?:关闭|截止|结束)", joined):
        if m.group(1):
            yr = int(m.group(1))
        else:
            prior_years = re.findall(r"(20\d{2})\s*年", joined[:m.start()])
            yr = int(prior_years[-1]) if prior_years else today.year
        try:
            dt = datetime.date(yr, int(m.group(2)), int(m.group(3)))
        except ValueError:
            continue
        if dt < today:
            has_future_close = False
            for fm in re.finditer(r"截止\s*(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日|截止\s*(20\d{2})-(\d{1,2})-(\d{1,2})|(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:\d{1,2}:\d{2}\s*)?截止", joined):
                try:
                    if fm.group(4):
                        fdt = datetime.date(int(fm.group(4)), int(fm.group(5)), int(fm.group(6)))
                    elif fm.group(8):
                        fyr = int(fm.group(7)) if fm.group(7) else today.year
                        fdt = datetime.date(fyr, int(fm.group(8)), int(fm.group(9)))
                    else:
                        fyr = int(fm.group(1)) if fm.group(1) else today.year
                        fdt = datetime.date(fyr, int(fm.group(2)), int(fm.group(3)))
                except ValueError:
                    continue
                if fdt >= today:
                    has_future_close = True
                    break
            if not has_future_close:
                return "已截止"
    # Not recruiting in the current Fall 2027 cycle (next cohort later): not "当届有效".
    if re.search(r"(?:Fall\s*2027|2027\s*秋(?:季)?)[^。；]{0,12}(?:预计)?(?:不招生|不接收申请|不接受申请)", joined):
        return "待核"
    if "滚动" in joined or "rolling" in joined.lower():
        return "滚动招生"
    if "2027" in joined or "2026-" in joined or "2027-" in joined:
        return "开放/待核具体截点" if ("待核" in joined or "未公布" in joined) else "当届有效"
    return "待核"

def infer_discipline_tag(raw: str, name: str) -> str:
    # A named degree takes priority over incidental skills and career tracks in raw tags.
    # "stat" in "estate" and analytics coursework in retailing are not BA degrees.
    title = name.strip().lower()
    if re.search(r"^(?:master (?:in|of) management|mim)\s*(?:[（(](?:mim|mm|mmgt)[）)]|$)", title):
        return "管理与商业"
    if re.search(r"\bmanagement in retailing\b", title):
        return "管理与商业"
    if re.search(r"\b(?:mps|master of professional studies) in real estate\b", title):
        return "交叉商科/其他"
    if re.search(r"\b(?:ms|msc|master of science) in computer science\s*(?:[（(]m?s?cs[）)])?$", title):
        return "信息与科技管理"
    s = f"{raw} {name}".lower()
    if any(k in s for k in ["fin", "金融", "mif", "risk", "asset", "wealth", "fintech"]):
        return "金融与投资"
    if any(k in s for k in ["account", "tax", "audit", "会计", "税务", "审计"]):
        return "会计与税务"
    if any(k in s for k in ["econ", "经济", "econometric", "policy", "计量"]):
        return "经济学"
    if any(k in s for k in ["business analytics", "data", "quant", "stat", "math", "msba", "分析", "数据", "统计", "量化", "商业分析"]):
        return "商业分析与量化"
    if any(k in s for k in ["manage", "mim", "mba", "market", "strategy", "管理", "市场", "商业"]):
        return "管理与商业"
    if any(k in s for k in ["info", "computer", "ai", "信息", "计算"]):
        return "信息与科技管理"
    return "交叉商科/其他"

def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    schools_map: dict[str, dict[str, Any]] = {}
    programs_list: list[dict[str, Any]] = []
    rules_by_program: dict[str, list[dict[str, Any]]] = defaultdict(list)
    cases_list: list[dict[str, Any]] = []
    sources_map: dict[str, dict[str, Any]] = {}

    def register_sources(raw: str, title: str, checked: str, usage: str) -> list[str]:
        return [register_source(u, title, checked, usage) for u in source_urls(raw)]

    def register_source(url: str, title: str = "", checked: str = "", evidence_class: str = "official") -> str:
        u = url.strip()
        if not u or not u.startswith("http"):
            return ""
        sid = src_id_for_url(u)
        if sid not in sources_map:
            host = re.sub(r"^https?://", "", u).split("/")[0]
            sources_map[sid] = {
                "id": sid,
                "url": u,
                "host": host,
                "title": title or host,
                "checkedAt": checked or "",
                "uses": [],
                "evidenceClass": "unknown",
            }
        elif not sources_map[sid]["checkedAt"] and checked:
            sources_map[sid]["checkedAt"] = checked
        record = sources_map[sid]
        record["uses"] = sorted(set(record["uses"]) | {evidence_class})
        # A catalog entry alone says nothing about authority.
        host = record["host"].lower()
        if "case" in record["uses"]:
            record["evidenceClass"] = "case"
        elif "official" in record["uses"]:
            record["evidenceClass"] = "official"
        if host == "login.microsoftonline.com":
            record["evidenceClass"] = "unknown"
        if any(host == d or host.endswith("." + d) for d in (
            "reddit.com", "compassedu.hk", "xdf.cn", "chasedream.com", "jjl.cn",
            "quantnet.com", "sohu.com", "middlebury.cn", "beehiiv.com", "igo.cn",
            "gmatclub.com", "study-in-europe.net",
        )):
            record["evidenceClass"] = "third_party"
        return sid

    # ─────────────────────────────────────────────────────────
    # 1. NORTH AMERICA (data/nor_am)
    # ─────────────────────────────────────────────────────────
    na_root = RAW_BASE / "north-america"
    na_sources = json.load(open(na_root / "sources.json", encoding="utf-8"))
    for s in na_sources:
        register_sources(s.get("url", ""), s.get("host", ""), "2026-12", "official")

    na_schools = json.load(open(na_root / "schools.json", encoding="utf-8"))
    for s in na_schools:
        sid = s["id"]
        qs = (s.get("rankings") or {}).get("qs2027World") or {}
        usn = (s.get("rankings") or {}).get("usNews2027National") or {}
        ft_mim = (s.get("rankings") or {}).get("ft2026MiM") or {}
        ft_mif = (s.get("rankings") or {}).get("ft2026MiFPreExperience") or {}
        schools_map[sid] = {
            "id": sid,
            "nameEn": clean_name(s["name"]),
            "nameZh": clean_name(SCHOOL_ZH_NAMES.get(sid, "")),
            "shortName": "",
            "region": "北美",
            "country": s.get("country") or "美国",
            "departments": clean_text(s.get("businessSchoolOrDepartments")),
            "rankings": {
                "qs2027": qs.get("displayRank") or "待核",
                "qs2027Num": qs.get("rank"),
                "usNews2027": usn.get("displayRank") or "待核",
                "ftMiM2026": ft_mim.get("displayRank") or "未上榜",
                "ftMiF2026": ft_mif.get("displayRank") or "未上榜",
            },
            "branch": "nor_am",
            "lingnanSummary": "",
            "readingHint": "",
        }

    na_programs = json.load(open(na_root / "programs.json", encoding="utf-8"))
    for p in na_programs:
        sch = schools_map.get(p["schoolId"], {})
        ident = p.get("identity") or {}
        deliv = p.get("delivery") or {}
        curr = p.get("curriculum") or {}
        adm = p.get("admissions") or {}
        outc = p.get("outcomes") or {}
        rec = p.get("recommendation") or {}
        prov = p.get("provenance") or {}
        checked = prov.get("fieldsVerifiedAt") or prov.get("pageVerifiedAt") or ""
        sids = []
        for u in adm.get("sources") or []:
            sids.extend(register_sources(u, "", checked, "official"))
        if prov.get("sourceUrl"):
            sids.extend(register_sources(prov["sourceUrl"], "", checked, "official"))
        for u in outc.get("sources") or []:
            sids.extend(register_sources(u, "", checked, "official"))

        tuition_raw = clean_text(deliv.get("tuitionAndCosts2027"))
        ielts_min, ielts_sub = infer_ielts_min(clean_text(adm.get("englishProficiency")))
        toefl_min = infer_toefl_min(clean_text(adm.get("englishProficiency")))
        test_raw = clean_text(adm.get("standardizedTests"))
        dur_raw = clean_text(deliv.get("duration"))
        dl_raw = clean_text(adm.get("applicationRoundsAndDeadlines2027"))
        intake_raw = clean_text(deliv.get("intake"))
        disp_raw = clean_text(ident.get("discipline"))

        programs_list.append({
            "id": p["id"],
            "schoolId": p["schoolId"],
            "schoolNameEn": sch.get("nameEn", p["schoolId"]),
            "schoolNameZh": sch.get("nameZh", ""),
            "region": "北美",
            "country": sch.get("country", "美国"),
            "branch": "nor_am",
            "kind": "master",
            "name": p["name"],
            "nameZh": "",
            "aliases": [p["name"], sch.get("nameEn", ""), sch.get("nameZh", ""), disp_raw],
            "discipline": infer_discipline_tag(disp_raw, p["name"]),
            "disciplineRaw": disp_raw,
            "careerTracks": ident.get("careerTracks") or [],
            "degreeType": clean_text(ident.get("degreeType") or ident.get("cultivationType") or "授课型硕士"),
            "cultivationType": clean_text(ident.get("cultivationType") or "授课型硕士"),
            "route": "境外网申",
            "unit": clean_text(ident.get("college")),
            "tracks": [],
            "verificationStatus": clean_text(rec.get("infoStatus") or "待核验"),
            "focusLevel": clean_text(rec.get("level") or "待核验"),
            "riskNotes": clean_text(rec.get("riskNotes")),
            "intake": intake_raw,
            "deadlineStatus": infer_deadline_status(intake_raw, dl_raw),
            "durationText": dur_raw,
            "durationMonths": parse_duration_months(dur_raw),
            "campus": clean_text(deliv.get("campus")),
            "format": clean_text(deliv.get("format")),
            "teachingLanguage": "英语",
            "stem": clean_text(deliv.get("stem")),
            "tuition": parse_cny_tuition_wan(tuition_raw, "北美"),
            "tuitionRaw": tuition_raw,
            "admissions": {
                "gpaHard": clean_text((adm.get("gpa") or {}).get("hardRequirement")),
                "gpaCompetitive": clean_text((adm.get("gpa") or {}).get("competitiveReference")),
                "majorRestriction": clean_text(adm.get("undergraduateMajorRestriction")),
                "prerequisites": clean_text(adm.get("prerequisites")),
                "english": clean_text(adm.get("englishProficiency")),
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": test_raw,
                "testPolicy": infer_test_policy(test_raw),
                "research": clean_text(adm.get("researchAndThesis")),
                "internship": clean_text(adm.get("internshipAndWorkExperience")),
                "recommendations": clean_text(adm.get("recommendations")),
                "materials": clean_text(adm.get("otherMaterials")),
                "deadlines": dl_raw,
                "internationalEligibility": clean_text(adm.get("internationalStudentEligibility")),
                "lingnanPrep": clean_text(adm.get("lingnanFitAndPreparation")),
                "evidenceExcerpt": clean_text(adm.get("evidenceExcerpt")),
            },
            "curriculum": {
                "overview": clean_text(curr.get("courseworkAndQuantIntensity")),
                "practicum": clean_text(curr.get("practicumAndCapstone")),
                "classProfile": clean_text(curr.get("classProfile")),
            },
            "outcomes": {
                "evidenceType": clean_text(outc.get("evidenceType")),
                "industries": clean_text(outc.get("industries")),
                "roles": clean_text(outc.get("roles")),
                "employers": clean_text(outc.get("employers")),
                "regions": clean_text(outc.get("regions")),
                "salary": clean_text(outc.get("salaryAndBasis")),
                "summary": clean_text(outc.get("summary")),
            },
            "provenance": {
                "checkedAt": checked,
                "sourceUrl": prov.get("sourceUrl") or "",
                "sourceIds": sids,
                "ruleCount": 0,
                "caseCount": 0,
            },
            "events": [],
            "lingnan": None,
        })

    na_phd = json.load(open(na_root / "doctoral_programs.json", encoding="utf-8"))
    for p in na_phd:
        sch = schools_map.get(p["schoolId"], {})
        adm = p.get("admission") or {}
        fund = p.get("funding") or {}
        outc = p.get("outcomes") or {}
        prov = p.get("provenance") or {}
        checked = prov.get("fieldsVerifiedAt") or prov.get("pageVerifiedAt") or ""
        sids = []
        if prov.get("sourceUrl"):
            sids.extend(register_sources(prov["sourceUrl"], "", checked, "official"))
        disp_raw = clean_text(p.get("discipline"))
        elig = clean_text(adm.get("directBachelorEligibility"))
        ver_status = "待核验" if "待核" in elig else "已核验"
        ielts_min, ielts_sub = infer_ielts_min(clean_text(adm.get("englishProficiency")))
        toefl_min = infer_toefl_min(clean_text(adm.get("englishProficiency")))
        test_raw = clean_text(adm.get("standardizedTests"))
        programs_list.append({
            "id": p["id"],
            "schoolId": p["schoolId"],
            "schoolNameEn": sch.get("nameEn", p["schoolId"]),
            "schoolNameZh": sch.get("nameZh", ""),
            "region": "北美",
            "country": sch.get("country", "美国"),
            "branch": "nor_am",
            "kind": "doctoral",
            "name": p["name"],
            "nameZh": "",
            "aliases": [p["name"], sch.get("nameEn", ""), sch.get("nameZh", ""), disp_raw, "PhD", "直博"],
            "discipline": infer_discipline_tag(disp_raw, p["name"]),
            "disciplineRaw": disp_raw,
            "careerTracks": ["学术研究／博士"],
            "degreeType": "本科直博（PhD）",
            "cultivationType": "本科直博（PhD）",
            "route": "本科直博",
            "unit": clean_text(p.get("college")),
            "tracks": [],
            "verificationStatus": ver_status,
            "focusLevel": "有条件关注" if ver_status == "已核验" else "待核验",
            "riskNotes": elig if "待核" in elig else "",
            "intake": "2027 Fall（待核具体开网）",
            "deadlineStatus": infer_deadline_status("", clean_text(adm.get("deadline2027"))),
            "durationText": "通常 5–6 年（PhD）",
            "durationMonths": 60,
            "campus": sch.get("country", "美国"),
            "format": "全日制博士（直博）",
            "teachingLanguage": "英语",
            "stem": "",
            "tuition": phd_tuition_from_funding(fund),
            "tuitionRaw": clean_text(fund.get("tuitionWaiverAndStipend")) or clean_text(fund.get("guaranteeAndDuration")),
            "admissions": {
                "gpaHard": clean_text(adm.get("gpaRequirement")),
                "gpaCompetitive": "",
                "majorRestriction": elig,
                "prerequisites": clean_text(adm.get("prerequisites")),
                "english": clean_text(adm.get("englishProficiency")),
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": test_raw,
                "testPolicy": infer_test_policy(test_raw),
                "research": clean_text(adm.get("researchAndWriting")),
                "internship": "",
                "recommendations": clean_text(adm.get("academicRecommendations")),
                "materials": clean_text(adm.get("supervisorContactPolicy")),
                "deadlines": clean_text(adm.get("deadline2027")),
                "internationalEligibility": elig,
                "lingnanPrep": clean_text(adm.get("lingnanResearchFit")),
                "evidenceExcerpt": clean_text(p.get("researchAreas")),
            },
            "curriculum": {
                "overview": clean_text(p.get("researchAreas")),
                "practicum": clean_text(fund.get("guaranteeAndDuration")),
                "classProfile": "",
            },
            "outcomes": {
                "evidenceType": "官方PhD placement",
                "industries": "高校教职／研究机构",
                "roles": "",
                "employers": "",
                "regions": "",
                "salary": "",
                "summary": clean_text(outc.get("academicPlacement")),
            },
            "provenance": {
                "checkedAt": checked,
                "sourceUrl": prov.get("sourceUrl") or "",
                "sourceIds": sids,
                "ruleCount": 0,
                "caseCount": 0,
            },
            "events": [],
            "lingnan": None,
        })

    # ─────────────────────────────────────────────────────────
    # 2. EUROPE (data/europe) — includes atomic rules + cases!
    # ─────────────────────────────────────────────────────────
    eu_root = RAW_BASE / "europe"
    eu_sources = json.load(open(eu_root / "sources.json", encoding="utf-8"))
    for s in eu_sources:
        register_sources(s.get("url", ""), s.get("host", ""), "2026-12-14", "catalog")

    eu_schools = json.load(open(eu_root / "schools.json", encoding="utf-8"))
    for s in eu_schools:
        sid = s["id"]
        eu_ext = s.get("europe") or {}
        qs = (s.get("rankings") or {}).get("qs2027World") or {}
        ft_mim = (s.get("rankings") or {}).get("ft2026MiM") or {}
        ft_mif = (s.get("rankings") or {}).get("ft2026MiFPreExperience") or {}
        schools_map[sid] = {
            "id": sid,
            "nameEn": clean_name(s["name"]),
            "nameZh": clean_name(eu_ext.get("chineseName")) or SCHOOL_ZH_NAMES.get(sid, ""),
            "shortName": "",
            "region": "欧洲",
            "country": s.get("country") or "欧洲",
            "departments": clean_text(s.get("businessSchoolOrDepartments")),
            "rankings": {
                "qs2027": qs.get("displayRank") or "待核",
                "qs2027Num": qs.get("rank"),
                "usNews2027": "不适用",
                "ftMiM2026": ft_mim.get("displayRank") or "待核",
                "ftMiF2026": ft_mif.get("displayRank") or "待核",
            },
            "branch": "europe",
            "lingnanSummary": clean_text(eu_ext.get("lingnanEvidence")),
            "readingHint": clean_text(eu_ext.get("workVisa")),
        }

    # Index EU atomic rules
    eu_rules = json.load(open(eu_root / "application_rules.json", encoding="utf-8"))
    for r in eu_rules:
        pid = r.get("programId")
        if not pid:
            continue
        r_sids = []
        for u in r.get("sources") or []:
            r_sids.extend(register_sources(u, r.get("sourceTitle", ""), r.get("checkedOn", ""), "official"))
        rules_by_program[pid].append({
            "id": r["id"],
            "programId": pid,
            "category": r.get("category") or "其他",
            "requirementLevel": r.get("requirementLevel") or "待核实",
            "evidenceClass": r.get("evidenceClass") or "官方硬性要求",
            "title": r.get("title") or "",
            "detail": r.get("detail") or "",
            "studentField": r.get("studentField") or "",
            "comparison": r.get("comparison") or "MANUAL_REVIEW",
            "thresholdNumber": r.get("thresholdNumber"),
            "thresholdUnit": r.get("thresholdUnit"),
            "thresholdText": r.get("thresholdText"),
            "alternativeGroup": r.get("alternativeGroup"),
            "alternativeOption": r.get("alternativeOption"),
            "applicability": r.get("applicability") or "",
            "isAdmissionGate": bool((r.get("reconciliation") or {}).get("isAdmissionGate")),
            "checkedOn": r.get("checkedOn") or "",
            "sourceSection": r.get("sourceSection") or "",
            "sourceIds": r_sids,
        })

    # Index EU anonymized cases & partnerships
    eu_cases = json.load(open(eu_root / "cases_and_partnerships.json", encoding="utf-8"))
    case_count_by_prog: Counter[str] = Counter()
    for c in eu_cases:
        pid = c.get("programId") or ""
        confirmed = bool(pid and c.get("evidenceType") in {"案例", "第三方机构录取案例"}
                         and c.get("verificationStatus") in {"已核实", "已核对公开自报", "已核对公开披露"})
        c_sids = []
        for u in c.get("sources") or []:
            c_sids.extend(register_sources(u, "公开案例或合作参考", c.get("verifiedAt", ""), "case"))
        cases_list.append({
            "id": c["id"],
            "schoolId": c.get("schoolId") or "",
            "programId": pid,
            "candidateProgramId": c.get("candidateProgramId") or "",
            "isProgramCase": confirmed,
            "thirdParty": "第三方" in (c.get("evidenceClass") or "")
                          or any(sources_map[sid]["evidenceClass"] == "third_party" for sid in c_sids),
            "evidenceType": c.get("evidenceType") or "案例",
            "verificationStatus": c.get("verificationStatus") or "待核",
            "relationshipType": c.get("relationshipType") or "",
            "resultStatus": c.get("resultStatus") or "",
            "summary": clean_text(c.get("summary")),
            "undergraduateBackground": clean_text(c.get("undergraduateBackground")),
            "academicScore": clean_text(c.get("academicScore")),
            "languages": clean_text(c.get("languages")),
            "standardizedTests": clean_text(c.get("standardizedTests")),
            "experience": clean_text(c.get("experience")),
            "verifiedAt": c.get("verifiedAt") or "",
            "sourceIds": c_sids,
            "anonymized": True,
        })
        if confirmed:
            case_count_by_prog[pid] += 1

    eu_programs = json.load(open(eu_root / "programs.json", encoding="utf-8"))
    for p in eu_programs:
        sch = schools_map.get(p["schoolId"], {})
        ident = p.get("identity") or {}
        deliv = p.get("delivery") or {}
        curr = p.get("curriculum") or {}
        adm = p.get("admissions") or {}
        outc = p.get("outcomes") or {}
        rec = p.get("recommendation") or {}
        prov = p.get("provenance") or {}
        eu_ext = p.get("europe") or {}
        checked = prov.get("fieldsVerifiedAt") or prov.get("pageVerifiedAt") or ""
        sids = []
        for u in adm.get("sources") or []:
            sids.extend(register_sources(u, "", checked, "official"))
        if prov.get("sourceUrl"):
            sids.extend(register_sources(prov["sourceUrl"], "", checked, "official"))
        tuition_raw = clean_text(deliv.get("tuitionAndCosts2027"))
        ielts_min, ielts_sub = infer_ielts_min(clean_text(adm.get("englishProficiency")))
        toefl_min = infer_toefl_min(clean_text(adm.get("englishProficiency")))
        test_raw = clean_text(adm.get("standardizedTests"))
        dur_raw = clean_text(deliv.get("duration"))
        dl_raw = clean_text(adm.get("applicationRoundsAndDeadlines2027"))
        intake_raw = clean_text(deliv.get("intake"))
        disp_raw = clean_text(ident.get("discipline"))
        pid = p["id"]
        ln = eu_ext.get("lingnan") or None
        lingnan_obj = None
        if ln and any(clean_text(ln.get(k)) for k in ["relationshipSummary", "caseSummary", "fitAnalysis"]):
            lingnan_obj = {
                "supported": any("lingnan.sysu.edu.cn/" in clean_text(ln.get(k))
                                 for k in ("relationshipSummary", "evidenceStatus"))
                             and not clean_text(ln.get("evidenceStatus")).startswith("未核实"),
                "relationship": clean_text(ln.get("relationshipSummary")),
                "caseSummary": clean_text(ln.get("caseSummary")),
                "fitAnalysis": clean_text(ln.get("fitAnalysis")),
                "evidenceStatus": clean_text(ln.get("evidenceStatus")),
            }

        programs_list.append({
            "id": pid,
            "schoolId": p["schoolId"],
            "schoolNameEn": sch.get("nameEn", p["schoolId"]),
            "schoolNameZh": sch.get("nameZh", ""),
            "region": "欧洲",
            "country": sch.get("country", "欧洲"),
            "branch": "europe",
            "kind": "master",
            "name": p["name"],
            "nameZh": "",
            "aliases": [p["name"], clean_text(eu_ext.get("nameAsPublished")), sch.get("nameEn", ""), sch.get("nameZh", ""), disp_raw],
            "discipline": infer_discipline_tag(disp_raw, p["name"]),
            "disciplineRaw": disp_raw,
            "careerTracks": ident.get("careerTracks") or [],
            "degreeType": clean_text(ident.get("degreeType") or "授课型硕士"),
            "cultivationType": clean_text(ident.get("cultivationType") or "授课型硕士"),
            "route": "境外网申",
            "unit": clean_text(ident.get("college")),
            "tracks": [],
            "verificationStatus": clean_text(rec.get("infoStatus") or "待核验"),
            "focusLevel": clean_text(rec.get("level") or "待核验"),
            "riskNotes": clean_text(rec.get("riskNotes")),
            "intake": intake_raw,
            "deadlineStatus": infer_deadline_status(intake_raw, dl_raw, eu_ext.get("intakeAvailability")),
            "durationText": dur_raw,
            "durationMonths": eu_ext.get("durationMonths") or parse_duration_months(dur_raw),
            "campus": clean_text(deliv.get("campus")),
            "format": clean_text(deliv.get("format")),
            "teachingLanguage": "英语" if "英语" in clean_text(deliv.get("format")) else "待核",
            "stem": "",
            "tuition": parse_cny_tuition_wan(tuition_raw, "欧洲"),
            "tuitionRaw": tuition_raw,
            "admissions": {
                "gpaHard": clean_text((adm.get("gpa") or {}).get("hardRequirement")),
                "gpaCompetitive": clean_text((adm.get("gpa") or {}).get("competitiveReference")),
                "majorRestriction": clean_text(adm.get("undergraduateMajorRestriction")),
                "prerequisites": clean_text(adm.get("prerequisites")),
                "english": clean_text(adm.get("englishProficiency")),
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": test_raw,
                "testPolicy": infer_test_policy(test_raw),
                "research": clean_text(adm.get("researchAndThesis")),
                "internship": clean_text(adm.get("internshipAndWorkExperience")),
                "recommendations": clean_text(adm.get("recommendations")),
                "materials": clean_text(adm.get("otherMaterials")),
                "deadlines": dl_raw,
                "internationalEligibility": clean_text(adm.get("internationalStudentEligibility")),
                "lingnanPrep": clean_text(adm.get("lingnanFitAndPreparation")),
                "evidenceExcerpt": clean_text(adm.get("evidenceExcerpt")),
            },
            "curriculum": {
                "overview": clean_text(curr.get("courseworkAndQuantIntensity")),
                "practicum": clean_text(curr.get("practicumAndCapstone")),
                "classProfile": clean_text(curr.get("classProfile")),
            },
            "outcomes": {
                "evidenceType": clean_text(outc.get("evidenceType")),
                "industries": clean_text(outc.get("industries")),
                "roles": clean_text(outc.get("roles")),
                "employers": clean_text(outc.get("employers")),
                "regions": clean_text(outc.get("regions")),
                "salary": clean_text(outc.get("salaryAndBasis")),
                "summary": clean_text(outc.get("summary")),
            },
            "provenance": {
                "checkedAt": checked,
                "sourceUrl": prov.get("sourceUrl") or "",
                "sourceIds": sids,
                "ruleCount": len(rules_by_program.get(pid, [])),
                "caseCount": case_count_by_prog.get(pid, 0),
            },
            "events": [],
            "lingnan": lingnan_obj,
        })

    eu_phd = json.load(open(eu_root / "doctoral_programs.json", encoding="utf-8"))
    for p in eu_phd:
        sch = schools_map.get(p["schoolId"], {})
        adm = p.get("admission") or {}
        fund = p.get("funding") or {}
        outc = p.get("outcomes") or {}
        prov = p.get("provenance") or {}
        checked = prov.get("fieldsVerifiedAt") or prov.get("pageVerifiedAt") or ""
        sids = []
        if prov.get("sourceUrl"):
            sids.extend(register_sources(prov["sourceUrl"], "", checked, "official"))
        disp_raw = clean_text(p.get("discipline"))
        elig = clean_text(adm.get("directBachelorEligibility"))
        ver_status = "待核验" if "待核" in elig else "已核验"
        ielts_min, ielts_sub = infer_ielts_min(clean_text(adm.get("englishProficiency")))
        toefl_min = infer_toefl_min(clean_text(adm.get("englishProficiency")))
        pid = p["id"]
        programs_list.append({
            "id": pid,
            "schoolId": p["schoolId"],
            "schoolNameEn": sch.get("nameEn", p["schoolId"]),
            "schoolNameZh": sch.get("nameZh", ""),
            "region": "欧洲",
            "country": sch.get("country", "欧洲"),
            "branch": "europe",
            "kind": "doctoral",
            "name": p["name"],
            "nameZh": "",
            "aliases": [p["name"], sch.get("nameEn", ""), sch.get("nameZh", ""), disp_raw, "PhD", "直博"],
            "discipline": infer_discipline_tag(disp_raw, p["name"]),
            "disciplineRaw": disp_raw,
            "careerTracks": ["学术研究／博士"],
            "degreeType": "本科直博（PhD）",
            "cultivationType": "本科直博（PhD）",
            "route": "本科直博",
            "unit": clean_text(p.get("college")),
            "tracks": [],
            "verificationStatus": ver_status,
            "focusLevel": "重点关注" if ver_status == "已核验" else "待核验",
            "riskNotes": "",
            "intake": "2027/28",
            "deadlineStatus": infer_deadline_status("", clean_text(adm.get("deadline2027"))),
            "durationText": "通常 3–5 年（PhD）",
            "durationMonths": 48,
            "campus": sch.get("country", "欧洲"),
            "format": "全日制博士（直博）",
            "teachingLanguage": "英语",
            "stem": "",
            "tuition": phd_tuition_from_funding(fund),
            "tuitionRaw": clean_text(fund.get("tuitionWaiverAndStipend")) or clean_text(fund.get("guaranteeAndDuration")),
            "admissions": {
                "gpaHard": clean_text(adm.get("gpaRequirement")),
                "gpaCompetitive": "",
                "majorRestriction": elig,
                "prerequisites": clean_text(adm.get("prerequisites")),
                "english": clean_text(adm.get("englishProficiency")),
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": clean_text(adm.get("standardizedTests")),
                "testPolicy": infer_test_policy(clean_text(adm.get("standardizedTests"))),
                "research": clean_text(adm.get("researchAndWriting")),
                "internship": "",
                "recommendations": clean_text(adm.get("academicRecommendations")),
                "materials": clean_text(adm.get("supervisorContactPolicy")),
                "deadlines": clean_text(adm.get("deadline2027")),
                "internationalEligibility": elig,
                "lingnanPrep": clean_text(adm.get("lingnanResearchFit")),
                "evidenceExcerpt": clean_text(p.get("researchAreas")),
            },
            "curriculum": {
                "overview": clean_text(p.get("researchAreas")),
                "practicum": clean_text(fund.get("guaranteeAndDuration")),
                "classProfile": "",
            },
            "outcomes": {
                "evidenceType": "官方PhD placement",
                "industries": "高校教职／研究机构",
                "roles": "",
                "employers": "",
                "regions": "",
                "salary": "",
                "summary": clean_text(outc.get("academicPlacement")),
            },
            "provenance": {
                "checkedAt": checked,
                "sourceUrl": prov.get("sourceUrl") or "",
                "sourceIds": sids,
                "ruleCount": len(rules_by_program.get(pid, [])),
                "caseCount": case_count_by_prog.get(pid, 0),
            },
            "events": [],
            "lingnan": None,
        })

    # ─────────────────────────────────────────────────────────
    # 3. ASIA-PACIFIC (data/entry + data/details)
    # ─────────────────────────────────────────────────────────
    ao_root = RAW_BASE
    # School names / regions come from data/discovery — the same lookup build_unified_data.py does.
    ao_region_by_id: dict[str, str] = {}
    with open(ao_root / "discovery" / "programs.csv", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            ao_region_by_id.setdefault(r["范围ID"].strip(), r["地区"].strip())
    ao_zh_by_id: dict[str, str] = {}
    with open(ao_root / "discovery" / "units.csv", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            ao_zh_by_id.setdefault(r["ID"].strip(), r["学校"].strip())
    ao_zh_by_id.update(AO_SCHOOL_ZH_OVERRIDES)

    with open(ao_root / "entry" / "schools.csv", encoding="utf-8-sig") as f:
        ao_schools_csv = list(csv.DictReader(f))
    for r in ao_schools_csv:
        sid = r["ID"].strip()
        en, short = AO_SCHOOL_NAMES.get(sid, (r["学校检索名"], r["学校检索名"]))
        zh = ao_zh_by_id.get(sid) or r["学校检索名"]
        region = ao_region_by_id.get(sid) or AO_REGION_FALLBACK.get(sid, "大陆")
        schools_map[sid.lower()] = {
            "id": sid.lower(),
            "nameEn": en,
            "nameZh": zh,
            "shortName": short,
            "region": region,
            "country": AO_COUNTRY_BY_REGION.get(region, "中国大陆"),
            "departments": "",
            "rankings": {
                "qs2027": "待核",
                "qs2027Num": None,
                "usNews2027": "不适用",
                "ftMiM2026": "待核",
                "ftMiF2026": "待核",
            },
            "branch": "asia-oceania",
            "lingnanSummary": "",
            "readingHint": f"{clean_text(r.get('阅读提示'))} {clean_text(r.get('核验提醒'))}".strip(),
        }

    # Index names.csv & tracks.csv
    names_idx: dict[tuple[str, str, str], dict[str, str]] = {}
    with open(ao_root / "entry" / "names.csv", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            names_idx[(r["ID"].strip(), r["招生单位或入口"].strip(), r["项目或专业"].strip())] = r

    tracks_idx: dict[tuple[str, str, str, str], list[str]] = defaultdict(list)
    with open(ao_root / "entry" / "tracks.csv", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            key = (r["ID"].strip(), r["招生单位或入口"].strip(), r["项目或专业"].strip(), r["路径"].strip())
            t = r.get("方向或培养选项", "").strip()
            if t and t not in tracks_idx[key]:
                tracks_idx[key].append(t)

    if __package__:
        from .apac_display import route_sections, scoped_path, teaching_language, unit_quote
        from .unified.asia_oceania import route_types, route_fields
        from .unified.asia_review import evidence_status
    else:
        from apac_display import route_sections, scoped_path, teaching_language, unit_quote
        from unified.asia_oceania import route_types, route_fields
        from unified.asia_review import evidence_status

    # Index evidence.json (Stage 4 detailed fields!)
    ev_list = json.loads((ao_root / "details" / "evidence.json").read_text(encoding="utf-8"))
    ev_idx: dict[tuple[str, str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for ev in ev_list:
        k = ev.get("key") or []
        if len(k) == 4 and not ev.get("reviewOnly"):
            ev_idx[(k[0], k[1], k[2], k[3])].append(ev)

    with open(ao_root / "entry" / "programs.csv", encoding="utf-8-sig") as f:
        ao_progs = list(csv.DictReader(f))

    for idx, r in enumerate(ao_progs):
        sc_code = r["ID"].strip()
        unit = r["招生单位或入口"].strip()
        prog_name = r["项目或专业"].strip()
        route = r["路径"].strip()
        sch_id = sc_code.lower()
        sch = schools_map.get(sch_id, {})
        region = sch.get("region", "大陆")

        nm = names_idx.get((sc_code, unit, prog_name), {})
        name_en = clean_text(nm.get("英文检索名"))
        name_zh = clean_text(nm.get("中文检索名")) or prog_name
        short_nm = clean_text(nm.get("简称"))
        tracks = tracks_idx.get((sc_code, unit, prog_name, route), [])
        evs = ev_idx.get((sc_code, unit, prog_name, route), [])

        merged_fields: dict[str, list[str]] = defaultdict(list)
        events: list[dict[str, str]] = []
        sids: list[str] = []
        checked = clean_text(r.get("查阅日"))
        base_url = clean_text(r.get("来源"))
        if base_url:
            sids.extend(register_sources(base_url, f"{sch.get('nameZh','')} {prog_name}", checked, "official"))

        sections = []
        if scoped_path(route):
            sections = route_sections([
                {"routeType": kind, "eventLines": [
                    " ".join(filter(None, [evt["label"], evt["date"], evt.get("time"), evt.get("zone")]))
                    for ev in evs if route_fields(ev, kind) for evt in ev.get("events", [])
                ], "details": {"originalPath": route, "evidenceFields": [
                    {**fields, "_scope": ev["scope"]} for ev in evs
                    if (fields := route_fields(ev, kind))
                ]}} for kind in route_types(route)
            ])
        for ev in evs:
            ev_url = clean_text(ev.get("source"))
            ev_chk = clean_text(ev.get("checked")) or checked
            if ev_url:
                sids.extend(register_sources(ev_url, ev.get("section", ""), ev_chk, "official"))
            for fk, fv in (ev.get("fields") or {}).items():
                if sections and fk not in {"学费", "学制", "学位类型", "校区", "修读", "授课语言"}:
                    continue
                if clean_text(fv) and clean_text(fv) not in merged_fields[fk]:
                    merged_fields[fk].append(clean_text(fv))
            for evt in ([] if sections else ev.get("events") or []):
                events.append({
                    "label": clean_text(evt.get("label")),
                    "date": clean_text(evt.get("date")),
                    "time": clean_text(evt.get("time")),
                    "zone": clean_text(evt.get("zone")),
                })
            if ev_chk > checked:
                checked = ev_chk

        def mf(*keys: str) -> str:
            parts = []
            for k in keys:
                parts.extend(merged_fields.get(k, []))
            return "；".join(dict.fromkeys(parts))

        pid = f"ao.{hashlib.sha1(f'{sc_code}|{unit}|{prog_name}|{route}'.encode('utf-8')).hexdigest()[:12]}"
        tuition_raw = mf("学费") or mf("学分单价")
        tuition = unit_quote(tuition_raw)
        if "/项目" in tuition_raw and "待" not in tuition_raw:
            tuition = parse_cny_tuition_wan(tuition_raw, region)
            tuition["note"] = tuition_raw
        lang_raw = mf("语言")
        exam_raw = mf("统考初试", "考试", "考核", "考试方式")
        ielts_min, ielts_sub = infer_ielts_min(lang_raw)
        toefl_min = infer_toefl_min(lang_raw)
        sids = list(dict.fromkeys(sids))
        # Keep scoped alternatives out of numeric eligibility thresholds.
        def scoped_notes(pattern: str) -> str:
            notes = []
            for ev in evs:
                for key, value in ev["fields"].items():
                    if key not in merged_fields or not re.search(pattern, key):
                        continue
                    status = "已核验" if evidence_status(ev) == "verified" else "待核验"
                    refs = [str(sids.index(src_id_for_url(u)) + 1) for u in source_urls(ev.get("source"))]
                    citation = "来源 " + "、".join(refs) if refs else "来源待核"
                    notes.append(f"【{ev['scope']} · {status} · {key} · {citation}】{value}")
            return "；".join(dict.fromkeys(notes))

        english_notes = scoped_notes("英语|截止与语言|^语言|标化和语言")
        dur_raw = mf("学制")
        is_doc = "直博" in route or "硕博" in route
        dl_text = "；".join(f"{e['label']} {e['date']} {e['time']}" for e in events)
        # Display annotations must never change deadline eligibility.
        status_text = dl_text or mf("截止", "申请窗口", "时间", "申请轮次")
        extra_dates = scoped_notes("四轮申请截止|全日制轮次|学制与轮次|截止与语言|材料与截止|资格与申请窗口")
        dl_text = "；".join(filter(None, [status_text, extra_dates]))
        reviewed = evs and all(evidence_status(ev) == "verified" for ev in evs)
        ver_status = "已核验" if reviewed else "待核验"
        display_title = f"{name_en} ({name_zh})" if name_en and name_en != name_zh else name_zh

        programs_list.append({
            "id": pid,
            "schoolId": sch_id,
            "schoolNameEn": sch.get("nameEn", sc_code),
            "schoolNameZh": sch.get("nameZh", sc_code),
            "region": region,
            "country": sch.get("country", "中国大陆"),
            "branch": "asia-oceania",
            "kind": "doctoral" if is_doc else "master",
            "name": name_en or prog_name,
            "nameZh": name_zh,
            "aliases": list(dict.fromkeys([prog_name, name_en, name_zh, short_nm, sch.get("nameZh", ""), sch.get("nameEn", ""), sch.get("shortName", "")] + tracks)),
            "discipline": infer_discipline_tag(prog_name, display_title),
            "disciplineRaw": prog_name,
            "careerTracks": ["学术研究／博士"] if is_doc else ["金融／经济／商科"],
            "degreeType": mf("学位类型") or ("本科直博" if "直博" in route else ("学术型硕士" if "学硕" in route else ("专业型硕士" if "专硕" in route else "硕士"))),
            "cultivationType": route,
            "route": route,
            "unit": unit,
            "tracks": tracks,
            "verificationStatus": ver_status,
            "focusLevel": "重点关注" if (sc_code in AO_FOCUS_SCHOOLS and evs) else ("有条件关注" if evs else "待核验"),
            "riskNotes": mf("截止冲突"),
            "intake": clean_text(r.get("适用期")) + (" " + mf("入学季") if mf("入学季") else ""),
            "deadlineStatus": infer_deadline_status(clean_text(r.get("适用期")), status_text),
            "durationText": dur_raw or "待核",
            "durationMonths": parse_duration_months(dur_raw),
            "campus": mf("校区") or region,
            "format": mf("修读") or route,
            "teachingLanguage": teaching_language(mf("授课语言"), clean_text(r.get("说明"))),
            "stem": "",
            "tuition": tuition,
            "tuitionRaw": tuition_raw,
            "hasApacDetails": bool(evs),
            **({"routeRequirements": sections} if sections else {}),
            "admissions": {
                "gpaHard": mf("学历", "成绩") or ("" if sections else clean_text(r.get("说明"))),
                "gpaCompetitive": "",
                "majorRestriction": mf("背景", "范围", "限报") or ("" if sections else clean_text(r.get("说明"))),
                "prerequisites": "",
                "english": english_notes,
                "ieltsMin": ielts_min,
                "ieltsSubMin": ielts_sub,
                "toeflMin": toefl_min,
                "standardizedTests": exam_raw,
                "testPolicy": "按路径核对" if sections else infer_apac_test_policy(exam_raw, lang_raw),
                "research": "",
                "internship": "",
                "recommendations": mf("推荐"),
                "materials": mf("材料", "补件", "条件补件", "入口"),
                "deadlines": dl_text,
                "internationalEligibility": mf("范围"),
                "lingnanPrep": "注意：本院申请人需优先核对本院专用条款。" if sc_code == "S34" else "",
                "evidenceExcerpt": "" if sections else clean_text(r.get("说明")),
            },
            "curriculum": {
                "overview": "；".join(filter(None, [
                    mf("开课", "学分", "联合培养", "方向规则", "版本"), scoped_notes("^课程"),
                ])),
                "practicum": mf("后续选拔", "复试"),
                "classProfile": "",
            },
            "outcomes": {
                "evidenceType": "待核",
                "industries": "",
                "roles": "",
                "employers": "",
                "regions": region,
                "salary": "",
                "summary": "",
            },
            "provenance": {
                "checkedAt": checked,
                "sourceUrl": base_url,
                "sourceIds": sids,
                "ruleCount": 0,
                "caseCount": 0,
            },
            "events": events,
            "lingnan": {"supported": True, "relationship": "岭南学院本院/同校路径", "caseSummary": "", "fitAnalysis": clean_text(r.get("说明")), "evidenceStatus": "官方通知"} if sc_code == "S34" else None,
        })

    for program in programs_list:
        prov = program["provenance"]
        urls = source_urls(prov["sourceUrl"])
        prov["sourceUrl"] = urls[0] if urls else ""
        prov["sourceIds"] = list(dict.fromkeys(
            [src_id_for_url(u) for u in urls] + prov["sourceIds"]
        ))

    if __package__:
        from .hk_study_dates import apply_hk_dates
    else:
        from hk_study_dates import apply_hk_dates
    apply_hk_dates(programs_list, sources_map)

    # Write canonical files
    schools_out = sorted(schools_map.values(), key=lambda x: (x["region"], x["nameEn"]))
    stats = {
        "generatedAt": date.today().isoformat(),
        "schoolCount": len(schools_out),
        "programCount": len(programs_list),
        "masterCount": sum(1 for p in programs_list if p["kind"] == "master"),
        "doctoralCount": sum(1 for p in programs_list if p["kind"] == "doctoral"),
        "verifiedCount": sum(1 for p in programs_list if p["verificationStatus"] == "已核验"),
        "ruleCount": sum(len(v) for v in rules_by_program.values()),
        "caseCount": sum(case_count_by_prog.values()),
        "sourceCount": len(sources_map),
        "byRegion": dict(Counter(p["region"] for p in programs_list)),
        "byCountry": dict(Counter(p["country"] for p in programs_list)),
        "byDiscipline": dict(Counter(p["discipline"] for p in programs_list)),
        "byBranch": dict(Counter(p["branch"] for p in programs_list)),
    }

    (OUT_DIR / "schools.json").write_text(json.dumps(schools_out, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "programs.json").write_text(json.dumps(programs_list, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "rules.json").write_text(json.dumps(dict(rules_by_program), ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "cases.json").write_text(json.dumps(cases_list, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "sources.json").write_text(json.dumps(sources_map, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=== Canonical dataset built successfully ===")
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    for fn in ["schools.json", "programs.json", "rules.json", "cases.json", "sources.json", "stats.json"]:
        sz = (OUT_DIR / fn).stat().st_size / 1024
        print(f"  {fn}: {sz:.1f} KB")

if __name__ == "__main__":
    main()
