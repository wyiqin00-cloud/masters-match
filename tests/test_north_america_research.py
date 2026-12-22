import json
import tempfile
import unittest
from pathlib import Path

from scripts.augment_north_america_research import augment
from scripts.research_north_america_costs import extract_document, relevant_excerpt, select_source


ROOT = Path(__file__).resolve().parents[1]


class NorthAmericaResearchTest(unittest.TestCase):
    def test_fee_source_prioritizes_tuition_page(self):
        program = json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))[0]
        urls = select_source(program)
        self.assertTrue(any("tuition-aid" in url for url in urls))

    def test_living_source_prioritizes_housing_or_living(self):
        program = json.loads((ROOT / "data/north-america/programs.json").read_text(encoding="utf-8"))[0]
        program["admissions"]["sources"] = [
            "https://www.bentley.edu/graduate/apply",
            "https://www.bentley.edu/student-life/housing",
        ]
        self.assertEqual(select_source(program, living=True)[0], "https://www.bentley.edu/student-life/housing")

    def test_html_extraction_removes_script_and_preserves_title(self):
        title, text = extract_document(b"<title>Tuition</title><script>bad()</script><p>Tuition $50,000/year</p>")
        self.assertEqual(title, "Tuition")
        self.assertNotIn("bad()", text)
        self.assertIn("Tuition $50,000/year", text)

    def test_relevant_excerpt_keeps_fee_sentences(self):
        text = "Welcome. Tuition $50,000/year. Apply now. Housing $1,000/month."
        self.assertIn("Tuition $50,000/year", relevant_excerpt(text))

    def test_curated_check_replaces_the_same_automatic_check(self):
        automatic = {
            "programId": "masters.example",
            "schoolId": "example-university",
            "living": False,
            "checks": [{
                "status": "fetched",
                "finalUrl": "https://example.edu/tuition",
                "title": "Automatic extraction",
                "candidateCostCount": 0,
                "candidateCosts": [],
                "academicYears": [],
                "textExcerpt": "Tuition page",
            }],
        }
        curated = {
            **automatic,
            "checks": [{
                **automatic["checks"][0],
                "title": "Manually verified rate",
                "candidateCostCount": 1,
                "candidateCosts": [{"id": "manual", "amountMin": 50000}],
            }],
        }
        research_path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "research.json"
        research_path.write_text(json.dumps({"results": [automatic], "summary": {}}), encoding="utf-8")
        manual_path = research_path.with_name("manual.json")
        manual_path.write_text(json.dumps([curated]), encoding="utf-8")
        result = augment(research_path, manual_path)
        self.assertEqual(len(result["results"]), 1)
        self.assertEqual(result["results"][0]["checks"][0]["title"], "Manually verified rate")
        self.assertEqual(result["results"][0]["checks"][0]["candidateCosts"][0]["amountMin"], 50000)

    def test_retired_curated_check_is_removed_without_touching_automatic_checks(self):
        retired_manual = {
            "programId": "masters.retired",
            "schoolId": "example-university",
            "living": False,
            "checks": [{
                "status": "fetched",
                "finalUrl": "https://example.edu/retired-manual",
                "title": "Retired manual check",
                "candidateCostCount": 2,
                "candidateCosts": [
                    {"id": "manual", "amountMin": 1042},
                    {"id": "manual", "amountMin": 1549},
                ],
                "academicYears": ["2025-2026"],
                "textExcerpt": "Retired manual tuition rates",
            }],
        }
        automatic = {
            "programId": "masters.automatic",
            "schoolId": "example-university",
            "living": False,
            "checks": [{
                "status": "fetched",
                "finalUrl": "https://example.edu/automatic",
                "title": "Automatic extraction",
                "candidateCostCount": 1,
                "candidateCosts": [{"id": "auto-1", "amountMin": 50000}],
                "academicYears": ["2025-2026"],
                "textExcerpt": "Automatic tuition rate",
            }],
        }
        research_path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "research.json"
        research_path.write_text(
            json.dumps({"results": [retired_manual, automatic], "summary": {}}),
            encoding="utf-8",
        )
        manual_path = research_path.with_name("manual.json")
        manual_path.write_text("[]", encoding="utf-8")

        result = augment(research_path, manual_path)

        self.assertEqual(len(result["results"]), 1)
        self.assertEqual(result["results"][0]["programId"], "masters.automatic")
        self.assertEqual(result["results"][0]["checks"][0]["finalUrl"], "https://example.edu/automatic")
        self.assertEqual(result["results"][0]["checks"][0]["candidateCosts"][0]["id"], "auto-1")

    def test_failed_fetch_keeps_original_url_when_sorting(self):
        failed = {
            "programId": "masters.example",
            "schoolId": "example-university",
            "living": False,
            "checks": [{
                "url": "https://example.edu/tuition",
                "status": "fetch_error",
                "error": "HTTP Error 403: Forbidden",
            }],
        }
        research_path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "research.json"
        research_path.write_text(json.dumps({"results": [failed], "summary": {}}), encoding="utf-8")
        manual_path = research_path.with_name("manual.json")
        manual_path.write_text("[]", encoding="utf-8")
        result = augment(research_path, manual_path)
        self.assertEqual(result["results"][0]["checks"][0]["status"], "fetch_error")
        self.assertEqual(result["results"][0]["checks"][0]["url"], "https://example.edu/tuition")
        self.assertEqual(result["summary"]["fetchErrors"], 1)


if __name__ == "__main__":
    unittest.main()
