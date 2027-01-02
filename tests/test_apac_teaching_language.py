"""Regression tests for #149: location is not evidence of teaching language."""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from scripts import apac_display, build_canonical, build_from_unified
from scripts.unified import build_dataset

ROOT = Path(__file__).resolve().parents[1]


class TeachingLanguageTests(unittest.TestCase):
    def test_both_web_builders_follow_project_evidence(self):
        dataset = build_dataset(ROOT)
        for builder in (build_canonical, build_from_unified):
            with self.subTest(builder=builder.__name__), tempfile.TemporaryDirectory() as tmp:
                with (
                    patch.object(builder, "OUT_DIR", Path(tmp)),
                    redirect_stdout(io.StringIO()),
                    patch.object(build_from_unified, "load_json", lambda path: dataset[Path(path).stem]),
                ):
                    builder.main()
                programs = json.loads((Path(tmp) / "programs.json").read_text(encoding="utf-8"))
                duke = [p for p in programs if "昆山杜克" in p["schoolNameZh"]]
                policy = next(p for p in duke if p["name"] == "Master of Environmental Policy")
                management = next(p for p in duke if p["name"].startswith("Master of Management Studies"))
                self.assertEqual(policy["teachingLanguage"], "英语")
                self.assertEqual(management["teachingLanguage"], "待核")

    def test_explicit_language_wins_and_unsupported_inferences_stay_unknown(self):
        for field, note, expected in [
            ("中文/英语", "", "待核"),
            ("中文授课；英语授课", "", "待核"),
            ("英语授课；英文", "", "英语"),
            ("中文；待核", "", "待核"),
            ("全英文", "中文授课", "全英文"),
            ("中文/英语", "", "待核"),
            ("中文授课；英语授课", "", "待核"),
            ("", "本科不限专业，英语授课，2年48学分", "英语"),
            ("", "本项目采用中文授课。", "中文"),
            ("", "非英语授课核英语成绩", "待核"),
            ("", "仅04方向英语授课", "待核"),
            ("", "英语成绩可豁免，需提交中文简历", "待核"),
            ("", "", "待核"),
        ]:
            with self.subTest(field=field, note=note):
                self.assertEqual(apac_display.teaching_language(field, note), expected)
