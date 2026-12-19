import copy
import json
import unittest
import uuid
from pathlib import Path

from jsonschema import Draft202012Validator


ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = ROOT / "schemas" / "unified-data.schema.json"
COLLECTIONS = [
    "datasets",
    "sourceRecords",
    "institutions",
    "adminUnits",
    "programs",
    "tracks",
    "credentials",
    "programCredentials",
    "intakes",
    "admissionRoutes",
    "admissionEvents",
    "admissionRules",
    "costs",
    "sources",
    "evidence",
    "analyses",
    "caseRecords",
    "archivedRecords",
    "reviewItems",
]


def entity_id(label):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"masters-match:test:{label}"))


def minimal_dataset():
    return {"schemaVersion": "1.0.0", **{name: [] for name in COLLECTIONS}}


def admission_rule():
    return {
        "id": entity_id("rule"),
        "intakeId": entity_id("intake"),
        "routeId": None,
        "trackId": None,
        "applicantGroup": None,
        "category": "gpa",
        "studentField": "gpa",
        "ruleStrength": "official_hard",
        "valueStatus": "published_minimum",
        "operator": ">=",
        "valueNumber": 3,
        "valueText": None,
        "valueUnit": "4.0",
        "scale": "4.0",
        "alternativeGroup": None,
        "alternativeOption": None,
        "exceptions": "",
        "applicability": "all applicants",
        "stage": "application",
        "systemAction": "check",
        "provisional": False,
        "reconciliationStatus": "consistent",
        "reviewStatus": "approved",
        "executable": True,
        "narrative": "Official minimum",
        "sourceRecordIds": [],
        "evidenceIds": [],
    }


class UnifiedSchemaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.validator = None
        if SCHEMA_PATH.exists():
            cls.validator = Draft202012Validator(
                json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
            )

    def setUp(self):
        if self.validator is None:
            self.fail("unified schema is not implemented")

    def test_schema_file_exists(self):
        self.assertTrue(SCHEMA_PATH.exists(), "unified schema is not implemented")

    def test_accepts_empty_unified_dataset(self):
        self.validator.validate(minimal_dataset())

    def test_distinguishes_missing_not_published_and_none_required(self):
        dataset = minimal_dataset()
        for index, status in enumerate(
            ["missing", "not_published", "pending_verification", "not_applicable", "none_required"]
        ):
            rule = admission_rule()
            rule["id"] = entity_id(f"rule-{index}")
            rule["valueStatus"] = status
            rule["valueNumber"] = None
            rule["operator"] = None
            rule["valueUnit"] = None
            rule["scale"] = None
            rule["executable"] = False
            rule["reviewStatus"] = "pending"
            dataset["admissionRules"].append(rule)
        self.validator.validate(dataset)
        self.assertEqual(len(dataset["admissionRules"]), 5)

    def test_provisional_or_conflicting_rule_cannot_be_executable(self):
        for status in ["conflict", "snapshot_review"]:
            with self.subTest(status=status):
                dataset = minimal_dataset()
                rule = admission_rule()
                rule["provisional"] = True
                rule["reconciliationStatus"] = status
                rule["executable"] = True
                dataset["admissionRules"].append(rule)
                self.assertFalse(self.validator.is_valid(dataset))

    def test_candidate_case_cannot_also_be_a_confirmed_program_link(self):
        dataset = minimal_dataset()
        dataset["caseRecords"].append(
            {
                "id": entity_id("case"),
                "institutionId": entity_id("school"),
                "programId": entity_id("program"),
                "candidateProgramId": entity_id("candidate"),
                "evidenceType": "case",
                "evidenceClass": "third_party_case",
                "verificationStatus": "pending",
                "summary": "Candidate mapping only",
                "backgroundDetails": {},
                "overlapCaseIds": [],
                "sourceRecordIds": [],
                "sourceIds": [],
            }
        )
        self.assertFalse(self.validator.is_valid(dataset))

    def test_degree_level_cultivation_path_and_degree_category_are_separate(self):
        dataset = minimal_dataset()
        dataset["programs"] = [
            {
                "id": entity_id("academic-master"),
                "officialName": "Academic Economics",
                "degreeLevel": "master",
                "programType": "research",
                "cultivationPath": "standard_master",
                "primaryInstitutionId": entity_id("school"),
                "institutionRoles": [],
                "unitRoles": [],
                "majors": [],
                "discipline": "economics",
                "careerTracks": [],
                "aliases": [],
                "verificationStatus": "verified",
                "officialUrl": None,
                "regionalDetails": {},
                "sourceRecordIds": [],
            },
            {
                "id": entity_id("direct-phd"),
                "officialName": "Direct PhD in Economics",
                "degreeLevel": "doctorate",
                "programType": "research",
                "cultivationPath": "direct_bachelor_doctorate",
                "primaryInstitutionId": entity_id("school"),
                "institutionRoles": [],
                "unitRoles": [],
                "majors": [],
                "discipline": "economics",
                "careerTracks": [],
                "aliases": [],
                "verificationStatus": "verified",
                "officialUrl": None,
                "regionalDetails": {},
                "sourceRecordIds": [],
            },
        ]
        dataset["credentials"] = [
            {
                "id": entity_id("credential"),
                "officialName": "Master of Economics",
                "degreeLevel": "master",
                "degreeCategory": "academic",
                "awardingInstitutionId": entity_id("school"),
                "sourceRecordIds": [],
            }
        ]
        self.validator.validate(dataset)
        self.assertNotEqual(
            dataset["programs"][0]["cultivationPath"],
            dataset["programs"][1]["cultivationPath"],
        )


if __name__ == "__main__":
    unittest.main()
