import json
from pathlib import Path

import pytest

from scripts.build_canonical import infer_test_policy

ROOT = Path(__file__).resolve().parents[1]

RICE_TEXT = "必需：经济系要求所有申请者提交 GRE General Test（3 年内有效，最迟入学前一年 12 月考试，不可豁免）；不接受 GMAT。"
GATECH_TEXT = "必须提交 GRE 或 GMAT（不提供豁免；接受已过期成绩）"
UCSD_TEXT = "官网未强制要求（2026 级平均 GRE 335，可自愿提交）"
NTU_TEXT = "岭院申请人须GMAT或GRE普通考试，申请时五年内。南洋理工SPMS特定豁免不适用；2024年1月1日起参加的GMAT、GRE、托福及雅思须线下考试"


@pytest.mark.parametrize(
    "text",
    [
        RICE_TEXT,
        GATECH_TEXT,
        "GRE or GMAT required; waiver not available",
        "GMAT/GRE required (waivers are not available)",
        "GRE is required and not waivable",
        "必须提交 GMAT 或 GRE，无豁免",
        "必须提交 GMAT 或 GRE，不能豁免",
    ],
)
def test_negated_waiver_is_not_optional(text):
    assert infer_test_policy(text) == "必需"


@pytest.mark.parametrize(
    "text",
    [
        "不接受豁免",
        "GRE或GMAT均可；无最低分数要求但不可豁免",
        "Waivers are not available for this requirement",
    ],
)
def test_negated_waiver_without_required_keyword_is_pending(text):
    assert infer_test_policy(text) not in ("可选/可豁免", "免除/不要求")


@pytest.mark.parametrize(
    "text",
    [
        NTU_TEXT,
        "该项目的考试豁免不适用",
        "Waiver does not apply to this program",
    ],
)
def test_waiver_not_applicable_is_not_exemption(text):
    assert infer_test_policy(text) != "免除/不要求"


def test_waiver_not_applicable_with_required_exam_is_required():
    assert infer_test_policy("GMAT 豁免不适用，必须提交 GRE") == "必需"


@pytest.mark.parametrize(
    "text",
    [
        UCSD_TEXT,
        "GMAT/GRE 自愿提交",
        "GRE scores are voluntary for all applicants",
        "Optional submission of GMAT scores is encouraged",
    ],
)
def test_voluntary_submission_is_optional(text):
    assert infer_test_policy(text) == "可选/可豁免"


@pytest.mark.parametrize(
    "text",
    [
        "官网未列明强制要求",
        "官网项目页未列明 GRE/GMAT 强制要求（以申请系统为准）",
        "可选（招生页未列明强制要求，以申请系统为准）",
        "未明确是否必须提交 GMAT/GRE",
    ],
)
def test_unspecified_mandatory_requirement_is_pending(text):
    assert infer_test_policy(text) == "待核"


@pytest.mark.parametrize(
    "text,expected",
    [
        ("不要求 GMAT 或 GRE（可自愿提交）", "免除/不要求"),
        ("GRE General Test不要求（可自愿提交）", "免除/不要求"),
        ("GMAT不适用", "免除/不要求"),
        ("无需提交 GMAT/GRE", "免除/不要求"),
        ("可选（Optional）：不强制要求GMAT或GRE", "可选/可豁免"),
        ("必须提交GMAT或GRE，符合以下条件可豁免", "可选/可豁免"),
        ("强制要求GRE General Test", "必需"),
        ("GRE Verbal和Quant各≥155 required", "必需"),
        ("", "待核"),
        ("待核验", "待核"),
    ],
)
def test_existing_policies_unchanged(text, expected):
    assert infer_test_policy(text) == expected


def test_rebuilt_snapshot_sample_policies():
    programs = {
        p["id"]: p
        for p in json.loads(
            (ROOT / "apps/web/src/data/canonical/programs.json").read_text(encoding="utf-8")
        )
    }
    rice = programs["masters.reczz28lQgITsWr7"]["admissions"]
    gt = programs["masters.reczz28lQgITsZhW"]["admissions"]
    ucsd = programs["masters.reczz28lQgITsZpG"]["admissions"]
    ntu = programs["ao.9a0821156109"]["admissions"]

    assert rice["testPolicy"] == "必需"
    assert gt["testPolicy"] == "必需"
    assert ucsd["testPolicy"] == "可选/可豁免"
    assert ntu["testPolicy"] != "免除/不要求"
