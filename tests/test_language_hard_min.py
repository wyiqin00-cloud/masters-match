import json
import unittest
from pathlib import Path

from scripts.build_canonical import infer_ielts_min, infer_toefl_min

ROOT = Path(__file__).resolve().parent.parent

UMICH_ADVISORY_IDS = [
    "masters.reczz28lQgITsYiJ",
    "masters.reczz28lQgITsYk6",
    "masters.reczz28lQgITsYls",
    "masters.reczz28lQgITsYne",
]


class AdvisoryLanguageMinTests(unittest.TestCase):
    def test_no_hard_min_text_does_not_extract_scores(self):
        texts = [
            "建议 TOEFL iBT ≥ 100、IELTS ≥ 7.0 或 DET ≥ 130（无硬性最低分，不接受 PTE）",
            "无硬性最低分，强烈建议 TOEFL iBT ≥ 100、IELTS ≥ 7.0（不接受 PTE）",
            "研究生院英语考试无最低分要求（平均 TOEFL 106，建议 IELTS 7.0）",
            "No official minimum TOEFL or IELTS score is required; recommended IELTS 7.0",
        ]
        for text in texts:
            with self.subTest(text=text):
                self.assertEqual(infer_ielts_min(text), (None, None))
                self.assertIsNone(infer_toefl_min(text))
        self.assertEqual(infer_ielts_min("全校无最低分要求；本项目要求 IELTS 7.0"), (7.0, None))
        self.assertEqual(infer_ielts_min("No official minimum at university level; this program requires IELTS 7.0"), (7.0, None))

    def test_hard_min_text_not_regressed(self):
        cases = [
            ("非英语母语者须提交 TOEFL iBT（Rackham 最低 84）或 IELTS（最低 6.5）", (6.5, None), 84),
            ("雅思总分 6.5，单项不低于 6.0；托福 92", (6.5, 6.0), 92),
            ("TOEFL ≥100 或 IELTS ≥7", (7.0, None), 100),
        ]
        for text, expected_ielts, expected_toefl in cases:
            with self.subTest(text=text):
                self.assertEqual(infer_ielts_min(text), expected_ielts)
                self.assertEqual(infer_toefl_min(text), expected_toefl)

    def test_exam_specific_no_min_does_not_clear_other_exam_hard_min(self):
        self.assertEqual(infer_ielts_min("TOEFL 无最低分要求；本项目要求 IELTS 7.0"), (7.0, None))
        self.assertIsNone(infer_toefl_min("TOEFL 无最低分要求；本项目要求 IELTS 7.0"))
        self.assertEqual(infer_ielts_min("IELTS 无最低分要求；本项目要求 TOEFL 100"), (None, None))
        self.assertEqual(infer_toefl_min("IELTS 无最低分要求；本项目要求 TOEFL 100"), 100)

    def test_umich_snapshot_has_null_hard_min(self):
        programs = json.loads(
            (ROOT / "apps/web/src/data/canonical/programs.json").read_text(encoding="utf-8")
        )
        by_id = {p["id"]: p for p in programs}
        for pid in UMICH_ADVISORY_IDS:
            adm = by_id[pid]["admissions"]
            self.assertIn("无硬性最低分", adm["english"])
            self.assertIsNone(adm["ieltsMin"], pid)
            self.assertIsNone(adm["ieltsSubMin"], pid)
            self.assertIsNone(adm["toeflMin"], pid)


    def test_school_wide_no_min_does_not_override_program_min(self):
        text = "不设全校最低分；本项目要求 IELTS 7.0"
        self.assertEqual(infer_ielts_min(text), (7.0, None))
        self.assertIsNone(infer_toefl_min(text))
        self.assertEqual(infer_ielts_min("全校无最低分要求；本项目要求 IELTS 7.0"), (7.0, None))
        self.assertEqual(infer_ielts_min("No official minimum at university level; this program requires IELTS 7.0"), (7.0, None))


if __name__ == "__main__":
    unittest.main()
