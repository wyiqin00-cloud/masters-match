import unittest

from scripts.unified.common import Builder, merge_values, stable_id


class UnifiedBuilderTest(unittest.TestCase):
    def test_verified_value_replaces_pending_placeholder(self):
        self.assertEqual(merge_values("待核验", "法国"), "法国")
        self.assertEqual(merge_values("法国", "待核验"), "法国")

    def test_duplicate_roles_merge_sources_without_duplicating_relationships(self):
        first = [{"unitId": "unit", "role": "admissions", "validYear": 2027, "sourceRecordIds": ["a"]}]
        second = [{"unitId": "unit", "role": "admissions", "validYear": 2027, "sourceRecordIds": ["b"]}]
        merged = merge_values(first, second)
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["sourceRecordIds"], ["a", "b"])

    def test_admin_unit_name_variants_are_preserved(self):
        builder = Builder()
        unit_id = stable_id("admin-unit", "same-unit")
        first = {
            "id": unit_id,
            "institutionId": stable_id("institution", "school"),
            "parentUnitId": None,
            "officialName": "Warrington College of Business, Fisher School of Accounting",
            "unitType": "unknown",
            "validYear": None,
            "details": {},
            "sourceRecordIds": [stable_id("source-record", "first")],
        }
        second = {
            **first,
            "officialName": "Warrington College of Business — Fisher School of Accounting",
            "sourceRecordIds": [stable_id("source-record", "second")],
        }
        builder.add("adminUnits", first)
        try:
            builder.add("adminUnits", second)
        except ValueError as error:
            self.fail(f"equivalent unit keys should merge: {error}")
        merged = next(item for item in builder.data["adminUnits"] if item["id"] == unit_id)
        self.assertEqual(merged["officialName"], first["officialName"])
        self.assertIn(second["officialName"], merged["details"]["nameVariants"])
        self.assertEqual(len(builder.data["adminUnits"]), 1)


if __name__ == "__main__":
    unittest.main()
