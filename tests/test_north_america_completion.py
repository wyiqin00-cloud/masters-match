import importlib.util
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class NorthAmericaCompletionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = None
        if importlib.util.find_spec("scripts.align_north_america_to_europe_benchmark") is not None:
            from scripts.align_north_america_to_europe_benchmark import build_north_america_alignment

            cls.result = build_north_america_alignment(ROOT)

    def setUp(self):
        if self.result is None:
            self.fail("North America benchmark completion is not implemented")

    def test_all_masters_and_doctoral_programs_are_aligned(self):
        self.assertEqual(len(self.result["programs"]), 438)
        self.assertEqual(self.result["summary"]["usPrograms"], 289)
        self.assertEqual(self.result["summary"]["canadaPrograms"], 17)
        self.assertEqual(self.result["summary"]["doctoralPrograms"], 132)
        ids = [item["programId"] for item in self.result["programs"]]
        self.assertEqual(len(ids), len(set(ids)))
        masters = json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))
        doctorates = json.loads((ROOT / "data/north-america/doctoral_programs.json").read_text(encoding="utf-8"))
        self.assertEqual(set(ids), {item["id"] for item in masters + doctorates})

    def test_canadian_costs_keep_cad(self):
        canada_ids = {
            item["id"]
            for item in json.loads((ROOT / "data/north-america/schools.json").read_text(encoding="utf-8"))
            if item["country"] == "加拿大"
        }
        canada_programs = {
            item["id"]
            for item in json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))
            if item["schoolId"] in canada_ids
        }
        costs = [
            cost
            for item in self.result["programs"]
            if item["programId"] in canada_programs
            for cost in item["costItems"]
            if cost["amountMin"] is not None
        ]
        self.assertTrue(costs)
        self.assertTrue(all(item["currency"] == "CAD" for item in costs))

    def test_doctoral_rules_and_values_keep_source_and_direct_path(self):
        doctoral_ids = {
            item["id"]
            for item in json.loads((ROOT / "data/north-america/doctoral_programs.json").read_text(encoding="utf-8"))
        }
        aligned = [item for item in self.result["programs"] if item["programId"] in doctoral_ids]
        self.assertEqual(len(aligned), 132)
        for item in aligned:
            self.assertEqual(item["narratives"]["degreeType"], "本科直博（PhD）")
            self.assertEqual(set(item["values"]), set(item["fieldStatus"]))
            self.assertTrue(item["sourceRecordId"])
        doctoral_rules = [
            rule for rule in self.result["rules"] if rule["programId"] in doctoral_ids
        ]
        self.assertTrue(doctoral_rules)
        self.assertTrue(all(rule["reconciliation"]["provisional"] for rule in doctoral_rules))
        self.assertFalse(any(rule["reconciliation"]["isAdmissionGate"] for rule in doctoral_rules))
        brown = next(item for item in doctoral_rules if item["programId"] == "phd.reczz28mcL7hZ6u5")
        self.assertEqual(brown["sourceIds"], ["src.d36d01f14b1d"])
        self.assertEqual(brown["sources"], ["https://economics.brown.edu/academics/graduate"])

    def test_original_validator_accepts_all_north_america_outputs(self):
        from scripts.validate_north_america import validate

        report = validate(ROOT / "data/north-america")
        self.assertTrue(report["ok"], report["errors"])
        self.assertEqual(report["northAmericaBenchmark"]["alignedPrograms"], 438)
        expected = len(json.loads((ROOT / "data/north-america/north_america_application_rules.json").read_text(encoding="utf-8")))
        self.assertEqual(report["northAmericaBenchmark"]["applicationRules"], expected)

    def test_outputs_match_existing_benchmark_schema(self):
        from jsonschema import Draft202012Validator

        schema = json.loads((ROOT / "data/north-america/us_benchmark_schema.json").read_text(encoding="utf-8"))
        validator = Draft202012Validator(schema)
        validator.evolve(schema={"$ref": "#/$defs/usBenchmarkFile"}).validate(self.result["programs"])
        validator.evolve(schema={"$ref": "#/$defs/applicationRuleFile"}).validate(self.result["rules"])

    def test_camden_mbs_rates_are_not_attached_to_non_mbs_programs(self):
        program_ids = {
            "masters.reczz28lQgITseaY",
            "masters.reczz28lQgITsecL",
            "masters.reczz28lQgITsee8",
            "masters.reczz28lQgITsefw",
            "masters.reczz28lQgITsejX",
            "masters.reczz28lQgITselK",
            "masters.reczz28lQgITsen8",
            "masters.reczz28lQgITseow",
            "masters.reczz28lQgITseqk",
            "masters.reczz28lQgITseui",
        }
        for filename in ("us_benchmark_alignment.json", "north_america_benchmark_alignment.json"):
            with self.subTest(filename=filename):
                programs = json.loads((ROOT / "data/north-america" / filename).read_text(encoding="utf-8"))
                matches = [
                    cost
                    for program in programs
                    if program["programId"] in program_ids
                    for cost in program["costItems"]
                    if cost["academicYear"] == "2025-2026"
                    and cost["period"] == "credit"
                    and cost["amountMin"] in {1042, 1549}
                    and "Business & Science (MBS)" in cost["originalText"]
                ]
                self.assertEqual(len(matches), 0, f"{len(matches)} conflicting MBS cost items remain")


if __name__ == "__main__":
    unittest.main()
