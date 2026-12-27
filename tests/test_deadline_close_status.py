import json
import tempfile
import unittest
from contextlib import redirect_stdout
import io
from pathlib import Path
from unittest.mock import patch

from scripts import build_canonical
from scripts.build_canonical import infer_deadline_status


class InferDeadlineCloseStatusTests(unittest.TestCase):
    def test_conditional_early_close_with_future_deadline_is_not_closed(self):
        self.assertEqual(
            infer_deadline_status(
                "2027-02-02 23:59英国时间最终截止，可能提前关闭。",
                "2027-02-02 23:59 GMT最终截止，可能提前关闭。",
            ),
            "当届有效",
        )
        self.assertEqual(
            infer_deadline_status("", "2027-05-15截止，满额后可能关闭"),
            "当届有效",
        )
        self.assertEqual(
            infer_deadline_status("", "2027-05-15截止，随时可能关闭"),
            "当届有效",
        )
        self.assertEqual(
            infer_deadline_status("", "2027-05-15截止，满员可能提前关闭"),
            "当届有效",
        )

    def test_future_system_close_date_is_not_closed(self):
        self.assertEqual(
            infer_deadline_status(
                "秋季（8月）",
                "Round 2 2027-01-10；最终系统于2027-06-15关闭",
            ),
            "当届有效",
        )
        self.assertEqual(
            infer_deadline_status("", "最终轮 2027-05-01（系统 2027-05-15 关闭）"),
            "当届有效",
        )

    def test_explicitly_closed_remains_closed(self):
        self.assertEqual(infer_deadline_status("", "本轮申请已截止"), "已截止")
        self.assertEqual(infer_deadline_status("", "Fall 2027 申请已关闭"), "已截止")
        self.assertNotEqual(
            infer_deadline_status("", "正式报名2026-10-15至10-24，已结束。"), "已截止"
        )
        self.assertEqual(
            infer_deadline_status("已截止", "2027-06-15系统关闭"), "已截止"
        )
        self.assertEqual(
            infer_deadline_status("", "最终2027-06-15关闭", eu_availability="closed"),
            "已截止",
        )

    def test_ambiguous_bare_close_without_explicit_done_marker_is_not_closed(self):
        self.assertEqual(
            infer_deadline_status("", "2027年6月15日申请关闭，具体以门户为准"),
            "当届有效",
        )
        self.assertNotEqual(infer_deadline_status("", "申请关闭"), "已截止")

    def test_past_round_close_with_future_next_batch_deadline_not_closed(self):
        mit_text = (
            "仅春季入学，无2027秋季入学。下一开放批次为Spring 2028：申请开放2026年11月1日，"
            "截止2027年1月15日23:59（美东时间ET），2027年3月中旬放榜；"
            "2027春季入学的申请已于2026年1月15日截止；录取后可延期1年"
        )
        self.assertNotEqual(infer_deadline_status("", mit_text), "已截止")
        self.assertEqual(infer_deadline_status("", mit_text), "当届有效")

    def test_multi_round_close_date_order_consistent(self):
        for text in (
            "第一轮 2020年12月2日截止；第二轮 2099年1月5日截止",
            "第一轮 2020年12月2日截止；第二轮 截止2099年1月5日",
            "第一轮 截止2020年12月2日；第二轮 截止2099年1月5日",
            "第一轮 截止2020年12月2日；第二轮 2099年1月5日截止",
        ):
            with self.subTest(text=text):
                self.assertEqual(infer_deadline_status("2027", text), "当届有效")

    def test_rolling_unchanged(self):
        self.assertEqual(infer_deadline_status("滚动录取", ""), "滚动招生")
        self.assertEqual(
            infer_deadline_status("", "Rolling admissions, 招满为止"), "滚动招生"
        )
        self.assertEqual(
            infer_deadline_status("", "滚动申请；若满额可提前关闭"), "滚动招生"
        )

    def test_real_samples_rebuilt_not_closed(self):
        with tempfile.TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()):
            with patch.object(build_canonical, "OUT_DIR", Path(tmp)):
                build_canonical.main()
            programs = json.loads(
                (Path(tmp) / "programs.json").read_text(encoding="utf-8")
            )
        by_id = {p["id"]: p for p in programs}
        self.assertEqual(
            by_id["masters.eu-090bfbc46a81"]["deadlineStatus"], "开放/待核具体截点"
        )
        self.assertEqual(
            by_id["masters.reczz28lQgITsVY7"]["deadlineStatus"], "当届有效"
        )


if __name__ == "__main__":
    unittest.main()


def test_past_explicit_close_date_and_not_recruiting_cycle():
    from datetime import date
    from scripts.build_canonical import infer_deadline_status
    if date(2026, 12, 2) < date.today():
        assert infer_deadline_status("2027 Fall", "2026年12月2日（Fall 2027；申请2026年9月2日开放，12月2日关闭）。") == "已截止"
    st = infer_deadline_status("2027 Fall（待核具体开网）", "Fall 2027预计不招生，下一轮预计为Fall 2028")
    assert st == "待核"
    # Conditional early close with future final deadline still stays open.
    assert infer_deadline_status("2027/28", "最终截止 2027-02-02，可能提前关闭") != "已截止"
