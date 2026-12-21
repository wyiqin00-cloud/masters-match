import importlib.util
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BENTLEY = "masters.reczz28lQgITsgbf"
UCSD = "masters.reczz28lQgITsZr3"
COLUMBIA_FINANCE = "masters.reczz28lQgITsV7I"
OHIO_STATE_FINANCE = "masters.reczz28lQgITseYl"
JHU_REAL_ESTATE = "masters.reczz28lQgITsUGB"
JHU_COST_URL = "https://carey.jhu.edu/admissions/tuition-fees"
EMORY_FINANCE = "masters.reczz28lQgITsY0k"
UW_MSCM = "masters.reczz28lQgITsfua"
UNC_MANAGEMENT = "masters.reczz28lQgITsZ5O"
BROWN_PRIME = "masters.reczz28lQgITsWen"
ROCHESTER_BUSINESS = "masters.reczz28lQgITsfT8"
MIN_WITH_SUGGESTION = "masters.reczz28lQgITsfjy"
JHU_BUSINESS_ANALYTICS = "masters.reczz28lQgITsU56"
CORNELL_MEM = "masters.reczz28lQgITsW19"


class UsBenchmarkAlignmentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = None
        if importlib.util.find_spec("scripts.align_us_to_europe_benchmark") is not None:
            from scripts.align_us_to_europe_benchmark import build_alignment

            cls.result = build_alignment(ROOT)

    def setUp(self):
        if self.result is None:
            self.fail("US benchmark alignment is not implemented")

    def test_only_us_masters_are_aligned_and_build_is_deterministic(self):
        from scripts.align_us_to_europe_benchmark import build_alignment

        self.assertEqual(len(self.result["programs"]), 289)
        self.assertEqual(self.result["summary"]["alignedPrograms"], 289)
        self.assertEqual(self.result["summary"]["excludedCanadaPrograms"], 17)
        self.assertEqual(self.result, build_alignment(ROOT))
        schools = {
            item["id"]: item
            for item in json.loads((ROOT / "data/north-america/schools.json").read_text(encoding="utf-8"))
        }
        raw = {
            item["id"]: item
            for item in json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))
        }
        for item in self.result["programs"]:
            self.assertEqual(schools[raw[item["programId"]]["schoolId"]]["country"], "美国")
        doctoral_ids = {
            item["id"]
            for item in json.loads((ROOT / "data/north-america/doctoral_programs.json").read_text(encoding="utf-8"))
        }
        self.assertFalse(doctoral_ids & {item["programId"] for item in self.result["programs"]})

    def test_every_program_has_complete_benchmark_envelope_and_rules(self):
        required = {
            "program_id", "program_code", "institution", "country", "campus", "intake_year",
            "program_name_zh", "program_name_en", "department", "teaching_language",
            "duration_months", "checked_on", "admissions_status_at_check", "application_open_month",
            "admissions_deadline_type", "admissions_deadline_date", "autumn_term_start_date",
            "tuition_total_original", "currency", "monthly_living_original_estimate",
            "application_fee_original", "total_budget_cny_estimate", "budget_assumptions",
            "curriculum_summary", "program_source_url", "degree", "attendance", "application_route",
            "english_requirement_summary", "english_requirement_source_url", "curriculum_overview",
            "activities_overview", "application_profile_focus", "application_profile_basis",
        }
        rule_programs = {item["programId"] for item in self.result["rules"]}
        for item in self.result["programs"]:
            self.assertTrue(required <= set(item["values"]))
            self.assertEqual(required, set(item["fieldStatus"]))
            self.assertIn(item["programId"], rule_programs)
            self.assertEqual(item["benchmarkVersion"], "europe-legacy-26-v1")

    def test_bentley_english_alternatives_and_explicit_no_gpa_minimum(self):
        rules = [item for item in self.result["rules"] if item["programId"] == BENTLEY]
        english = [item for item in rules if item["category"] == "语言"]
        scores = {item["thresholdNumber"] for item in english}
        self.assertTrue({100, 7, 130, 61} <= scores)
        groups = {
            item["alternativeGroup"]
            for item in english
            if item["thresholdNumber"] in {100, 7, 130, 61}
        }
        self.assertEqual(len(groups), 1)
        self.assertNotIn(None, groups)
        gpa = next(item for item in rules if item["studentField"] == "gpa_minimum")
        self.assertEqual(gpa["comparison"], "NONE_REQUIRED")
        self.assertIsNone(gpa["thresholdNumber"])
        self.assertFalse(gpa["reconciliation"]["isAdmissionGate"])

    def test_bentley_fee_and_dates_keep_original_precision(self):
        rules = [item for item in self.result["rules"] if item["programId"] == BENTLEY]
        fee = next(
            item
            for item in rules
            if item["studentField"] == "application_fee_original" and item["thresholdNumber"] == 133
        )
        self.assertEqual(fee["thresholdUnit"], "USD")
        for item in rules:
            if item["eventDatetime"]:
                self.assertNotIn("23:59", item["eventDatetime"])
                self.assertNotIn("T00:00", item["eventDatetime"])

    def test_average_language_scores_are_not_numeric_official_minimums(self):
        english = [
            item
            for item in self.result["rules"]
            if item["programId"] == UCSD and item["category"] == "语言"
        ]
        thresholds = {item["thresholdNumber"] for item in english if item["thresholdNumber"] is not None}
        self.assertNotIn(2026, thresholds)
        self.assertNotIn(103, thresholds)
        self.assertNotIn(7, thresholds)
        self.assertTrue(all(item["evidenceClass"] != "官方硬性要求" for item in english))

    def test_institution_codes_are_not_language_scores(self):
        english = [
            item
            for item in self.result["rules"]
            if item["programId"] == COLUMBIA_FINANCE and item["category"] == "语言"
        ]
        self.assertNotIn(2141, {item["thresholdNumber"] for item in english})
        self.assertTrue(all(item["thresholdNumber"] is None for item in english))

    def test_mixed_toefl_scales_do_not_produce_legacy_numeric_threshold(self):
        english = [
            item
            for item in self.result["rules"]
            if item["programId"] == OHIO_STATE_FINANCE and item["category"] == "语言"
        ]
        toefl = [item for item in english if item["studentField"] == "toefl_ibt_total"]
        self.assertTrue(toefl)
        self.assertTrue(all(item["thresholdNumber"] is None for item in toefl))
        self.assertNotIn(4, {item["thresholdNumber"] for item in toefl})
        numeric = {
            (item["studentField"], item["thresholdNumber"])
            for item in english
            if item["thresholdNumber"] is not None
        }
        self.assertTrue({("ielts_total", 6.5), ("duolingo_total", 120)} <= numeric)

    def test_all_numeric_language_scores_stay_within_test_scales(self):
        maxima = {
            "toefl_ibt_total": 120,
            "ielts_total": 9,
            "duolingo_total": 160,
            "pte_total": 90,
        }
        violations = [
            (item["programId"], item["studentField"], item["thresholdNumber"])
            for item in self.result["rules"]
            if item["studentField"] in maxima
            and item["thresholdNumber"] is not None
            and not 0 < item["thresholdNumber"] <= maxima[item["studentField"]]
        ]
        self.assertEqual(violations, [])

    def test_recommender_count_and_optional_letters_are_separate(self):
        material = [
            item
            for item in self.result["rules"]
            if item["programId"] == OHIO_STATE_FINANCE and item["category"] == "材料"
        ]
        recommenders = [
            item for item in material if item["studentField"] == "recommender_count"
        ]
        self.assertEqual(len(recommenders), 1)
        self.assertEqual(recommenders[0]["thresholdNumber"], 2)
        self.assertEqual(recommenders[0]["requirementLevel"], "必需")
        letters = [
            item for item in material if item["studentField"] == "recommendation_letters"
        ]
        self.assertTrue(letters)
        self.assertTrue(all(item["requirementLevel"] != "必需" for item in letters))
        self.assertTrue(
            any(
                item["thresholdNumber"] == 1
                and item["requirementLevel"] == "建议"
                and item["evidenceClass"] == "官方建议"
                and item["systemAction"] == "提示"
                for item in letters
            )
        )

    def test_columbia_open_date_and_deadline_are_distinct(self):
        time_rules = [
            item
            for item in self.result["rules"]
            if item["programId"] == COLUMBIA_FINANCE and item["category"] == "时间"
        ]
        dated = {
            (item["studentField"], item["eventDatetime"])
            for item in time_rules
            if item["eventDatetime"]
        }
        self.assertIn(("application_open_date", "2026-08-05"), dated)
        self.assertIn(("application_deadline", "2027-01-14"), dated)
        self.assertNotIn(("application_deadline", "2026-08-05"), dated)
        program = next(item for item in self.result["programs"] if item["programId"] == COLUMBIA_FINANCE)
        self.assertEqual(program["values"]["application_open_month"], "2026-08")
        self.assertEqual(program["values"]["admissions_deadline_date"], "2027-01-14")

    def test_application_date_field_recognizes_open_deadline_decision_and_start(self):
        from scripts import align_us_to_europe_benchmark as benchmark

        self.assertTrue(hasattr(benchmark, "application_date_field"))
        cases = {
            "2027-08-05开放申请": "application_open_date",
            "2027-01-14 申请截止": "application_deadline",
            "2027-02-01放榜": "decision_date",
            "2027-08-30开学": "intake_start_date",
        }
        for context, expected in cases.items():
            self.assertEqual(benchmark.application_date_field(context), expected, context)

    def test_cost_rules_link_to_the_actual_fee_source_and_fee_type(self):
        cost_rules = [
            item
            for item in self.result["rules"]
            if item["programId"] == JHU_REAL_ESTATE and item["category"] == "费用"
        ]
        enrollment = next(
            item for item in cost_rules if item["thresholdNumber"] == 1000
        )
        self.assertEqual(enrollment["studentField"], "other_original")
        self.assertIn(JHU_COST_URL, enrollment["sources"])
        self.assertIn("src.f8787e0db527", enrollment["sourceIds"])
        self.assertTrue(
            all(item["studentField"] != "tuition_original" or item["thresholdNumber"] != 1000 for item in cost_rules)
        )

    def test_date_markers_do_not_leak_across_adjacent_dates(self):
        def dated(program_id):
            return {
                (item["studentField"], item["eventDatetime"])
                for item in self.result["rules"]
                if item["programId"] == program_id and item["eventDatetime"]
            }

        emory = dated(EMORY_FINANCE)
        self.assertIn(("application_deadline", "2026-10-14"), emory)
        self.assertIn(("decision_date", "2026-12-03"), emory)
        self.assertIn(("application_deadline", "2027-01-13"), emory)
        self.assertIn(("decision_date", "2027-03-25"), emory)
        uw = dated(UW_MSCM)
        self.assertIn(("application_deadline", "2027-01-05"), uw)
        self.assertIn(("decision_date", "2027-02-22"), uw)
        unc = dated(UNC_MANAGEMENT)
        self.assertIn(("application_deadline", "2026-08-10"), unc)
        self.assertIn(("application_deadline", "2026-11-09"), unc)
        brown = dated(BROWN_PRIME)
        self.assertIn(("application_deadline", "2026-12-01"), brown)
        self.assertNotIn("application_open_date", {field for field, _ in brown})
        brown_program = next(item for item in self.result["programs"] if item["programId"] == BROWN_PRIME)
        self.assertIsNone(brown_program["values"]["application_open_month"])
        bentley = dated(BENTLEY)
        self.assertIn(("application_deadline", "2026-10-01"), bentley)
        self.assertIn(("application_deadline", "2027-06-01"), bentley)
        self.assertNotIn(("decision_date", "2027-06-01"), bentley)

    def test_language_context_handles_average_and_minimum_with_suggestion(self):
        rochester = [
            item
            for item in self.result["rules"]
            if item["programId"] == ROCHESTER_BUSINESS and item["category"] == "语言"
        ]
        self.assertTrue(all(item["thresholdNumber"] is None for item in rochester))
        self.assertTrue(all(item["evidenceClass"] != "官方硬性要求" for item in rochester))
        minimum = [
            item
            for item in self.result["rules"]
            if item["programId"] == MIN_WITH_SUGGESTION and item["category"] == "语言"
        ]
        hard = {
            (item["studentField"], item["thresholdNumber"]): item
            for item in minimum
            if item["thresholdNumber"] is not None
        }
        for key in (("toefl_ibt_total", 92), ("ielts_total", 7.0), ("duolingo_total", 125)):
            self.assertIn(key, hard)
            self.assertEqual(hard[key]["requirementLevel"], "必需")
            self.assertEqual(hard[key]["evidenceClass"], "官方硬性要求")
        self.assertNotIn(("duolingo_total", 130), hard)

    def test_recommendation_advice_does_not_make_required_letters_optional(self):
        for program_id, expected_count in ((JHU_BUSINESS_ANALYTICS, 1), (CORNELL_MEM, 3)):
            letters = [
                item
                for item in self.result["rules"]
                if item["programId"] == program_id
                and item["studentField"] == "recommendation_letters"
            ]
            self.assertTrue(
                any(
                    item["thresholdNumber"] == expected_count
                    and item["requirementLevel"] == "必需"
                    and item["evidenceClass"] == "官方硬性要求"
                    for item in letters
                ),
                program_id,
            )

    def test_outputs_match_independent_benchmark_schema(self):
        from jsonschema import Draft202012Validator

        schema = json.loads(
            (ROOT / "data/north-america/us_benchmark_schema.json").read_text(encoding="utf-8")
        )
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)
        validator.evolve(schema={"$ref": "#/$defs/usBenchmarkFile"}).validate(self.result["programs"])
        validator.evolve(schema={"$ref": "#/$defs/applicationRuleFile"}).validate(self.result["rules"])

    def test_repository_outputs_pass_original_north_america_validator(self):
        from scripts.validate_north_america import validate

        report = validate(ROOT / "data/north-america")
        self.assertTrue(report["ok"], report["errors"])
        self.assertEqual(report["usBenchmark"]["alignedPrograms"], 289)
        expected = len(json.loads((ROOT / "data/north-america/application_rules.json").read_text(encoding="utf-8")))
        self.assertEqual(report["usBenchmark"]["applicationRules"], expected)

    def test_rules_use_benchmark_shape_sources_and_provisional_gate(self):
        benchmark_categories = {"语言", "材料", "时间", "标化", "学历", "先修", "奖学金", "费用", "志愿", "住宿", "背景", "课程", "资助专项"}
        source_ids = {
            item["id"]
            for item in json.loads((ROOT / "data/north-america/sources.json").read_text(encoding="utf-8"))
        }
        for rule in self.result["rules"]:
            self.assertEqual(rule["kind"], "applicationRule")
            self.assertIn(rule["category"], benchmark_categories)
            self.assertTrue(rule["sourceIds"])
            self.assertTrue(set(rule["sourceIds"]) <= source_ids)
            self.assertTrue(rule["reconciliation"]["provisional"])
            self.assertFalse(rule["reconciliation"]["isAdmissionGate"])
            self.assertEqual(rule["legacyFields"]["sourceRecordId"], rule["programId"].removeprefix("masters."))


if __name__ == "__main__":
    unittest.main()
