import importlib.util
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class MissingDataChecklistTest(unittest.TestCase):
    def setUp(self):
        if importlib.util.find_spec("scripts.build_missing_data_checklist") is None:
            self.fail("missing-data checklist generator is not implemented")
        from scripts.build_missing_data_checklist import build_checklist

        self.markdown, self.summary = build_checklist(ROOT)

    def test_summary_uses_real_baseline_counts(self):
        self.assertEqual(self.summary["asia"]["paths"], 363)
        self.assertEqual(self.summary["asia"].get("detailsMissing", 0), 0)
        self.assertEqual(self.summary["asia"]["feeTextPresent"], 282)
        self.assertEqual(self.summary["asia"]["livingMissing"], 19)
        self.assertEqual(self.summary["northAmerica"]["currentFeeVerify"], 147)
        self.assertEqual(self.summary["northAmerica"]["livingMissing"], 216)
        self.assertEqual(self.summary["europe"]["tuitionPending"], 5)
        self.assertEqual(self.summary["europe"]["applicationFeeVerify"], 53)

        # The checklist includes both absent amounts and amounts whose terms need review.
        from scripts.build_missing_data_checklist import EU_GAP_MARKERS, has_any, read_json

        tuition_costs = [
            program["europe"]["costs"]
            for program in read_json(ROOT / "data/europe/programs.json")
        ]
        pending = [
            cost for cost in tuition_costs
            if has_any(cost.get("currency", ""), EU_GAP_MARKERS)
            or has_any(cost.get("tuitionOriginal", ""), EU_GAP_MARKERS)
        ]
        self.assertEqual(len(pending), 5)
        self.assertEqual(sum(cost["tuitionCnyEstimate"] is None for cost in pending), 3)
        self.assertEqual(sum(cost["tuitionCnyEstimate"] is not None for cost in pending), 2)

    def test_checklist_has_actionable_school_items(self):
        self.assertIn("- [ ] **大陆｜中央财经大学**", self.markdown)
        self.assertIn("- [ ] **香港｜香港大学**", self.markdown)
        self.assertIn("- [ ] **香港｜香港理工大学**", self.markdown)
        self.assertIn("- [ ] **香港｜香港城市大学**", self.markdown)
        self.assertNotIn("待确认｜香港", self.markdown)
        self.assertNotIn("**欧洲｜London School of Economics and Political Science**", self.markdown)
        self.assertIn("- [ ] **澳洲｜", self.markdown)
        self.assertIn("- [x] **北美｜Bentley University**", self.markdown)
        self.assertIn("- [ ] **欧洲｜", self.markdown)

    def test_structured_summary_marks_existing_text_as_processed(self):
        from scripts.build_missing_data_checklist import build_checklist

        markdown, _ = build_checklist(
            ROOT,
            {
                "pendingNumeric": 38,
                "byDataset": {
                    "north-america": {"rows": 995, "numeric": 767, "textOnly": 228},
                    "europe": {"rows": 602, "numeric": 235, "textOnly": 367},
                    "asia-oceania": {"rows": 296, "numeric": 296},
                },
            },
        )
        self.assertIn("已完成本轮结构化解析", markdown)
        self.assertIn("- [x] 北美 306", markdown)
        self.assertIn("767", markdown)
        self.assertIn("- [x] 亚太 282", markdown)

    def test_checklist_requires_evidence_for_every_original_target(self):
        from scripts.build_missing_data_checklist import completed_north_america_schools

        targets = {"example-university": {"currentFeeVerify": 2, "livingMissing": 1}}
        records = [
            {"rawPayload": {"schoolId": "example-university", "programId": "masters.one", "kind": "fee"}},
            {"rawPayload": {"schoolId": "example-university", "programId": "masters.one", "kind": "living"}},
        ]
        self.assertEqual(completed_north_america_schools(targets, records), set())
        records.extend([
            {"rawPayload": {"schoolId": "example-university", "programId": "masters.two", "kind": "fee"}},
            {"rawPayload": {"schoolId": "example-university", "programId": "masters.two", "kind": "living"}},
        ])
        self.assertEqual(completed_north_america_schools(targets, records), {"example-university"})

    def test_existing_text_is_not_reclassified_as_missing(self):
        self.assertIn("已有原文，不是缺失", self.markdown)
        self.assertIn("306", self.markdown)
        self.assertIn("90", self.markdown)
        self.assertIn("亚太 282 条", self.markdown)


if __name__ == "__main__":
    unittest.main()
