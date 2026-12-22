import itertools
import unittest

from scripts.build_from_unified import build_tuition


def cost(record_id, cost_type, amount=None, currency="EUR", note="", maximum=None):
    return {
        "id": record_id,
        "costType": cost_type,
        "amountMin": amount,
        "amountMax": maximum,
        "currency": currency,
        "originalText": note,
    }


class TuitionDisplayTest(unittest.TestCase):
    def test_fee_and_other_costs_cannot_supply_tuition_or_note(self):
        rows = [
            cost("01", "application_fee", 200, note="Application fee EUR 200"),
            cost("02", "living", 12000, note="Living EUR 12,000"),
            cost("03", "deposit", 2000, note="Deposit EUR 2,000"),
            cost("04", "tuition", 32000, note="Tuition EUR 32,000"),
        ]
        expected = (25.0, 25.0, "约 ¥25.0 万", "Tuition EUR 32,000")
        for order in itertools.permutations(rows):
            self.assertEqual(build_tuition(list(order)), expected)

    def test_multiple_tuition_records_choose_same_amount_and_note_in_any_order(self):
        rows = [
            cost("01", "tuition", note="Tuition pending"),
            cost("02", "tuition", 25000, note="First numbered tuition", maximum=30000),
            cost("03", "tuition", 45000, note="Other tuition"),
        ]
        expected = (19.5, 23.4, "约 ¥19.5–23.4 万", "First numbered tuition")
        for order in itertools.permutations(rows):
            self.assertEqual(build_tuition(list(order)), expected)

    def test_lse_pounds_application_fee_does_not_replace_tuition(self):
        rows = [
            cost("01", "application_fee", 95, "GBP", "Application fee GBP 95"),
            cost("02", "tuition", 53600, "GBP", "Tuition GBP 53,600"),
        ]
        self.assertEqual(build_tuition(rows), (48.8, 48.8, "约 ¥48.8 万", "Tuition GBP 53,600"))

    def test_application_fee_only_or_unknown_tuition_stays_unknown(self):
        application = cost("01", "application_fee", 95, "GBP", "Application fee £95")
        self.assertEqual(build_tuition([]), (None, None, "待核", ""))
        self.assertEqual(build_tuition([application]), (None, None, "待核", ""))
        unknown = cost("02", "tuition", note="学费未公布")
        self.assertEqual(build_tuition([application, unknown]), (None, None, "待核", "学费未公布"))

    def test_zero_tuition_is_known_and_not_overwritten_by_application_fee(self):
        rows = [
            cost("01", "application_fee", 100, note="Application fee EUR 100"),
            cost("02", "tuition", 0, note="No tuition fee"),
        ]
        expected = (0.0, 0.0, "约 ¥0.0 万", "No tuition fee")
        self.assertEqual(build_tuition(rows), expected)
        self.assertEqual(build_tuition(rows[::-1]), expected)
        self.assertEqual(
            build_tuition([cost("01", "tuition", 0, "", "Tuition is free", 0)]),
            (0.0, 0.0, "约 ¥0.0 万", "Tuition is free"),
        )

    def test_zero_lower_bound_remains_a_valid_range(self):
        row = cost("01", "tuition", 0, "EUR", "Tuition EUR 0–10,000", 10000)
        self.assertEqual(build_tuition([row]), (0.0, 7.8, "约 ¥0.0–7.8 万", "Tuition EUR 0–10,000"))

    def test_cny_text_fallback_uses_its_own_note_not_application_fee_or_pending_row(self):
        rows = [
            cost("01", "application_fee", note="申请费约 3 万", currency="CNY"),
            cost("02", "tuition", note="待核"),
            cost("03", "tuition", note="学费约 25 万人民币", currency="CNY"),
        ]
        expected = (25.0, 25.0, "约 ¥25.0 万", "学费约 25 万人民币")
        for order in itertools.permutations(rows):
            self.assertEqual(build_tuition(list(order)), expected)

    def test_text_only_fallback_and_structured_amount_keep_their_own_notes(self):
        fallback = cost("01", "tuition", note="Tuition £30,000 subject to confirmation")
        app_fee = cost("02", "application_fee", 100, "GBP", "Application fee £100")
        actual = cost("03", "tuition", 35000, "GBP", "Published tuition £35,000")
        self.assertEqual(
            build_tuition([app_fee, fallback]),
            (None, None, "Tuition £30,000 subject to confirmat...", fallback["originalText"]),
        )
        expected = (31.9, 31.9, "约 ¥31.9 万", actual["originalText"])
        for order in itertools.permutations([app_fee, fallback, actual]):
            self.assertEqual(build_tuition(list(order)), expected)


if __name__ == "__main__":
    unittest.main()
