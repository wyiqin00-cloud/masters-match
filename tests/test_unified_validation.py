import copy
import unittest
from pathlib import Path

from scripts.unified import build_dataset


ROOT = Path(__file__).resolve().parents[1]


class UnifiedValidationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = build_dataset(ROOT)

    def setUp(self):
        if not (ROOT / "scripts" / "unified" / "validation.py").exists():
            self.fail("unified relational validation is not implemented")
        from scripts.unified.validation import validate_dataset

        self.validate = validate_dataset

    def test_full_dataset_has_no_relational_errors(self):
        errors = self.validate(self.dataset)
        self.assertEqual(errors, [])

    def test_route_must_belong_to_the_rule_intake(self):
        dataset = copy.deepcopy(self.dataset)
        rule = next(item for item in dataset["admissionRules"] if item["routeId"] is not None)
        wrong_intake = next(
            item for item in dataset["intakes"] if item["id"] != rule["intakeId"]
        )
        route = next(item for item in dataset["admissionRoutes"] if item["id"] == rule["routeId"])
        route["intakeId"] = wrong_intake["id"]
        errors = self.validate(dataset)
        self.assertTrue(any("does not belong to intake" in item for item in errors))

    def test_cost_route_must_belong_to_the_cost_intake(self):
        dataset = copy.deepcopy(self.dataset)
        cost = next(item for item in dataset["costs"] if item.get("routeId") is not None)
        wrong_intake = next(item for item in dataset["intakes"] if item["id"] != cost["intakeId"])
        route = next(item for item in dataset["admissionRoutes"] if item["id"] == cost["routeId"])
        route["intakeId"] = wrong_intake["id"]
        errors = self.validate(dataset)
        self.assertTrue(any("cost route" in item and "does not belong" in item for item in errors))

    def test_review_record_cannot_publish_a_formal_program(self):
        dataset = copy.deepcopy(self.dataset)
        record = next(
            item for item in dataset["sourceRecords"] if item["publicationStatus"] == "review"
        )
        record["canonicalLinks"].append(
            {"entityType": "program", "entityId": dataset["programs"][0]["id"]}
        )
        errors = self.validate(dataset)
        self.assertTrue(any("non-formal record publishes program" in item for item in errors))

    def test_reconciliation_summary_separates_raw_and_canonical_counts(self):
        from scripts.unified.validation import reconciliation_summary

        summary = reconciliation_summary(self.dataset)
        self.assertEqual(summary["rawByDataset"]["asia-oceania"]["data/entry/programs.csv"], 363)
        self.assertEqual(summary["rawByDataset"]["north-america"]["programs.json"], 306)
        self.assertEqual(summary["rawByDataset"]["europe"]["application_rules.json"], 885)
        self.assertIn("programs", summary["canonical"])
        self.assertIn("admissionRoutes", summary["canonical"])
        self.assertIn("programCredentials", summary["canonical"])
        self.assertIn("reviewItems", summary["canonical"])
        self.assertIn("archivedRecords", summary["canonical"])
        self.assertIn("byType", summary["costCoverage"])
        self.assertIn("byStatus", summary["costCoverage"])
        self.assertIn("byDataset", summary["costCoverage"])
        self.assertIn("routeScoped", summary["costCoverage"])


if __name__ == "__main__":
    unittest.main()
