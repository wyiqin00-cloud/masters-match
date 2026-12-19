import copy
import json
import re
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator

from scripts.unified import build_dataset


ROOT = Path(__file__).resolve().parents[1]
SPEC_PATH = ROOT / "docs" / "api" / "unified-data-api.openapi.json"


def resolve_local_refs(value, document):
    if isinstance(value, dict):
        if "$ref" in value:
            target = document
            for part in value["$ref"][2:].split("/"):
                target = target[part.replace("~1", "/").replace("~0", "~")]
            return resolve_local_refs(copy.deepcopy(target), document)
        return {key: resolve_local_refs(item, document) for key, item in value.items()}
    if isinstance(value, list):
        return [resolve_local_refs(item, document) for item in value]
    return value


class UnifiedContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = json.loads(SPEC_PATH.read_text(encoding="utf-8")) if SPEC_PATH.exists() else None
        cls.dataset = build_dataset(ROOT)

    def setUp(self):
        if self.spec is None:
            self.fail("OpenAPI contract is not implemented")

    def test_openapi_version_and_required_endpoints(self):
        self.assertTrue(self.spec["openapi"].startswith("3.1"))
        expected = {
            "/api/v1/datasets/current",
            "/api/v1/institutions",
            "/api/v1/institutions/{institutionId}",
            "/api/v1/programs",
            "/api/v1/programs/{programId}",
            "/api/v1/intakes/{intakeId}",
            "/api/v1/sources/{sourceId}",
            "/api/v1/taxonomies",
            "/api/v1/matches:evaluate",
        }
        self.assertEqual(expected, set(self.spec["paths"]))

    def test_operation_ids_references_and_path_parameters_are_valid(self):
        operation_ids = []
        for path, path_item in self.spec["paths"].items():
            declared = {
                re.sub(r"^\{|\}$", "", part)
                for part in re.findall(r"\{[^}]+\}", path)
            }
            for method, operation in path_item.items():
                if method not in {"get", "post"}:
                    continue
                operation_ids.append(operation["operationId"])
                actual = {item["name"] for item in operation.get("parameters", []) if item["in"] == "path"}
                self.assertEqual(declared, actual, path)
        self.assertEqual(len(operation_ids), len(set(operation_ids)))

        def walk(value):
            if isinstance(value, dict):
                if "$ref" in value:
                    self.assertTrue(value["$ref"].startswith("#/"))
                    resolve_local_refs(value, self.spec)
                for item in value.values():
                    walk(item)
            elif isinstance(value, list):
                for item in value:
                    walk(item)

        walk(self.spec)

    def test_component_examples_match_their_response_schemas(self):
        bindings = {
            "NorthAmericaProgramsExample": "ProgramListResponse",
            "EuropeBudgetIntakeExample": "IntakeResponse",
            "AsiaRouteUnknownMatchExample": "MatchResponse",
            "LseSourceTraceExample": "SourceResponse",
        }
        for example_name, schema_name in bindings.items():
            with self.subTest(example=example_name):
                example = self.spec["components"]["examples"][example_name]["value"]
                schema = resolve_local_refs(
                    self.spec["components"]["schemas"][schema_name], self.spec
                )
                Draft202012Validator(schema).validate(example)

    def test_examples_use_real_unified_ids_and_names(self):
        examples = self.spec["components"]["examples"]
        north_america = examples["NorthAmericaProgramsExample"]["value"]["data"]
        programs = {item["id"]: item for item in self.dataset["programs"]}
        for item in north_america:
            self.assertEqual(programs[item["id"]]["officialName"], item["officialName"])
        self.assertEqual({item["degreeLevel"] for item in north_america}, {"master", "doctorate"})

        budget = examples["EuropeBudgetIntakeExample"]["value"]["data"]
        actual_intake = next(
            item for item in self.dataset["intakes"] if item["id"] == budget["id"]
        )
        self.assertTrue(budget["sourceRecordIds"])
        self.assertEqual(budget["sourceRecordIds"], actual_intake["sourceRecordIds"])
        tuition = next(item for item in budget["costs"] if item["costType"] == "tuition")
        self.assertEqual(tuition["amountMin"], 48500)
        self.assertEqual(tuition["currency"], "GBP")

        match = examples["AsiaRouteUnknownMatchExample"]["value"]["results"][0]
        self.assertIn(match["programId"], programs)
        self.assertEqual(match["routeId"], "476ebd4d-cad0-5250-81e5-8d3d2666bce7")
        self.assertEqual(match["eligibility"], "unknown")
        self.assertTrue(match["ruleResults"][0]["evidenceIds"])
        self.assertTrue(match["nextActions"])

        source = examples["LseSourceTraceExample"]["value"]["data"]
        self.assertEqual(source["id"], "7b4c437f-0ab9-53d0-8ba7-a5abe9ee91ed")
        self.assertEqual(
            source["url"],
            "https://www.lse.ac.uk/study-at-lse/graduate/msc-finance-and-risk",
        )

    def test_contract_enums_match_unified_schema(self):
        unified = json.loads(
            (ROOT / "schemas" / "unified-data.schema.json").read_text(encoding="utf-8")
        )
        schemas = self.spec["components"]["schemas"]
        self.assertEqual(schemas["DegreeLevel"]["enum"], unified["$defs"]["degreeLevel"]["enum"])
        self.assertEqual(
            schemas["CultivationPath"]["enum"], unified["$defs"]["cultivationPath"]["enum"]
        )
        self.assertEqual(
            schemas["ValueStatus"]["enum"],
            unified["$defs"]["admissionRule"]["properties"]["valueStatus"]["enum"],
        )

    def test_cost_contract_exposes_route_amount_status_and_applicant_group(self):
        schema = resolve_local_refs(self.spec["components"]["schemas"]["Cost"], self.spec)
        self.assertTrue(
            {"routeId", "applicantGroup", "amountStatus", "label"} <= set(schema["required"])
        )
        value_status = resolve_local_refs(
            self.spec["components"]["schemas"]["ValueStatus"], self.spec
        )
        self.assertEqual(schema["properties"]["amountStatus"]["enum"], value_status["enum"])

    def test_match_response_separates_eligibility_fit_unknown_and_actions(self):
        result_schema = resolve_local_refs(
            self.spec["components"]["schemas"]["MatchResult"], self.spec
        )
        required = set(result_schema["required"])
        self.assertTrue(
            {
                "eligibility",
                "fitAssessment",
                "ruleResults",
                "missingProfileFields",
                "informationGaps",
                "nextActions",
            }
            <= required
        )
        self.assertNotIn("admissionProbability", json.dumps(self.spec))


if __name__ == "__main__":
    unittest.main()
