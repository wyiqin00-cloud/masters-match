import copy
import importlib.util
import json
import unittest
from collections import Counter
from pathlib import Path

from jsonschema import Draft202012Validator


ROOT = Path(__file__).resolve().parents[1]


class UnifiedAdaptersTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = None
        cls.builder = None
        if importlib.util.find_spec("scripts.unified") is not None:
            from scripts.unified import build_dataset

            cls.builder = staticmethod(build_dataset)
            cls.dataset = build_dataset(ROOT)
        cls.validator = Draft202012Validator(
            json.loads(
                (ROOT / "schemas" / "unified-data.schema.json").read_text(
                    encoding="utf-8"
                )
            )
        )

    def setUp(self):
        if self.dataset is None:
            self.fail("unified adapters are not implemented")

    def test_full_dataset_matches_schema_and_is_deterministic(self):
        self.validator.validate(self.dataset)
        second = self.builder(ROOT)
        self.assertEqual(self.dataset, second)

    def test_asia_merges_two_routes_without_mixing_route_evidence(self):
        institution = next(
            item
            for item in self.dataset["institutions"]
            if "中央财经大学" in item["officialName"]
        )
        units = {
            item["id"]: item
            for item in self.dataset["adminUnits"]
            if item["institutionId"] == institution["id"]
        }
        programs = [
            item
            for item in self.dataset["programs"]
            if item["officialName"] == "金融 025100"
            and any(
                role["unitId"] in units and units[role["unitId"]]["officialName"] == "金融学院"
                for role in item["unitRoles"]
            )
        ]
        self.assertEqual(len(programs), 1)
        intakes = [
            item for item in self.dataset["intakes"] if item["programId"] == programs[0]["id"]
        ]
        self.assertEqual(len(intakes), 1)
        routes = [
            item for item in self.dataset["admissionRoutes"] if item["intakeId"] == intakes[0]["id"]
        ]
        self.assertEqual(
            {item["routeType"] for item in routes},
            {"recommendation_exemption", "national_exam"},
        )
        exam = next(item for item in routes if item["routeType"] == "national_exam")
        recommendation = next(
            item for item in routes if item["routeType"] == "recommendation_exemption"
        )
        self.assertIn("01至04", exam["details"]["evidenceFields"][0]["方向规则"])
        self.assertIn("01至05", recommendation["details"]["evidenceFields"][0]["方向规则"])

    def test_asia_separates_academic_master_and_direct_doctorate(self):
        programs = [
            item
            for item in self.dataset["programs"]
            if item["officialName"] == "理论经济学 0201"
            and any(
                role["unitId"] in {
                    unit["id"]
                    for unit in self.dataset["adminUnits"]
                    if unit["officialName"] == "岭南学院"
                }
                for role in item["unitRoles"]
            )
        ]
        self.assertEqual(len(programs), 2)
        self.assertEqual(
            {(item["degreeLevel"], item["cultivationPath"]) for item in programs},
            {
                ("master", "standard_master"),
                ("doctorate", "direct_bachelor_doctorate"),
            },
        )

    def test_asia_scoped_rules_link_direct_evidence(self):
        rules = [
            item
            for item in self.dataset["admissionRules"]
            if item["routeId"] == "476ebd4d-cad0-5250-81e5-8d3d2666bce7"
        ]
        self.assertTrue(rules)
        self.assertTrue(all(item["evidenceIds"] for item in rules))
        evidence_ids = {item["id"] for item in self.dataset["evidence"]}
        self.assertTrue(
            all(evidence_id in evidence_ids for item in rules for evidence_id in item["evidenceIds"])
        )

    def test_europe_provisional_rules_are_never_executable(self):
        records = [
            item
            for item in self.dataset["sourceRecords"]
            if item["datasetId"] == "europe"
            and item["collection"] == "application_rules.json"
        ]
        self.assertEqual(len(records), 885)
        rules = [
            item
            for item in self.dataset["admissionRules"]
            if any(
                record["id"] == source_id
                for record in records
                for source_id in item["sourceRecordIds"]
            )
        ]
        self.assertEqual(len(rules), 885)
        self.assertTrue(all(item["provisional"] for item in rules))
        self.assertFalse(any(item["executable"] for item in rules))
        self.assertIn("snapshot_review", {item["reconciliationStatus"] for item in rules})

    def test_ceibs_joint_double_degree_preserves_partner_without_inventing_awarder(self):
        program = next(
            item for item in self.dataset["programs"] if item["officialName"] == "Global MiM"
        )
        self.assertGreaterEqual(len(program["institutionRoles"]), 2)
        self.assertIn("partner", {item["role"] for item in program["institutionRoles"]})
        links = [
            item
            for item in self.dataset["programCredentials"]
            if item["programId"] == program["id"]
        ]
        self.assertEqual(len(links), 1)
        self.assertEqual(links[0]["awardType"], "double")
        credential = next(
            item for item in self.dataset["credentials"] if item["id"] == links[0]["credentialId"]
        )
        self.assertIsNone(credential["awardingInstitutionId"])
        self.assertIn("待逐项核验", links[0]["conditions"])

    def test_north_america_unknown_and_explicit_no_minimum_are_distinct(self):
        bentley = next(
            item for item in self.dataset["institutions"] if item["officialName"] == "Bentley University"
        )
        program = next(
            item
            for item in self.dataset["programs"]
            if item["officialName"] == "Master of Science in Accounting (MSA)"
            and item["primaryInstitutionId"] == bentley["id"]
        )
        intake = next(
            item for item in self.dataset["intakes"] if item["programId"] == program["id"]
        )
        rules = [
            item for item in self.dataset["admissionRules"] if item["intakeId"] == intake["id"]
        ]
        hard = next(item for item in rules if item["category"] == "gpa_hard")
        competitive = next(item for item in rules if item["category"] == "gpa_competitive")
        self.assertEqual(hard["valueStatus"], "none_required")
        self.assertEqual(competitive["valueStatus"], "not_published")
        self.assertFalse(hard["executable"])

    def test_lse_cost_keeps_original_currency_and_amount(self):
        program = next(
            item for item in self.dataset["programs"] if item["officialName"] == "MSc Finance and Risk"
        )
        intake = next(
            item for item in self.dataset["intakes"] if item["programId"] == program["id"]
        )
        tuition = next(
            item
            for item in self.dataset["costs"]
            if item["intakeId"] == intake["id"] and item["costType"] == "tuition"
        )
        self.assertEqual(tuition["amountMin"], 48500)
        self.assertEqual(tuition["currency"], "GBP")
        self.assertEqual(tuition["period"], "total")

    def test_master_and_doctorate_are_in_one_program_collection(self):
        bentley = next(
            item for item in self.dataset["institutions"] if item["officialName"] == "Bentley University"
        )
        programs = [
            item
            for item in self.dataset["programs"]
            if item["primaryInstitutionId"] == bentley["id"]
            and item["officialName"] in {
                "Master of Science in Accounting (MSA)",
                "PhD in Accounting（The Bentley Accounting PhD）",
            }
        ]
        self.assertEqual(len(programs), 2)
        self.assertEqual({item["degreeLevel"] for item in programs}, {"master", "doctorate"})

    def test_north_america_existing_cost_text_is_structured_by_type(self):
        intake_id = "17a47358-bba4-5dfd-95c9-df58e1626c4f"
        costs = [item for item in self.dataset["costs"] if item["intakeId"] == intake_id]
        by_amount = {item["amountMin"]: item for item in costs if item["amountMin"] is not None}
        self.assertEqual(by_amount[6335]["period"], "course")
        self.assertEqual(by_amount[26835]["costType"], "living")
        self.assertEqual(by_amount[27085]["applicantGroup"], "international")
        self.assertEqual(by_amount[2650]["costType"], "health_insurance")
        self.assertEqual(by_amount[133]["costType"], "application_fee")
        self.assertTrue(
            any(
                item["amountMin"] is None and item["amountStatus"] == "not_published"
                for item in costs
            )
        )

    def test_asia_existing_fee_text_is_route_scoped(self):
        exam_route = "476ebd4d-cad0-5250-81e5-8d3d2666bce7"
        recommendation_route = "904d0aac-534b-5787-a067-5a189a42bdde"
        exam_costs = [item for item in self.dataset["costs"] if item["routeId"] == exam_route]
        recommendation_costs = [
            item for item in self.dataset["costs"] if item["routeId"] == recommendation_route
        ]
        exam_tuition = next(item for item in exam_costs if item["costType"] == "tuition")
        recommendation_tuition = next(
            item for item in recommendation_costs if item["costType"] == "tuition"
        )
        self.assertEqual(exam_tuition["amountMin"], 48000)
        self.assertEqual(exam_tuition["currency"], "CNY")
        self.assertEqual(exam_tuition["period"], "year")
        self.assertEqual(exam_tuition["amountStatus"], "pending_verification")
        self.assertNotEqual(exam_tuition["id"], recommendation_tuition["id"])

    def test_europe_existing_budget_and_symbol_fee_are_structured(self):
        budgets = [item for item in self.dataset["costs"] if item["costType"] == "total_budget"]
        self.assertTrue(budgets)
        self.assertTrue(all(item["currency"] == "CNY" for item in budgets))
        # LSE MSc Finance and Risk: resolve the original programme ID to its canonical intake.
        program_source = next(
            item
            for item in self.dataset["sourceRecords"]
            if item["datasetId"] == "europe"
            and item["collection"] == "programs.json"
            and item["externalKey"] == "masters.eu-92a238216d75"
        )
        program_id = next(
            link["entityId"]
            for link in program_source["canonicalLinks"]
            if link["entityType"] == "program"
        )
        lse_intakes = [
            item for item in self.dataset["intakes"] if item["programId"] == program_id
        ]
        self.assertEqual(len(lse_intakes), 1)
        lse_intake_id = lse_intakes[0]["id"]
        lse_budgets = [item for item in budgets if item["intakeId"] == lse_intake_id]
        self.assertEqual(len(lse_budgets), 1)
        budget = lse_budgets[0]
        self.assertIn(program_source["id"], budget["sourceRecordIds"])
        self.assertEqual(budget["amountMin"], 634300)
        self.assertEqual(budget["amountMax"], 694100)
        self.assertEqual(budget["currency"], "CNY")
        self.assertEqual(budget["period"], "total")
        self.assertTrue(budget["isEstimate"])
        # The canonical cost stores the range; the midpoint is retained in the raw source.
        raw_costs = program_source["rawPayload"]["europe"]["costs"]
        self.assertEqual(raw_costs["totalBudgetCnyEstimate"], 664200)
        self.assertEqual((budget["amountMin"] + budget["amountMax"]) / 2, 664200)

        lse_living = [
            item
            for item in self.dataset["costs"]
            if item["intakeId"] == lse_intake_id
            and item["costType"] == "living"
        ]
        self.assertTrue(
            any(
                item["amountMin"] == 1821
                and item["amountMax"] == 1893
                and item["period"] == "month"
                for item in lse_living
            )
        )
        self.assertTrue(
            any(
                item["costType"] == "application_fee"
                and item["amountMin"] == 85
                and item["currency"] == "GBP"
                for item in self.dataset["costs"]
            )
        )

    def test_core_raw_record_counts_and_links_are_complete(self):
        evidence = json.loads((ROOT / "data/details/evidence.json").read_text(encoding="utf-8"))
        expected = {
            ("north-america", "programs.json"): 306,
            ("north-america", "doctoral_programs.json"): 132,
            ("europe", "programs.json"): 234,
            ("europe", "application_rules.json"): 885,
            ("asia-oceania", "data/entry/programs.csv"): 363,
            ("asia-oceania", "data/entry/tracks.csv"): 285,
            ("asia-oceania", "data/entry/names.csv"): 392,
            ("asia-oceania", "data/details/evidence.json"): len(evidence),
        }
        actual = Counter(
            (item["datasetId"], item["collection"])
            for item in self.dataset["sourceRecords"]
        )
        for key, count in expected.items():
            self.assertEqual(actual[key], count, key)
        for record in self.dataset["sourceRecords"]:
            self.assertTrue(record["rawPayload"])
            self.assertEqual(len(record["contentHash"]), 64)
            if record["publicationStatus"] == "formal":
                self.assertTrue(record["canonicalLinks"], record["externalKey"])


if __name__ == "__main__":
    unittest.main()
