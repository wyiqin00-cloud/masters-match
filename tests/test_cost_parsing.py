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

    def test_trinity_historical_slc_surcharge_is_not_tuition_and_keeps_year(self):
        from scripts.build_from_unified import build_tuition

        text = (
            "EUR 27,300；2027/28非欧盟学费，另2026/27 SLC €314为历史参考\n"
            "费用年份：2027/28\n费用状态：继承原表费用，未重核金额\n"
            "学费来源：https://www.tcd.ie/courses/postgraduate/courses/finance-msc/"
        )
        rows = self.parse(
            text,
            source_record_id="record",
            intake_id="intake",
            default_currency="EUR",
            academic_year="2027/28",
            id_prefix="trinity-msc-finance",
        )
        by_amount = {row["amountMin"]: row for row in rows if row["amountMin"] is not None}
        self.assertEqual(by_amount[27300]["costType"], "tuition")
        self.assertEqual(by_amount[27300]["academicYear"], "2027/28")
        self.assertEqual(by_amount[314]["costType"], "other")
        self.assertEqual(by_amount[314]["academicYear"], "2026/27")
        self.assertTrue(by_amount[314]["isEstimate"])
        expected = (21.3, 21.3, "约 ¥21.3 万", "EUR 27,300")
        self.assertEqual(build_tuition(rows), expected)
        self.assertEqual(build_tuition(rows[::-1]), expected)

    def test_equivalent_application_fee_restatements_are_deduplicated(self):
        lse = self.parse(
            "GBP 95（原币申请费，具体适用条件见原文）\n£95，适用豁免另核。",
            source_record_id="record",
            intake_id="intake",
            default_currency="GBP",
            default_type="application_fee",
            academic_year="2027/28",
            id_prefix="lse-fee",
        )
        self.assertEqual(len(lse), 1)
        self.assertEqual(lse[0]["amountMin"], 95)
        self.assertEqual(lse[0]["currency"], "GBP")

        epfl = self.parse(
            "CHF 150（原币申请费，具体适用条件见原文）\n"
            "外校海外本科学历CHF150，瑞士认可高校CHF50，EPFL等特定情形免除",
            source_record_id="record",
            intake_id="intake",
            default_currency="CHF",
            default_type="application_fee",
            academic_year="2027/28",
            id_prefix="epfl-fee",
        )
        self.assertEqual(sorted(row["amountMin"] for row in epfl), [50, 150])
        by_amount = {row["amountMin"]: row for row in epfl}
        self.assertEqual(by_amount[150]["applicantGroup"], "international")

        tracks = self.parse(
            "EUR 130（原币申请费，具体适用条件见原文）\n单一方向€130、两个方向€195",
            source_record_id="record",
            intake_id="intake",
            default_currency="EUR",
            default_type="application_fee",
            academic_year="2027/28",
            id_prefix="track-fee",
        )
        self.assertEqual(sorted(row["amountMin"] for row in tracks), [130, 195])

        distinct_stages = self.parse(
            "第一阶段 CHF 200，第二阶段 CHF 200",
            source_record_id="record",
            intake_id="intake",
            default_currency="CHF",
            default_type="application_fee",
            id_prefix="stage-fee",
        )
        self.assertEqual(len(distinct_stages), 2)

        multiline_stages = self.parse(
            "第一阶段 GBP 95（原币申请费）\n第二阶段 £95",
            source_record_id="record",
            intake_id="intake",
            default_currency="GBP",
            default_type="application_fee",
            id_prefix="multiline-stage-fee",
        )
        self.assertEqual(len(multiline_stages), 2)

        review_interview_stages = self.parse(
            "材料审核阶段申请费 GBP 95\n面试阶段申请费 £95",
            source_record_id="record",
            intake_id="intake",
            default_currency="GBP",
            default_type="application_fee",
            id_prefix="review-interview-fee",
        )
        self.assertEqual(len(review_interview_stages), 2)

    def test_europe_budget_basis_fx_metadata_is_not_parsed_as_living_cost(self):
        import json
        import shutil
        import tempfile
        from pathlib import Path

        from scripts.unified import build_dataset

        tmp = Path(tempfile.mkdtemp(prefix="mm_fx_test_"))
        try:
            shutil.copytree(Path(__file__).resolve().parents[1] / "data", tmp / "data")
            eu_path = tmp / "data/europe/programs.json"
            programs = json.loads(eu_path.read_text(encoding="utf-8"))
            target = next(p for p in programs if p.get("name") == "MSc Finance and Risk")
            target.setdefault("europe", {}).setdefault("costs", {})["budgetBasis"] = (
                "住宿参考：GBP 880–1025/月；"
                "生活费 GBP 1,500/月（生活费汇率：2026-12-18 GBP/CNY 8.57824268）；"
                "生活费来源：https://www.lse.ac.uk/study-at-lse/graduate/msc-finance-and-risk\n"
                "生活费汇率：2026-12-18 GBP/CNY 8.57824268\n"
                "生活费用状态：学校/地区生活费情景"
            )
            eu_path.write_text(json.dumps(programs, ensure_ascii=False), encoding="utf-8")

            dataset = build_dataset(tmp)
            target_prog = next(
                p for p in dataset["programs"] if p["officialName"] == "MSc Finance and Risk"
            )
            target_intakes = {
                i["id"] for i in dataset["intakes"] if i["programId"] == target_prog["id"]
            }
            target_costs = [c for c in dataset["costs"] if c["intakeId"] in target_intakes]
            living_or_housing = [c for c in target_costs if c["costType"] in {"living", "housing"}]
            self.assertFalse(
                any(c["amountMin"] is not None and c["amountMin"] < 50 for c in living_or_housing),
                f"FX rate leaked into living/housing costs: {living_or_housing}",
            )
            self.assertFalse(
                any((c.get("originalText") or "").startswith("生活费用状态：") for c in living_or_housing),
                f"Living status metadata leaked into living costs: {living_or_housing}",
            )
            amounts = {(c["costType"], c["amountMin"], c["amountMax"], c["currency"]) for c in living_or_housing}
            self.assertIn(("housing", 880.0, 1025.0, "GBP"), amounts)
            self.assertIn(("living", 1500.0, None, "GBP"), amounts)
            budgets = [c for c in target_costs if c["costType"] == "total_budget"]
            self.assertTrue(any("生活费汇率：2026-12-18 GBP/CNY 8.57824268" in c["originalText"] for c in budgets))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class NorthAmericaTuitionParsingTest(unittest.TestCase):
    def setUp(self):
        from scripts import build_canonical

        self.parse_na = lambda text: build_canonical.parse_cny_tuition_wan(text, "北美")

    def test_term_rate_prorated_by_explicit_minimum_terms(self):
        text = (
            "本地生 CAD $1,912.84/期、国际生 CAD $10,797.91/期"
            "（每年3期，最低3期）；另有学生杂费；奖学金与TA岗位另计"
        )
        res = self.parse_na(text)
        self.assertEqual(res["minWan"], 15.1)
        self.assertEqual(res["maxWan"], 15.1)
        self.assertIn("按 3 期核算", res["display"])
        self.assertIn("CAD", res["display"])
        self.assertIn("3", res["note"])
        self.assertIn("期", res["note"])
        self.assertIn("汇率", res["note"])
        self.assertIn("4.67", res["note"])

        usd_res = self.parse_na("本地生 $10,000/学期、国际生 $20,000/学期（最低4学期）；TA stipend $30,000/年")
        self.assertEqual((usd_res["minWan"], usd_res["maxWan"]), (57.6, 57.6))

    def test_scholarship_and_stipend_amounts_excluded(self):
        res = self.parse_na("奖学金 CAD $25,000；全项目学费 CAD $50,000")
        self.assertEqual((res["minWan"], res["maxWan"]), (round(50000 * 4.67 / 10000, 1), round(50000 * 4.67 / 10000, 1)))

        res2 = self.parse_na("学费与TA stipend 合计约 $45,000，未公布学费分摊明细")
        self.assertIsNone(res2["minWan"])
        self.assertIsNone(res2["maxWan"])
        self.assertEqual(res2["display"], "待核")

    def test_term_unit_price_without_minimum_terms_returns_pending(self):
        for text in (
            "学费 $20,000/学期，具体修读期数未明确",
            "国际生 CAD $3,360.55/期，每年3期；另有奖学金（CAD $25,000/年）",
            "学费 $1,949/credit，总学分要求以培养方案为准",
        ):
            res = self.parse_na(text)
            self.assertIsNone(res["minWan"], text)
            self.assertIsNone(res["maxWan"], text)
            self.assertEqual(res["display"], "待核", text)

    def test_other_regions_keep_existing_usd_handling(self):
        from scripts import build_canonical

        eu = build_canonical.parse_cny_tuition_wan("学费 USD $25,000", "欧洲")
        self.assertEqual((eu["minWan"], eu["maxWan"]), (18.0, 18.0))

    def test_real_ubc_samples_tuition(self):
        import json
        from pathlib import Path

        rows = json.loads(
            (Path(__file__).resolve().parents[1] / "data/north-america/programs.json").read_text(encoding="utf-8")
        )
        by_id = {row["id"]: row for row in rows}
        ma_raw = by_id["masters.reczz28mcDEnOnoE"]["delivery"]["tuitionAndCosts2027"]
        ma = self.parse_na(ma_raw)
        self.assertEqual((ma["minWan"], ma["maxWan"]), (round(10797.91 * 3 * 4.67 / 10000, 1), round(10797.91 * 3 * 4.67 / 10000, 1)))
        self.assertIn("按 3 期核算", ma["display"])
        self.assertIn("期", ma["note"])

        mscb_raw = by_id["masters.reczz28mcDGxArLw"]["delivery"]["tuitionAndCosts2027"]
        mscb = self.parse_na(mscb_raw)
        self.assertIsNone(mscb["minWan"])
        self.assertIsNone(mscb["maxWan"])
        self.assertEqual(mscb["display"], "待核")

        mscb_with_min = self.parse_na(mscb_raw.replace("每年3期", "每年3期，最低3期"))
        self.assertEqual(
            (mscb_with_min["minWan"], mscb_with_min["maxWan"]),
            (round(3360.55 * 3 * 4.67 / 10000, 1), round(3360.55 * 3 * 4.67 / 10000, 1)),
        )


