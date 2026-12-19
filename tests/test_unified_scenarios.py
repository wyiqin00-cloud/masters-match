import unittest
from pathlib import Path

from scripts.unified import build_dataset
from scripts.unified.common import load_json


ROOT = Path(__file__).resolve().parents[1]


class UnifiedRealScenarioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = build_dataset(ROOT)

    def test_unknown_event_timezone_is_not_invented(self):
        raw = load_json(ROOT / "data/details/evidence.json")
        candidates = [
            (index, event)
            for index, item in enumerate(raw)
            for event in item.get("events", [])
            if event.get("zone") == "未核" and event.get("time")
        ]
        self.assertTrue(candidates)
        index, event = candidates[0]
        records = [
            item
            for item in self.dataset["sourceRecords"]
            if item["collection"] == "data/details/evidence.json"
            and item["externalKey"].startswith(f"{index}:")
        ]
        self.assertEqual(len(records), 1)
        event_ids = {
            link["entityId"]
            for link in records[0]["canonicalLinks"]
            if link["entityType"] == "admissionEvent"
        }
        events = [item for item in self.dataset["admissionEvents"] if item["id"] in event_ids]
        target = next(
            item
            for item in events
            if item["deadlineAt"] == f"{event['date']}T{event['time']}"
        )
        self.assertIsNone(target["timeZone"])
        self.assertNotIn("+", target["deadlineAt"])
        self.assertEqual(target["datePrecision"], "minute")

    def test_date_only_event_keeps_date_precision(self):
        record = next(
            item
            for item in self.dataset["sourceRecords"]
            if item["collection"] == "data/details/evidence.json"
            and item["externalKey"].startswith("6:")
        )
        event_ids = {
            link["entityId"]
            for link in record["canonicalLinks"]
            if link["entityType"] == "admissionEvent"
        }
        event = next(
            item
            for item in self.dataset["admissionEvents"]
            if item["id"] in event_ids and item["deadlineAt"] == "2026-10-31"
        )
        self.assertEqual(event["datePrecision"], "date")
        self.assertIsNone(event["timeZone"])

    def test_scoped_rule_traces_to_evidence_source_and_raw_record(self):
        rule = next(
            item
            for item in self.dataset["admissionRules"]
            if item["id"] == "604f0127-77b4-5c51-ab56-53381fb8cc0f"
        )
        evidence = next(
            item for item in self.dataset["evidence"] if item["id"] == rule["evidenceIds"][0]
        )
        source = next(item for item in self.dataset["sources"] if item["id"] == evidence["sourceId"])
        record = next(
            item
            for item in self.dataset["sourceRecords"]
            if item["id"] == evidence["sourceRecordIds"][0]
        )
        self.assertTrue(source["url"].startswith("https://"))
        self.assertEqual(record["rawPayload"]["key"][:3], ["S26", "金融学院", "金融 025100"])
        self.assertEqual(record["rawPayload"]["key"][3], "专硕统考")
        self.assertIn("方向规则", record["rawPayload"]["fields"])

    def test_nonformal_records_never_publish_candidates(self):
        forbidden = {"program", "intake", "admissionRoute", "track"}
        violations = [
            (record["id"], link["entityType"])
            for record in self.dataset["sourceRecords"]
            if record["publicationStatus"] != "formal"
            for link in record["canonicalLinks"]
            if link["entityType"] in forbidden
        ]
        self.assertEqual(violations, [])

    def test_uzh_eth_joint_program_keeps_both_institutions(self):
        target_names = {"University of Zurich", "ETH Zurich"}
        target_ids = {
            item["id"]
            for item in self.dataset["institutions"]
            if item["officialName"] in target_names
        }
        self.assertEqual(len(target_ids), 2)
        matches = [
            item
            for item in self.dataset["programs"]
            if target_ids <= {role["institutionId"] for role in item["institutionRoles"]}
        ]
        self.assertTrue(matches)
        self.assertTrue(all(item["primaryInstitutionId"] in target_ids for item in matches))

    def test_current_unknown_and_historical_amount_coexist(self):
        intake_id = "17a47358-bba4-5dfd-95c9-df58e1626c4f"
        costs = [
            item
            for item in self.dataset["costs"]
            if item["intakeId"] == intake_id and item["costType"] == "tuition"
        ]
        self.assertTrue(
            any(
                item["amountMin"] is None and item["amountStatus"] == "not_published"
                for item in costs
            )
        )
        self.assertTrue(any(item["amountMin"] == 63350 for item in costs))
        self.assertFalse(any(item["amountMin"] == 0 for item in costs))


if __name__ == "__main__":
    unittest.main()
