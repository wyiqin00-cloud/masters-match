import importlib.util
import unittest


class CostParsingTest(unittest.TestCase):
    def setUp(self):
        if importlib.util.find_spec("scripts.unified.costs") is None:
            self.fail("cost text parser is not implemented")
        from scripts.unified.costs import parse_cost_text

        self.parse = parse_cost_text

    def test_bentley_text_extracts_typed_amounts_without_losing_context(self):
        text = (
            "2027–2028学年费率尚未公布；2026–2027官方公布每门课 $6,335，"
            "MS最低10门（30学分）学费约 $63,350（另计可能的基础课）；"
            "校外住宿与生活等估算：本地学生 $26,835/年、国际学生 $27,085/年"
            "（含健康保险$2,650、国际生费$250）；申请费 $133"
        )
        rows = self.parse(
            text,
            source_record_id="record",
            intake_id="intake",
            default_currency="USD",
            id_prefix="bentley",
        )
        by_amount = {row["amountMin"]: row for row in rows}
        self.assertEqual(by_amount[6335]["period"], "course")
        self.assertEqual(by_amount[6335]["academicYear"], "2026–2027")
        self.assertEqual(by_amount[6335]["costType"], "tuition")
        self.assertTrue(by_amount[63350]["isEstimate"])
        self.assertEqual(by_amount[26835]["costType"], "living")
        self.assertEqual(by_amount[26835]["applicantGroup"], "local")
        self.assertEqual(by_amount[26835]["period"], "year")
        self.assertEqual(by_amount[27085]["applicantGroup"], "international")
        self.assertEqual(by_amount[2650]["costType"], "health_insurance")
        self.assertEqual(by_amount[133]["costType"], "application_fee")
        self.assertEqual(by_amount[133]["period"], "one_off")
        self.assertTrue(all(row["originalText"] for row in rows))

    def test_pending_approval_keeps_amount_and_pending_status(self):
        rows = self.parse(
            "HKD 508,000/项目，拟定待批",
            source_record_id="record",
            intake_id="intake",
            route_id="route",
            academic_year="2027",
            id_prefix="hku",
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["amountMin"], 508000)
        self.assertEqual(row["currency"], "HKD")
        self.assertEqual(row["period"], "total")
        self.assertEqual(row["amountStatus"], "pending_verification")
        self.assertFalse(row["isEstimate"])
        self.assertEqual(row["routeId"], "route")

    def test_dollar_sign_uses_regional_default_currency(self):
        row = self.parse(
            "学费 $30,000/年",
            source_record_id="record",
            intake_id="intake",
            default_currency="CAD",
            id_prefix="canada",
        )[0]
        self.assertEqual(row["currency"], "CAD")

    def test_currency_symbol_overrides_unknown_default_currency(self):
        rows = self.parse(
            "£85/申请，符合豁免条件另核。",
            source_record_id="record",
            intake_id="intake",
            default_currency="待核：尚未逐项确认",
            default_type="application_fee",
            id_prefix="fee",
        )
        self.assertEqual(rows[0]["currency"], "GBP")
        self.assertEqual(rows[0]["amountMin"], 85)
        self.assertEqual(rows[0]["period"], "one_off")

    def test_unpublished_text_has_no_amount_and_not_published_status(self):
        rows = self.parse(
            "2027–2028学年费率尚未公布；最低30学分",
            source_record_id="record",
            intake_id="intake",
            id_prefix="unknown",
        )
        self.assertEqual(len(rows), 1)
        self.assertIsNone(rows[0]["amountMin"])
        self.assertEqual(rows[0]["amountStatus"], "not_published")

    def test_parser_output_matches_unified_cost_schema(self):
        import json
        from pathlib import Path

        from jsonschema import Draft202012Validator

        from scripts.unified.common import stable_id

        schema = json.loads(
            (Path(__file__).resolve().parents[1] / "schemas/unified-data.schema.json").read_text(encoding="utf-8")
        )
        row = self.parse(
            "CNY 48,000/年，待最终审批",
            source_record_id=stable_id("source-record", "schema-test"),
            intake_id=stable_id("intake", "schema-test"),
            id_prefix="schema-test",
        )[0]
        Draft202012Validator(schema).evolve(schema={"$ref": "#/$defs/cost"}).validate(row)

    def test_explicit_estimate_and_range_are_preserved(self):
        rows = self.parse(
            "校外生活成本估算 GBP 1,821–1,893/月",
            source_record_id="record",
            intake_id="intake",
            default_type="living",
            id_prefix="living",
        )
        self.assertEqual(rows[0]["amountMin"], 1821)
        self.assertEqual(rows[0]["amountMax"], 1893)
        self.assertEqual(rows[0]["period"], "month")
        self.assertTrue(rows[0]["isEstimate"])


if __name__ == "__main__":
    unittest.main()