if __name__ == "__main__":
    unittest.main()


class TuitionReviewRegressionTest(unittest.TestCase):
    def test_aim_total_and_ubc_international_parity_in_snapshot(self):
        from pathlib import Path
        import json
        root = Path(__file__).resolve().parents[1]
        from scripts.build_canonical import parse_cny_tuition_wan
        na_rows = json.loads((root / "data/north-america/programs.json").read_text(encoding="utf-8"))
        by_id = {r["id"]: r for r in na_rows}
        aim_raw = by_id["masters.reczz28lQgITsVSM"]["delivery"]["tuitionAndCosts2027"]
        aim = parse_cny_tuition_wan(aim_raw, "北美")
        self.assertEqual((aim["minWan"], aim["maxWan"]), (63.9, 63.9))
        self.assertIn("合计", aim["display"])

        snap = json.loads((root / "apps/web/src/data/canonical/programs.json").read_text(encoding="utf-8"))
        sby = {r["id"]: r["tuition"] for r in snap}
        self.assertEqual(sby["masters.reczz28mcDEnP4Ky"]["minWan"], 35.2)
        self.assertEqual(sby["masters.reczz28mcDEnPcjJ"]["minWan"], 27.2)
        self.assertEqual(sby["masters.reczz28mcDEnOlY3"]["minWan"], 29.6)


class TuitionTierAndPeriodRegressionTest(unittest.TestCase):
    def test_four_review_samples_use_right_tier_and_total(self):
        from pathlib import Path
        import json
        from scripts.build_canonical import parse_cny_tuition_wan
        root = Path(__file__).resolve().parents[1]
        na = json.loads((root / "data/north-america/programs.json").read_text(encoding="utf-8"))
        by_id = {r["id"]: r for r in na}
        expected = {
            "masters.reczz28lQgITsVdS": 51.7,
            "masters.reczz28lQgITsfli": 46.4,
            "masters.reczz28lQgITsh0f": 37.3,
            "masters.reczz28lQgITsh5x": 37.1,
        }
        for pid, wan in expected.items():
            res = parse_cny_tuition_wan(by_id[pid]["delivery"]["tuitionAndCosts2027"], "北美")
            self.assertEqual((res["minWan"], res["maxWan"]), (wan, wan), pid)
