import json
import tempfile
import unittest
from pathlib import Path

from scripts.enrich_north_america_costs import enrich, record_for_check


ROOT = Path(__file__).resolve().parents[1]


class NorthAmericaEnrichmentTest(unittest.TestCase):
    def setUp(self):
        self.program = json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))[0]
        self.base_check = {
            "status": "fetched",
            "httpStatus": 200,
            "finalUrl": "https://www.bentley.edu/graduate/tuition-aid",
            "title": "Tuition and Aid",
            "academicYears": ["2026-2027"],
            "candidateCostCount": 0,
            "candidateCosts": [],
            "textExcerpt": "2026-2027 tuition rates are not yet published.",
        }

    def test_fee_without_amount_is_pending_not_missing(self):
        _, costs = record_for_check(self.program, self.base_check, "2026-12-20", False)
        self.assertEqual(len(costs), 1)
        self.assertEqual(costs[0]["costType"], "tuition")
        self.assertEqual(costs[0]["amountStatus"], "pending_verification")
        self.assertIsNone(costs[0]["amountMin"])

    def test_living_guidance_without_amount_is_published_not_numeric(self):
        _, costs = record_for_check(self.program, self.base_check, "2026-12-20", True)
        self.assertEqual(costs[0]["costType"], "housing")
        self.assertEqual(costs[0]["amountStatus"], "published")
        self.assertIsNone(costs[0]["amountMin"])

    def test_candidate_cost_keeps_original_context(self):
        check = {
            **self.base_check,
            "candidateCostCount": 1,
            "candidateCosts": [
                {
                    "id": "candidate",
                    "intakeId": self.program["id"],
                    "routeId": None,
                    "costType": "tuition",
                    "amountMin": 6335,
                    "amountMax": None,
                    "currency": "USD",
                    "period": "course",
                    "academicYear": "2026-2027",
                    "isEstimate": False,
                    "originalText": "$6,335 per course",
                    "fx": None,
                    "sourceRecordIds": [],
                    "applicantGroup": None,
                    "amountStatus": "published",
                    "label": "tuition",
                }
            ],
        }
        _, costs = record_for_check(self.program, check, "2026-12-20", False)
        self.assertEqual(costs[0]["amountMin"], 6335)
        self.assertEqual(costs[0]["period"], "course")
        self.assertEqual(costs[0]["originalText"], check["textExcerpt"])

    def research_result(self, program_id, living=False):
        return {
            "programId": program_id,
            "schoolId": self.program["schoolId"],
            "living": living,
            "checks": [{
                **self.base_check,
                "textExcerpt": "Tuition and fees; housing and living information.",
            }],
        }

    def enrichment_fixture(self, programs, results, doctorates=()):
        data_dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.write_fixture(data_dir, "programs.json", programs)
        self.write_fixture(data_dir, "doctoral_programs.json", list(doctorates))
        self.write_fixture(data_dir, "schools.json", [{"id": self.program["schoolId"], "country": "美国"}])
        aligned = [{"programId": item["id"], "costItems": []} for item in programs]
        north_america_aligned = aligned + [{"programId": item["id"], "costItems": []} for item in doctorates]
        self.write_fixture(data_dir, "us_benchmark_alignment.json", aligned)
        self.write_fixture(data_dir, "north_america_benchmark_alignment.json", north_america_aligned)
        self.write_fixture(data_dir, "application_rules.json", [])
        self.write_fixture(data_dir, "north_america_application_rules.json", [])
        self.write_fixture(data_dir, "sources.json", [])
        research_path = data_dir / "research.json"
        self.write_fixture(data_dir, research_path.name, {"checkedAt": "2026-12-20", "results": results})
        return data_dir, research_path

    def write_fixture(self, data_dir, name, value):
        (data_dir / name).write_text(json.dumps(value), encoding="utf-8")

    def test_automatic_amount_requires_manual_review(self):
        candidate = {
            "id": "cost.automatic", "intakeId": self.program["id"], "routeId": None,
            "costType": "tuition", "amountMin": 50000, "amountMax": None, "currency": "USD",
            "period": "year", "academicYear": "2026-2027", "isEstimate": False,
            "originalText": "$50,000 per year", "fx": None, "sourceRecordIds": [],
            "applicantGroup": None, "amountStatus": "published", "label": "tuition",
        }
        check = {**self.base_check, "candidateCostCount": 1, "candidateCosts": [candidate]}
        _, costs = record_for_check(self.program, check, "2026-12-20", False)
        self.assertEqual(costs[0]["amountStatus"], "pending_verification")

    def test_automatic_canadian_amount_uses_cad(self):
        candidate = {
            "id": "cost.automatic", "intakeId": self.program["id"], "routeId": None,
            "costType": "tuition", "amountMin": 50000, "amountMax": None, "currency": "USD",
            "period": "year", "academicYear": "2026-2027", "isEstimate": False,
            "originalText": "$50,000 per year", "fx": None, "sourceRecordIds": [],
            "applicantGroup": None, "amountStatus": "published", "label": "tuition",
        }
        check = {**self.base_check, "candidateCostCount": 1, "candidateCosts": [candidate]}
        _, costs = record_for_check(self.program, check, "2026-12-20", False, default_currency="CAD")
        self.assertEqual(costs[0]["currency"], "CAD")

    def test_fee_and_living_on_one_url_have_distinct_identities(self):
        fee_record, fee_costs = record_for_check(self.program, self.base_check, "2026-12-20", False)
        living_record, living_costs = record_for_check(self.program, self.base_check, "2026-12-20", True)
        self.assertNotEqual(fee_record["id"], living_record["id"])
        self.assertNotEqual(fee_costs[0]["id"], living_costs[0]["id"])

    def test_candidate_inherits_the_program_intake(self):
        check = {
            **self.base_check,
            "candidateCostCount": 1,
            "candidateCosts": [{
                "id": "manual",
                "intakeId": "manual",
                "routeId": None,
                "costType": "tuition",
                "amountMin": 50000,
                "amountMax": None,
                "currency": "USD",
                "period": "year",
                "academicYear": "2026-2027",
                "isEstimate": False,
                "originalText": "$50,000 per year",
                "fx": None,
                "sourceRecordIds": [],
                "applicantGroup": None,
                "amountStatus": "published",
                "label": "Tuition",
            }],
        }
        _, costs = record_for_check(self.program, check, "2026-12-20", False)
        self.assertEqual(costs[0]["intakeId"], self.program["id"])

    def test_duplicate_final_urls_generate_one_record_per_kind(self):
        results = [
            self.research_result(self.program["id"]),
            self.research_result(self.program["id"]),
            self.research_result(self.program["id"], living=True),
        ]
        data_dir, research_path = self.enrichment_fixture([self.program], results)
        result = enrich(data_dir, research_path)
        self.assertEqual(len(result["evidenceRecords"]), 2)
        self.assertEqual(len({item["id"] for item in result["evidenceRecords"]}), 2)
        self.assertEqual({item["rawPayload"]["kind"] for item in result["evidenceRecords"]}, {"fee", "living"})

    def test_school_completion_requires_evidence_for_each_target(self):
        second = {**self.program, "id": "masters.second"}
        results = [
            self.research_result(self.program["id"]),
            self.research_result(self.program["id"], living=True),
        ]
        data_dir, research_path = self.enrichment_fixture([self.program, second], results)
        result = enrich(data_dir, research_path)
        self.assertEqual(result["completedSchools"], [])

    def test_doctoral_manual_evidence_is_included_in_north_america_alignment(self):
        doctorate = json.loads((ROOT / "data/north-america/doctoral_programs.json").read_text(encoding="utf-8"))[0]
        research = self.research_result(doctorate["id"])
        research["schoolId"] = doctorate["schoolId"]
        data_dir, research_path = self.enrichment_fixture([self.program], [research], [doctorate])
        result = enrich(data_dir, research_path)
        doctoral_item = next(item for item in result["northAmericaAligned"] if item["programId"] == doctorate["id"])
        self.assertEqual(len(doctoral_item["costItems"]), 1)
        self.assertEqual(doctoral_item["costItems"][0]["intakeId"], doctorate["id"])
        self.assertEqual(result["aligned"][0]["costItems"], [])

    def test_regeneration_removes_retired_derived_records(self):
        data_dir, research_path = self.enrichment_fixture(
            [self.program],
            [self.research_result(self.program["id"]), self.research_result(self.program["id"], living=True)],
        )
        first = enrich(data_dir, research_path)
        self.write_fixture(data_dir, "cost_enrichment.json", first["evidenceRecords"])
        self.write_fixture(data_dir, "us_benchmark_alignment.json", first["aligned"])
        self.write_fixture(data_dir, "north_america_benchmark_alignment.json", first["northAmericaAligned"])
        self.write_fixture(data_dir, "application_rules.json", first["ruleFiles"]["application_rules.json"])
        self.write_fixture(data_dir, "north_america_application_rules.json", first["ruleFiles"]["north_america_application_rules.json"])
        self.write_fixture(data_dir, "sources.json", first["sources"])
        self.write_fixture(data_dir, research_path.name, {"checkedAt": "2026-12-20", "results": []})
        result = enrich(data_dir, research_path)
        self.assertEqual(result["aligned"][0]["costItems"], [])
        self.assertEqual(result["ruleFiles"]["application_rules.json"], [])
        self.assertEqual(result["sources"], [])


if __name__ == "__main__":
    unittest.main()
