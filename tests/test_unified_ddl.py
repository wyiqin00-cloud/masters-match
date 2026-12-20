import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DDL_PATH = ROOT / "db" / "migrations" / "001_unified_core.sql"


class UnifiedDdlTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ddl = DDL_PATH.read_text(encoding="utf-8") if DDL_PATH.exists() else ""
        cls.schema = json.loads(
            (ROOT / "schemas" / "unified-data.schema.json").read_text(encoding="utf-8")
        )

    def setUp(self):
        if not self.ddl:
            self.fail("PostgreSQL DDL is not implemented")

    def test_required_core_tables_exist(self):
        expected = {
            "datasets",
            "source_records",
            "source_record_links",
            "entity_source_records",
            "institutions",
            "admin_units",
            "programs",
            "program_institutions",
            "program_units",
            "program_majors",
            "entity_aliases",
            "ranking_entries",
            "tracks",
            "credentials",
            "program_credentials",
            "intakes",
            "intake_funding",
            "admission_routes",
            "admission_route_tracks",
            "admission_events",
            "admission_rules",
            "costs",
            "sources",
            "evidence",
            "program_analyses",
            "case_records",
            "archived_records",
            "review_items",
            "retrieval_chunks",
        }
        actual = set(re.findall(r"CREATE TABLE\s+([a-z_]+)", self.ddl, re.IGNORECASE))
        self.assertFalse(expected - actual, expected - actual)

    def test_critical_schema_enums_match_ddl(self):
        definitions = self.schema["$defs"]
        for definition_name in ["degreeLevel", "cultivationPath", "verificationStatus"]:
            for value in definitions[definition_name]["enum"]:
                self.assertIn(f"'{value}'", self.ddl)
        for value in definitions["admissionRule"]["properties"]["valueStatus"]["enum"]:
            self.assertIn(f"'{value}'", self.ddl)

    def test_route_intake_composite_foreign_key_prevents_cross_path_rules(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        self.assertIn("unique (id, intake_id)", normalized)
        self.assertIn(
            "foreign key (route_id, intake_id) references admission_routes(id, intake_id)",
            normalized,
        )

    def test_only_approved_official_hard_rules_can_execute(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        self.assertIn("rule_strength = 'official_hard'", normalized)
        self.assertIn("review_status = 'approved'", normalized)
        self.assertIn("provisional = false", normalized)
        self.assertIn("'snapshot_review'", normalized)

    def test_cost_route_status_and_type_extensions_match_ddl(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        for value in ["housing", "health_insurance", "total_budget"]:
            self.assertIn(f"'{value}'", normalized)
        self.assertIn("applicant_group text", normalized)
        self.assertIn("amount_status text not null", normalized)
        self.assertIn("label text not null", normalized)
        self.assertGreaterEqual(
            normalized.count(
                "foreign key (route_id, intake_id) references admission_routes(id, intake_id)"
            ),
            2,
        )

    def test_region_codes_cannot_be_an_empty_array(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        self.assertIn("check (cardinality(region_codes) >= 1)", normalized)

    def test_candidate_case_cannot_be_confirmed(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        self.assertIn(
            "check (candidate_program_id is null or program_id is null)",
            normalized,
        )

    def test_referenced_tables_are_created_before_use(self):
        statements = list(re.finditer(r"CREATE TABLE\s+([a-z_]+)", self.ddl, re.IGNORECASE))
        for index, match in enumerate(statements):
            table = match.group(1)
            start = match.end()
            end = statements[index + 1].start() if index + 1 < len(statements) else self.ddl.index("CREATE VIEW published_programs")
            body = self.ddl[start:end]
            for target in re.findall(r"REFERENCES\s+([a-z_]+)", body, re.IGNORECASE):
                if target == table:
                    continue
                self.assertIn(target, {item.group(1) for item in statements[:index]}, f"{table} references {target} before it exists")

    def test_published_program_view_requires_formal_source_record(self):
        normalized = re.sub(r"\s+", " ", self.ddl.lower())
        self.assertIn("create view published_programs as", normalized)
        self.assertIn("publication_status = 'formal'", normalized)
        self.assertIn("entity_type = 'program'", normalized)


if __name__ == "__main__":
    unittest.main()
