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

    def test_cmu_total_estimate_and_unpublished_year_keep_distinct_context(self):
        rows = self.parse(
            "CMU SFS 2026-27学年学费 $29,570/学期（MAM/MSISPM/MSHCA同表）；"
            "2027-28学年学费尚未公布。按2026-27标准，两年四学期学费约 "
            "$118,280（仅学费，未含约$520/学期杂费、保险与生活费用）。",
            source_record_id="record",
            intake_id="intake",
            default_currency="USD",
            academic_year="2027 Fall",
            id_prefix="cmu",
        )
        by_amount = {row["amountMin"]: row for row in rows if row["amountMin"] is not None}
        self.assertEqual(by_amount[29570]["period"], "term")
        self.assertEqual(by_amount[29570]["academicYear"], "2026-27")
        self.assertEqual(by_amount[118280]["period"], "total")
        self.assertEqual(by_amount[118280]["academicYear"], "2026-27")
        self.assertTrue(by_amount[118280]["isEstimate"])
        unpublished = next(
            row for row in rows if row["amountMin"] is None and row["academicYear"] == "2027-28"
        )
        self.assertEqual(unpublished["amountStatus"], "not_published")

    def test_full_verification_date_is_not_an_academic_year(self):
        rows = self.parse(
            "EUR 120。院系FAQ规定每申请一个项目缴120欧元。\n"
            "申请费年份：官网现行申请规则（2026-12-19核验）",
            source_record_id="record",
            intake_id="intake",
            default_type="application_fee",
            academic_year="2027/28",
            id_prefix="ku-leuven-fee",
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["amountMin"], 120)
        self.assertEqual(rows[0]["currency"], "EUR")
        self.assertIsNone(rows[0]["academicYear"])

    def test_post_modifier_misc_fee_and_enrollment_charge_are_not_tuition(self):
        cmu_rows = self.parse(
            "按2026-27标准，两年四学期学费约 $118,280（仅学费，未含约$520/学期杂费、保险与生活费用）。",
            source_record_id="record",
            intake_id="intake",
            default_currency="USD",
            id_prefix="cmu-fees",
        )
        cmu_by_amount = {row["amountMin"]: row for row in cmu_rows}
        self.assertEqual(cmu_by_amount[118280]["costType"], "tuition")
        self.assertEqual(cmu_by_amount[520]["costType"], "other")
        self.assertEqual(cmu_by_amount[520]["period"], "term")

        jhu_rows = self.parse(
            "9个月全日制学费 USD $78,500，另加入学注册费 USD $1,000。",
            source_record_id="record",
            intake_id="intake",
            default_currency="USD",
            id_prefix="jhu-fees",
        )
        jhu_by_amount = {row["amountMin"]: row for row in jhu_rows}
        self.assertEqual(jhu_by_amount[78500]["costType"], "tuition")
        self.assertEqual(jhu_by_amount[1000]["costType"], "other")

    def test_mixed_currency_range_is_pending_without_numeric_interval(self):
        original = "USD 30,000 – CAD 45,000"
        rows = self.parse(
            original,
            source_record_id="record",
            intake_id="intake",
            id_prefix="mixed-currency",
        )
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertIsNone(row["amountMin"])
        self.assertIsNone(row["amountMax"])
        self.assertIsNone(row["currency"])
        self.assertEqual(row["amountStatus"], "pending_verification")
        self.assertEqual(row["originalText"], original)

    def test_lbs_first_and_second_year_amounts_keep_currency_and_period(self):
        rows = self.parse(
            "GBP 54,950.00（第一年54950英镑，复旦第二年人民币168000元；"
            "另学生会200英镑（两地生活费分开估算））\n费用年份：2027/28",
            source_record_id="record",
            intake_id="intake",
            default_currency="GBP",
            academic_year="2027/28",
            id_prefix="lbs",
        )
        amounts = {
            (row["amountMin"], row["currency"]): row
            for row in rows
            if row["amountMin"] is not None
        }
        self.assertIn((54950, "GBP"), amounts)
        self.assertIn((168000, "CNY"), amounts)
        for key in ((54950, "GBP"), (168000, "CNY")):
            self.assertEqual(amounts[key]["period"], "year")
            self.assertEqual(amounts[key]["academicYear"], "2027/28")
            self.assertNotEqual(amounts[key]["period"], "total")

    def test_nhh_year_and_kcl_historical_estimate_positive_controls(self):
        nhh = self.parse(
            "NOK 200,000/年，两年400,000（原表政策字段；费用年份与原文一致）",
            source_record_id="record",
            intake_id="intake",
            default_currency="NOK",
            id_prefix="nhh",
        )
        nhh_yearly = next(row for row in nhh if row["amountMin"] == 200000)
        self.assertEqual(nhh_yearly["currency"], "NOK")
        self.assertEqual(nhh_yearly["period"], "year")

        kcl = self.parse(
            "GBP 45,100.00（全日制国际生整个项目学费）\n"
            "费用年份：2026/27\n费用状态：历史官方参考",
            source_record_id="record",
            intake_id="intake",
            default_currency="GBP",
            academic_year="2027/28",
            id_prefix="kcl",
        )
        self.assertEqual(kcl[0]["amountMin"], 45100)
        self.assertEqual(kcl[0]["academicYear"], "2026/27")
        self.assertTrue(kcl[0]["isEstimate"])

    def test_following_amount_labels_do_not_relabel_the_preceding_charge(self):
        def parsed(text, currency="USD"):
            rows = self.parse(
                text,
                source_record_id="record",
                intake_id="intake",
                default_currency=currency,
                id_prefix="context-labels",
            )
            return {row["amountMin"]: row for row in rows if row["amountMin"] is not None}

        self.assertEqual(parsed("国际生$51,499（另需ISSS健康保险）")[51499]["costType"], "tuition")
        self.assertEqual(
            parsed("3 学期合计约 $84,163.50 USD（不含生活费）")[84163.5]["costType"],
            "tuition",
        )
        columbia = parsed(
            "2026-27学年学费为 USD $2,858/学分（36学分总计约$102,888），另收申请费$150。"
        )
        self.assertEqual(columbia[2858]["costType"], "tuition")
        self.assertEqual(columbia[102888]["costType"], "tuition")
        self.assertEqual(columbia[150]["costType"], "application_fee")
        jhu = parsed("同院标准为$78,500 + $1,000注册费")
        self.assertEqual(jhu[78500]["costType"], "tuition")
        self.assertEqual(jhu[1000]["costType"], "other")
        self.assertEqual(
            parsed("学费与必修杂费合计 $68,093 USD")[68093]["costType"],
            "tuition",
        )
        self.assertEqual(
            parsed("接受Offer押金 CAD $1,000（抵扣学费）", "CAD")[1000]["costType"],
            "deposit",
        )
        totals = parsed("学费$90,900 + Program Fee $500 = 学费及杂费合计$91,400")
        self.assertTrue(all(totals[amount]["costType"] == "tuition" for amount in (90900, 500, 91400)))
        activities = parsed("另计健康服务费 $1,288、学生活动费 $150")
        self.assertNotIn(activities[1288]["costType"], {"health_insurance", "living"})
        self.assertNotIn(activities[150]["costType"], {"health_insurance", "living"})

    def test_explicit_term_suffix_beats_program_year_label(self):
        rows = self.parse(
            "第一年匹兹堡杂费 $520/学期，第二年洛杉矶杂费 $367/学期",
            source_record_id="record",
            intake_id="intake",
            default_currency="USD",
            id_prefix="cmu-meim",
        )
        periods = {row["amountMin"]: row["period"] for row in rows if row["amountMin"] is not None}
        self.assertEqual(periods[520], "term")
        self.assertEqual(periods[367], "term")


if __name__ == "__main__":
    unittest.main()
