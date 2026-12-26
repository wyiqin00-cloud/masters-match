import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from scripts import build_canonical

ROOT = Path(__file__).resolve().parents[1]


class PhdFundingTuitionTests(unittest.TestCase):
    def test_guaranteed_full_tuition_waiver_is_zero_with_conditions(self):
        tuition = build_canonical.phd_tuition_from_funding({
            "guaranteeAndDuration": "学校保证所有录取博士生获得5年全额资助（须保持良好学术状态并承担TA职责）。",
            "tuitionWaiverAndStipend": "全额学费减免+津贴（保证）",
        })
        self.assertEqual(tuition["minWan"], 0)
        self.assertEqual(tuition["maxWan"], 0)
        self.assertNotIn("待核", tuition["display"])
        self.assertIn("条件", tuition["display"])
        self.assertIn("保证", tuition["note"])

        english = build_canonical.phd_tuition_from_funding({
            "guaranteeAndDuration": "6年保证资助，以保持良好学业状态为条件。",
            "tuitionWaiverAndStipend": "含stipend、全额学费减免（tuition remission）及医疗保险",
        })
        self.assertEqual((english["minWan"], english["maxWan"]), (0, 0))

    def test_competitive_or_unverified_funding_is_pending(self):
        cases = [
            (
                "竞争性部门及ESRC等资助，部门跨五个方向约7项/年，年度续期需满足进度。",
                "部门资助约7名/年，覆盖5个项目（非单项目保证）",
            ),
            ("参照资助细则；期限及续资助条件未逐项确认", "待核：尚未逐项确认\n待核"),
            ("未保证全员资助", "全额学费减免视名额而定"),
            ("申请后评定奖学金", "优秀学生可获全额学费奖学金"),
            ("高覆盖但非绝对保证：Nearly all students receive full tuition scholarship", "全额学费奖学金＋stipend"),
            ("", ""),
        ]
        for guarantee, waiver in cases:
            with self.subTest(guarantee=guarantee, waiver=waiver):
                tuition = build_canonical.phd_tuition_from_funding({
                    "guaranteeAndDuration": guarantee,
                    "tuitionWaiverAndStipend": waiver,
                })
                self.assertIsNone(tuition["minWan"])
                self.assertIsNone(tuition["maxWan"])
                self.assertIn("待核", tuition["display"])

    def test_eu_sample_records_and_regenerated_canonical(self):
        eu_phd = json.loads((ROOT / "data/europe/doctoral_programs.json").read_text(encoding="utf-8"))
        sample_ids = {"phd.eu-9a032fa5702c", "phd.eu-728b39a1d982"}
        samples = {p["id"]: p for p in eu_phd if p["id"] in sample_ids}
        self.assertEqual(set(samples), sample_ids)
        for pid, p in samples.items():
            tuition = build_canonical.phd_tuition_from_funding(p.get("funding") or {})
            self.assertIsNone(tuition["minWan"], pid)
            self.assertIsNone(tuition["maxWan"], pid)

        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()):
            with patch.object(build_canonical, "OUT_DIR", Path(tmp)):
                build_canonical.main()
            programs = json.loads((Path(tmp) / "programs.json").read_text(encoding="utf-8"))

        by_id = {p["id"]: p for p in programs}
        for pid in sample_ids:
            canonical = by_id[pid]
            self.assertIsNone(canonical["tuition"]["minWan"], pid)
            self.assertIsNone(canonical["tuition"]["maxWan"], pid)
            self.assertIn("待核", canonical["tuition"]["display"])
            self.assertEqual(canonical["tuitionRaw"], samples[pid]["funding"]["tuitionWaiverAndStipend"] or samples[pid]["funding"]["guaranteeAndDuration"])

        guaranteed = [p for p in programs if p["kind"] == "doctoral" and p["tuition"]["minWan"] == 0]
        self.assertTrue(guaranteed, "explicitly guaranteed PhD tuition waivers must remain zero")
        for p in guaranteed:
            self.assertEqual(p["tuition"]["maxWan"], 0)
            self.assertNotIn("待核", p["tuition"]["display"])
            self.assertTrue(p["tuition"]["note"])


if __name__ == "__main__":
    unittest.main()
