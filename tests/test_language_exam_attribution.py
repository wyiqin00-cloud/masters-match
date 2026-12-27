import json
import unittest
from pathlib import Path

from scripts.build_canonical import infer_ielts_min, infer_toefl_min

ROOT = Path(__file__).resolve().parent.parent

NYU_IDS = [
    "masters.reczz28lQgITsaEu",
    "masters.reczz28lQgITsaKH",
    "masters.reczz28lQgITsaM3",
    "masters.reczz28lQgITsaQ1",
]
NYU_ENGLISH = "非英语母语或未取得英语授课大学学位者须提交 TOEFL 或 IELTS：TOEFL ≥90（新制 TOEFL ≥4.5）或 IELTS ≥6.5；考试须在申请截止前 2 年内有效；若正在完成英语授课本科且能在入学前获学位，可联系招生办申请豁免。TOEFL 送分码 C143；IELTS 选择 New York University / Shanghai Graduate Admissions（国家选 China）。"
USC_ENGLISH = "按 USC 研究生院标准：TOEFL iBT ≥ 90（单项 20；2026-01-21 后新制 ≥ 4.5）或 IELTS ≥ 6.5（单项 6）；豁免：在美国或合格英语国家完成本科等"


class ExamAttributionTests(unittest.TestCase):
    def test_nyu_toefl_90_not_read_as_ielts_9(self):
        self.assertEqual(infer_ielts_min(NYU_ENGLISH), (6.5, None))
        self.assertEqual(infer_toefl_min(NYU_ENGLISH), 90)

    def test_usc_ielts_sub_min_from_ielts_segment(self):
        self.assertEqual(infer_ielts_min(USC_ENGLISH), (6.5, 6.0))
        self.assertEqual(infer_toefl_min(USC_ENGLISH), 90)

    def test_exam_order_swap_gives_same_result(self):
        pairs = [
            ("TOEFL 90 或 IELTS 6.5", "IELTS 6.5 或 TOEFL 90"),
            ("TOEFL iBT 总分 100（单项 20）；IELTS 总分 7.0（单项 6.5）", "IELTS 总分 7.0（单项 6.5）；TOEFL iBT 总分 100（单项 20）"),
            (USC_ENGLISH, "按 USC 研究生院标准：IELTS ≥ 6.5（单项 6）或 TOEFL iBT ≥ 90（单项 20；2026-01-21 后新制 ≥ 4.5）；豁免：在美国或合格英语国家完成本科等"),
            ("托福 100，雅思 7.0", "雅思 7.0，托福 100"),
        ]
        for a, b in pairs:
            with self.subTest(a=a):
                self.assertEqual(infer_ielts_min(a), infer_ielts_min(b))
                self.assertEqual(infer_toefl_min(a), infer_toefl_min(b))
        self.assertEqual(infer_ielts_min("TOEFL iBT 总分 100（单项 20）；IELTS 总分 7.0（单项 6.5）"), (7.0, 6.5))
        self.assertEqual(infer_toefl_min("TOEFL iBT 总分 100（单项 20）；IELTS 总分 7.0（单项 6.5）"), 100)

    def test_cross_exam_boundary_and_toefl_scale_guards(self):
        self.assertEqual(infer_ielts_min("TOEFL ≥90 或 IELTS 分数待公布"), (None, None))
        self.assertEqual(infer_ielts_min("托福 90 或雅思单项 6.5 待核"), (None, 6.5))
        self.assertIsNone(infer_toefl_min("TOEFL 新制 5.0 或 IELTS 6.5"))
        self.assertEqual(infer_toefl_min("TOEFL 105 或 IELTS 7.5"), 105)

    def test_rebuilt_snapshot_samples(self):
        programs = json.loads(
            (ROOT / "apps/web/src/data/canonical/programs.json").read_text(encoding="utf-8")
        )
        by_id = {p["id"]: p for p in programs}
        for pid in NYU_IDS:
            adm = by_id[pid]["admissions"]
            self.assertEqual(adm["ieltsMin"], 6.5, pid)
            self.assertEqual(adm["toeflMin"], 90, pid)
        usc = by_id["masters.reczz28lQgITsZPq"]["admissions"]
        self.assertEqual(usc["ieltsMin"], 6.5)
        self.assertEqual(usc["ieltsSubMin"], 6)
        self.assertEqual(usc["toeflMin"], 90)


if __name__ == "__main__":
    unittest.main()


def test_advisory_toefl_conversion_not_hard_min():
    from scripts.build_canonical import infer_toefl_min, infer_ielts_min
    raw = "需TOEFL/IELTS/Duolingo/PTE。建议最低：TOEFL iBT至少5.0（新分制，相当于2026-01-21前旧分制100）、IELTS至少7.0。"
    assert infer_toefl_min(raw) is None
    assert infer_ielts_min(raw) == (None, None)


def test_official_advisory_list_covers_following_ielts():
    from pathlib import Path
    progs = json.loads((Path(__file__).resolve().parents[1] / "apps/web/src/data/canonical/programs.json").read_text(encoding="utf-8"))
    by_id = {p["id"]: p for p in progs}
    for pid in ("masters.reczz28lQgITsVbg", "masters.reczz28lQgITsVfE"):
        adm = by_id[pid]["admissions"]
        assert adm["ieltsMin"] is None and adm["ieltsSubMin"] is None, pid
    assert infer_ielts_min("官网建议：TOEFL每项25、IELTS总分7且各项7") == (None, None)


def test_advisory_label_stops_at_explicit_hard_requirement_contrast():
    from scripts.build_canonical import infer_ielts_min, infer_toefl_min
    assert infer_ielts_min("官网建议：TOEFL每项25，但本项目强制要求 IELTS 7.0") == (7.0, None)
    assert infer_ielts_min("官网建议：TOEFL每项25、IELTS总分7且各项7") == (None, None)
