import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from scripts import build_canonical, build_from_unified
from scripts.apac_display import apac_costs
from scripts.unified import build_dataset

ROOT = Path(__file__).resolve().parents[1]


class ApacWebTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = build_dataset(ROOT)
        cls.pages = []
        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()):
            def read(name):
                return cls.dataset[Path(name).stem]

            for module in (build_canonical, build_from_unified):
                with patch.object(module, "OUT_DIR", Path(tmp)), patch.object(build_from_unified, "load_json", read):
                    module.main()
                    cls.pages.append(json.loads((Path(tmp) / "programs.json").read_text()))

    def test_hong_kong_duration_and_application_windows(self):
        for rows in self.pages:
            hk = {(r["schoolNameZh"], r["name"]): r for r in rows if r["schoolNameZh"] in
                  {"香港大学", "香港中文大学", "香港科技大学", "香港城市大学", "香港理工大学"}}
            self.assertEqual(len(hk), 59, str(list(hk)[:3]))
            self.assertEqual(sum(r["durationMonths"] is not None for r in hk.values()), 58)
            poly = hk["香港理工大学", "MSc in Accountancy"]
            self.assertEqual(poly["durationMonths"], 18)
            self.assertIn("非本地", poly["admissions"]["deadlines"])
            self.assertEqual([e["date"] for e in poly["events"]], ["2026-10-20", "2027-02-25"])
            hku = hk["香港大学", "Master of Finance"]
            self.assertEqual(hku["durationMonths"], 24)
            self.assertNotIn("finalDeadline", hku)
            self.assertIn("非最终轮", hku["admissions"]["deadlines"])
            econ = hk["香港中文大学", "MSc in Economics"]
            self.assertEqual(econ["finalDeadline"], "2027-02-22")
            self.assertEqual(len(econ["events"]), 3)
            self.assertNotIn("07-31", hk["香港中文大学", "MSc in Finance"]["admissions"]["deadlines"])
            self.assertEqual(hk["香港科技大学", "MSc in International Management"]["deadlineStatus"], "待核")
            self.assertNotIn("finalDeadline", hk["香港中文大学", "MSc in Leadership for Experience Economy"])

    def test_preview_cannot_replace_published_ids(self):
        self.assertEqual(build_from_unified.OUT_DIR, ROOT / "build/unified-preview")
        self.assertNotEqual(build_canonical.OUT_DIR, build_from_unified.OUT_DIR)
        published = json.loads((build_canonical.OUT_DIR / "programs.json").read_text())
        def identities(rows):
            return sorted((r["id"], r["schoolId"], r["name"]) for r in rows)
        self.assertEqual(identities(self.pages[0]), identities(published))
        self.assertIn("masters.eu-090bfbc46a81", {r["id"] for r in self.pages[0]})

    def test_duration_ceiling_is_not_normal_duration(self):
        parse = build_canonical.parse_duration_months
        self.assertIsNone(parse("1学年（2学期；最长3年内完成）"))
        self.assertIsNone(parse("最长 36 个月"))
        self.assertEqual(parse("1年，最长36个月"), 12)
        self.assertEqual(parse("标准4学期（2年，含第一、二学年之间的暑期实习）"), 24)

    def test_cityu_project_totals_from_published_fees(self):
        expected = {
            "MSc Professional Accounting and Corporate Governance": 348000,
            "MA International Accounting": 348000,
            "MSc Business and Data Analytics": 360000,
            "MSc in FinTech and Digital Assets": 384000,
            "MSc Operations and Supply Chain Management": 330000,
            "MSc Digital Transformation and Technological Innovation": 306000,
        }
        for page in self.pages:
            found = {}
            for p in page:
                if "香港城市大学" in p["schoolNameZh"] and p["name"] in expected:
                    found[p["name"]] = p["tuitionRaw"]
                    self.assertGreater(p["tuition"]["minWan"], 25)
            self.assertEqual(found, {k: f"HKD {v:,}/项目" for k, v in expected.items()})

    def test_no_unit_price_as_total(self):
        for period in ("credit", "year", "unknown", "EFTSL"):
            rows, quote = apac_costs([dict(costType="tuition", period=period, originalText="HKD 11,600")])
            self.assertFalse(rows)
            self.assertIsNone(quote["minWan"])
        for page in self.pages:
            units = [p for p in page if p["branch"] in ("asia_oceania", "asia-oceania")
                     and any(unit in p["tuitionRaw"] for unit in ("/年", "/EFTSL", "/学分"))]
            self.assertTrue(units)
            for p in units:
                self.assertIsNone(p["tuition"]["minWan"], p["name"])
                self.assertIsNone(p["tuition"]["maxWan"])

    def test_international_tuition_preferred_for_explicit_domestic_pair(self):
        tuition = build_canonical.parse_cny_tuition_wan
        pending = {"minWan": None, "maxWan": None, "display": "待核", "note": ""}

        ubc = tuition("2027 intake学费：本地生 CAD $46,322、国际生 CAD $75,436（Sauder官网学费表）；学生杂费约 CAD $1,119", "北美")
        self.assertEqual(ubc["minWan"], 35.2)
        self.assertEqual(ubc["maxWan"], 35.2)
        self.assertIn("CAD $75,436", ubc["display"])
        self.assertNotIn("USD", ubc["note"])
        self.assertIn("4.67", ubc["note"])
        self.assertIn("2026-12-24", ubc["note"])
        self.assertIn("boc.cn", ubc["note"])
        self.assertIn("46,322", ubc["note"])

        # Explicit USD pair keeps USD label and the existing USD reference rate, never CAD.
        usd_pair = tuition("学费：本地生 USD $32,000、国际生 USD $50,000", "北美")
        self.assertEqual(usd_pair["minWan"], 36.0)
        self.assertIn("USD $50,000", usd_pair["display"])
        self.assertNotIn("CAD", usd_pair["display"])

        # Unconfirmed currency in pair is not converted.
        unknown_cur = tuition("学费：本地生 $32,000、国际生 $50,000", "北美")
        self.assertEqual(unknown_cur, pending)

        # Full decimal is preserved; explicit minimum terms are prorated, others yield 待核.
        prorated = tuition(
            "学费：本地生 CAD $1,912.84、国际生 CAD $10,797.91/期（每年3期，最低3期）",
            "北美",
        )
        self.assertEqual(prorated["minWan"], round(10797.91 * 3 * 4.67 / 10000, 1))
        self.assertIn("按 3 期核算", prorated["display"])
        for per_term_text in (
            "学费：国际生 CAD $10,797.91/期",
            "学费：国际生 CAD $25,000/学期",
            "学费：国际生 CAD $10,797.91/学期",
        ):
            self.assertEqual(tuition(per_term_text, "北美"), pending, per_term_text)

        # Living/housing/stipend/fee contexts never enter total tuition via $ fallback.
        for non_tuition in (
            "校外住宿与生活等估算：本地学生 $26,835/年、国际学生 $27,085/年（含健康保险）",
            "学费另计；生活费约 $25,000/年",
            "学费另计；住宿费 $25,000",
            "学费另计；奖学金最高 $25,000",
            "学费另计；押金 $25,000",
        ):
            self.assertEqual(tuition(non_tuition, "北美"), pending, non_tuition)

        # Plain program total in USD with a tuition label still works.
        plain_total = tuition("2026–2027学费约 $63,350（不含杂费）", "北美")
        self.assertEqual(plain_total["minWan"], 45.6)

        canonical_page = self.pages[0]
        ubc_rec = next(p for p in canonical_page if p["id"] == "masters.reczz28mcDEnP4Ky")
        self.assertEqual(ubc_rec["tuition"]["minWan"], 35.2)
        self.assertIn("75,436", ubc_rec["tuition"]["display"])

    def test_fudan_rank_and_exam_are_not_shared(self):
        for page in self.pages:
            count = 0
            for p in page:
                if "复旦" not in p["schoolNameZh"]:
                    continue
                groups = {s["label"]: str(s["lines"]) for s in p.get("routeRequirements", [])}
                if "前20%" not in groups.get("推免", "") or "统考" not in groups:
                    continue
                count += 1
                self.assertNotIn("前20%", str(p["admissions"]))
                self.assertNotIn("前20%", groups["统考"])
                self.assertNotIn("统考初试", groups["推免"])
                self.assertIn("统考初试", groups["统考"])
            self.assertEqual(count, 5)

    def test_cny_project_totals_and_chinese_durations(self):
        tuition = build_canonical.parse_cny_tuition_wan
        self.assertEqual(tuition("CNY 318,000/项目", "大陆")["minWan"], 31.8)
        self.assertEqual(tuition("CNY 138,000/项目，分三年每年46,000元", "大陆")["minWan"], 13.8)
        # Unit prices and living-cost / budget lines are never a program total, in any region.
        pending = {"minWan": None, "maxWan": None, "display": "待核", "note": ""}
        for region in ("大陆", "香港", "北美", "欧洲"):
            for text in (
                "CNY 8,000/年",
                "每学年 CNY 30,000",
                "RMB 50,000/学分",
                "人民币 20,000 元/学期",
                "生活费预算 CNY 120,000",
                "预估总费用（含生活费）RMB 150,000",
            ):
                self.assertEqual(tuition(text, region), pending, (region, text))
        # A bare ¥ may be JPY, so only a mainland program may use it.
        self.assertEqual(tuition("¥1,200,000", "北美"), pending)
        self.assertEqual(tuition("¥210,000", "大陆")["minWan"], 21.0)
        # Duke Kunshan: China-student tuition counts, the total-cost estimate after it does not.
        duke = "学费为非中国学生 USD $69,900（中国学生 RMB ¥210,000）；非中国学生预估总费用（含医保、杂费、书本、生活）USD $102,971（中国学生 RMB ¥418,409）"
        self.assertEqual(tuition(duke, "北美")["minWan"], 21.0)

        duration = build_canonical.parse_duration_months
        self.assertEqual(duration("两年"), 24)
        self.assertEqual(duration("一年半"), 18)
        self.assertEqual(duration("直接攻博基本学制五年"), 60)
        self.assertIsNone(duration("01–05两年，06三年"))
        # 第X年 / 最后X年 / X年级 are stages or grades, not the length of the program.
        for text in ("最后一年完成", "第一年", "一年级"):
            self.assertIsNone(duration(text), text)
        self.assertEqual(duration("按两年制项目，Capstone 于最后一年完成"), 24)
        # A range keeps the bound next to 年, as the numeric form does.
        self.assertEqual(duration("2–3年"), 36)
        self.assertEqual(duration("两到三年"), 36)
        self.assertEqual(duration("两年到三年"), 36)

        for page in self.pages:
            apac = [p for p in page if p["branch"] in ("asia-oceania", "asia_oceania")]
            cuhk_sz = [
                p for p in apac
                if "香港中文大学（深圳）" in p["schoolNameZh"] and p.get("tuitionRaw") == "CNY 318,000/项目"
            ]
            self.assertTrue(cuhk_sz)
            for p in cuhk_sz:
                self.assertEqual((p["tuition"]["minWan"], p["tuition"]["maxWan"]), (31.8, 31.8), p["name"])
                self.assertIn("¥31.8", p["tuition"]["display"])
            stuck = [
                p["name"] for p in apac
                if "/项目" in str(p.get("tuitionRaw") or "") and p["tuition"]["display"] == "待核"
            ]
            self.assertEqual(stuck, [])
        cuhk_fe = next(
            p for p in self.pages[0]
            if "香港中文大学（深圳）" in p["schoolNameZh"] and p["name"] == "MSc in Financial Engineering"
        )
        self.assertEqual(cuhk_fe["durationMonths"], 24)

    def test_apac_test_policy_prefers_optional_exam_clause(self):
        policy = build_canonical.infer_apac_test_policy
        lang = "本科非英语授课须雅思6.5或托福iBT 100，托福新量表另核"
        self.assertEqual(policy("GMAT或GRE可选", lang), "可选/可豁免")
        self.assertEqual(
            policy("GMAT或GRE可选；2024年1月1日起参加的GMAT、GRE、托福及雅思须线下考试", lang),
            "可选/可豁免",
        )
        for fallback_lang in ("", lang, "GMAT不强制", "GRE无需提交"):
            self.assertEqual(policy("", fallback_lang), build_canonical.infer_test_policy(fallback_lang))
        mfe_exam = "岭院申请人须GMAT或GRE普通考试，申请时五年内。南洋理工SPMS特定豁免不适用"
        self.assertEqual(policy(mfe_exam, lang), build_canonical.infer_test_policy(lang))
        self.assertEqual(policy("GMAT或GRE可选，限单学位", lang), "可选/可豁免")

    def test_ntu_optional_gmat_policies_in_canonical(self):
        ev_list = json.loads((ROOT / "data" / "details" / "evidence.json").read_text(encoding="utf-8"))
        optional_keys = {
            tuple(ev["key"])
            for ev in ev_list
            if not ev.get("reviewOnly")
            and len(ev.get("key") or []) == 4
            and ev["key"][0] == "S15"
            and ev.get("fields", {}).get("考试") == "GMAT或GRE可选"
        }
        self.assertEqual(len(optional_keys), 4)

        canonical = self.pages[0]
        by_id = {p["id"]: p for p in canonical}
        expected_ids = {
            "ao.6a859d95cb92",
            "ao.4655b8405d85",
            "ao.95a1c309ec19",
            "ao.47e15c1e0af9",
        }
        matched = [
            p for p in canonical
            if p["schoolId"] == "s15" and any(
                k[1] == p["unit"] and k[2] == p["disciplineRaw"] and k[3] == p["route"]
                for k in optional_keys
            )
        ]
        self.assertEqual({p["id"] for p in matched}, expected_ids)
        for pid in expected_ids:
            self.assertEqual(by_id[pid]["admissions"]["testPolicy"], "可选/可豁免")
            self.assertIn("GMAT或GRE可选", by_id[pid]["admissions"]["standardizedTests"])

        nus_fin = by_id["ao.89f006538485"]
        self.assertEqual(nus_fin["admissions"]["standardizedTests"], "GMAT/GRE可选，限单学位")
        self.assertEqual(nus_fin["admissions"]["testPolicy"], "可选/可豁免")
        self.assertEqual(by_id["ao.9a0821156109"]["admissions"]["testPolicy"], "待核")


def test_apac_test_policy_negated_waiver_not_optional():
    policy = build_canonical.infer_apac_test_policy
    assert policy("GRE 必须提交，不可豁免", "IELTS 6.5") not in ("可选/可豁免", "免除/不要求")
    assert policy("GMAT required; no waiver allowed", "IELTS 6.5") not in ("可选/可豁免", "免除/不要求")
    assert policy("GMAT或GRE可选", "IELTS 6.5") == "可选/可豁免"
