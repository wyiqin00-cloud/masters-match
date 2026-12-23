import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.unified import Builder, build_asia_oceania, build_dataset
from scripts.unified.asia_review import evidence_status
from scripts.unified.common import load_json


ROOT = Path(__file__).resolve().parents[1]


class UnifiedRealScenarioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = build_dataset(ROOT)

    def test_asia_unreviewed_evidence_remains_pending(self):
        raw = load_json(ROOT / "data/details/evidence.json")
        self.assertGreaterEqual(len(raw), 183)
        self.assertTrue(any(item["cycle"] == "2027" for item in raw))
        records = {
            item["id"]: item["rawPayload"]
            for item in self.dataset["sourceRecords"]
            if item["collection"] == "data/details/evidence.json"
        }
        seen = set()
        for item in self.dataset["evidence"]:
            for rid in item["sourceRecordIds"]:
                if rid in records:
                    record = records[rid]
                    expected = record.get("verificationStatus", record.get("humanReview", {}).get("decision", "pending"))
                    self.assertEqual(item["verificationStatus"], expected)
                    if "humanReview" not in record:
                        self.assertNotEqual(item["verificationStatus"], "verified")
                    self.assertEqual(item["checkedAt"], records[rid]["checked"])
                    seen.add(rid)
        self.assertEqual(len(seen), len(raw))

    def test_field_reviews_do_not_upgrade_whole_blocks(self):
        rows = [r["rawPayload"] for r in self.dataset["sourceRecords"]
                if r["collection"] == "data/details/evidence.json" and "fieldReview" in r["rawPayload"]]
        self.assertEqual(len(rows), 4)
        for r in rows:
            expected = {"S02": {"2027 计划 / 拟推免（人）"}, "S27": {"学制", "方向学费"},
                        "S09": {"医保", "学费"}}[r["key"][0]]
            self.assertEqual(set(r["fieldReview"]["confirmed"]), expected)
            self.assertEqual(evidence_status(r), "pending")
            with self.assertRaises(ValueError):
                evidence_status(dict(r, fields={}))

    def test_apac_evidence_requires_traceable_review(self):
        block = {"cycle": "2027", "checked": "2025-01-01"}
        self.assertEqual(evidence_status(block), "pending")
        review = dict(decision="verified", reviewerId="fixture", reviewedAt="2025-01-02", reference="test-1")
        self.assertEqual(evidence_status(dict(block, cycle="通用", humanReview=review)), "verified")
        self.assertEqual(evidence_status(dict(block, verificationStatus="conflict")), "conflict")
        for invalid in (dict(verificationStatus="verified"), dict(humanReview=dict(review, reference="")),
                        dict(humanReview=review, verificationStatus="pending"),
                        dict(humanReview=dict(review, reviewedAt="2024-12-31"))):
            with self.assertRaises(ValueError):
                evidence_status(dict(block, **invalid))

    def test_apac_adapter_preserves_human_review_without_upgrading_neighbors(self):
        def fixture(path):
            items = load_json(path)
            if path.name != "evidence.json":
                return items
            items[0].update(checked="2025-01-01", verificationStatus="verified", humanReview={
                "decision": "verified", "reviewerId": "fixture", "reviewedAt": "2025-01-02",
                "reference": "test-1",
            })
            return items[:2]

        builder = Builder()
        with patch("scripts.unified.asia_oceania.load_json", side_effect=fixture):
            build_asia_oceania(builder, ROOT)
        descriptor = next(d for d in builder.data["datasets"] if d["id"] == "asia-oceania")
        self.assertEqual(descriptor["counts"]["evidence"], 2)
        records = {r["id"]: r["rawPayload"] for r in builder.data["sourceRecords"]
                   if r["collection"] == "data/details/evidence.json"}
        output = {e["verificationStatus"]: records[e["sourceRecordIds"][0]]
                  for e in builder.data["evidence"] if e["sourceRecordIds"][0] in records}
        self.assertEqual(set(output), {"pending", "verified"})
        self.assertEqual(output["verified"]["humanReview"]["reference"], "test-1")

    def test_apac_mixed_exam_fields_and_cross_channel_fees(self):
        routes = {r["id"]: r for r in self.dataset["admissionRoutes"]}
        rules = {r["id"]: r for r in self.dataset["admissionRules"]}
        schools = set()
        quarantined = 0
        for record in self.dataset["sourceRecords"]:
            if record["collection"] != "data/details/evidence.json":
                continue
            raw = record["rawPayload"]
            links = record["canonicalLinks"]
            if raw.get("reviewOnly"):
                self.assertEqual(record["publicationStatus"], "review")
                self.assertTrue({"admissionRoute", "cost", "admissionEvent", "admissionRule"}.isdisjoint(
                    l["entityType"] for l in links))
            if "仅统考目录" in raw["fields"].get("学费参考", ""):
                self.assertEqual(record["publicationStatus"], "review")
                self.assertEqual({l["entityType"] for l in links}, {"reviewItem", "source", "evidence"})
                quarantined += 1
            if "统考初试" not in raw["fields"] or "推免" not in raw["key"][3]:
                continue
            schools.add(raw["key"][0])
            linked = [routes[l["entityId"]] for l in links if l["entityType"] == "admissionRoute"]
            self.assertEqual({r["routeType"] for r in linked}, {"national_exam", "recommendation_exemption"})
            for route in linked:
                exam = route["routeType"] == "national_exam"
                applicable = [rules[l["entityId"]] for l in links if l["entityType"] == "admissionRule"
                              and rules[l["entityId"]]["routeId"] == route["id"]]
                categories = {r["category"] for r in applicable}
                self.assertEqual("统考初试" in categories, exam)
                if not exam:
                    self.assertNotIn("复试", categories)
                fields = route["details"]["evidenceFields"]
                self.assertEqual(any("统考初试" in f for f in fields), exam)
                if not exam:
                    self.assertFalse(any("统考为" in str(f) for f in fields))
        self.assertEqual(schools, {"S02", "S03"})
        self.assertEqual(quarantined, 9)

    def test_asia_route_scope_and_cost_units(self):
        raw = load_json(ROOT / "data/details/evidence.json")
        by_route = {}
        for item in raw:
            by_route.setdefault(tuple(item["key"]), []).append(item)
        self.assertEqual(len(by_route), 363)
        for (school, unit, program, route), blocks in by_route.items():
            fields = {k: v for block in blocks for k, v in block["fields"].items()}
            if (school, program) in {("S17", "Master of Analytics"), ("S22", "Master of Business Analytics")}:
                self.assertTrue({"住宿", "医保", "生活费"}.isdisjoint(fields))
            if school == "S09":
                self.assertIn("USD", fields["学费"])
                self.assertIn("待核", fields["学费"])
            if school == "S20":
                self.assertIn("/年", fields["学费"])
            if school == "S27" and route == "本科直博":
                self.assertEqual(fields["学费"], "CNY 10,000/年")
            if school == "S27" and "滴水湖" in unit:
                self.assertNotIn("学费", fields)
                self.assertEqual(sum("方向学费" in b["fields"] for b in blocks), 2)

    def test_apac_costs_keep_units_year_and_provisional_status(self):
        records = {
            item["id"]: item["rawPayload"] for item in self.dataset["sourceRecords"]
            if item["collection"] == "data/details/evidence.json"
            and "学费" in item["rawPayload"]["fields"]
        }
        seen = set()
        for cost in self.dataset["costs"]:
            for rid in cost["sourceRecordIds"]:
                if rid not in records:
                    continue
                seen.add(rid)
                raw = records[rid]
                text = raw["fields"]["学费"]
                self.assertEqual(cost["academicYear"], raw["cycle"])
                self.assertEqual(cost["currency"], text.split()[0])
                self.assertEqual(cost["costType"], "tuition")
                self.assertEqual(cost["amountMin"], float(text.split()[1].split("/")[0].replace(",", "")))
                if raw["key"][0] in {"S17", "S18", "S19", "S20", "S21", "S22"}:
                    self.assertEqual(cost["applicantGroup"], "international")
                if "/年" in text:
                    self.assertEqual(cost["period"], "year")
                if "/项目" in text:
                    self.assertEqual(cost["period"], "total")
                if "/学分" in text:
                    self.assertEqual(cost["period"], "credit")
                if "/EFTSL" in text:
                    self.assertNotEqual(cost["period"], "total")
                if "待" in text:
                    self.assertEqual(cost["amountStatus"], "pending_verification")
        self.assertEqual(seen, set(records))

    def test_combined_paths_keep_scoped_evidence_separate(self):
        routes = {r["id"]: r["routeType"] for r in self.dataset["admissionRoutes"]}
        checked = set()
        for record in self.dataset["sourceRecords"]:
            if record["collection"] != "data/details/evidence.json":
                continue
            raw = record["rawPayload"]
            expected = raw.get("routeType")
            if raw["scope"] == "仅推免":
                expected = "recommendation_exemption"
            if expected:
                linked = {routes[link["entityId"]] for link in record["canonicalLinks"]
                          if link["entityType"] == "admissionRoute"}
                self.assertEqual(linked, {expected}, raw["key"])
                checked.add(expected)
        self.assertEqual(checked, {"national_exam", "recommendation_exemption"})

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
