import unittest
from datetime import datetime, timezone

from automation.promotion_activation import parse_activation


class ActivationTest(unittest.TestCase):
    def test_switches(self):
        now = datetime(2026, 12, 1, tzinfo=timezone.utc)
        self.assertTrue(parse_activation(" On ", now).open_ended)
        self.assertEqual(parse_activation("Off", now).status, "inactive")
        self.assertEqual(parse_activation("Unknown", now).status, "review")

    def test_uk_dates_and_end_minute(self):
        raw = "Date start on 30/07/2026 00:00 and end on 31/07/2026 23:59"
        self.assertEqual(parse_activation(raw, datetime(2026, 7, 29, 22, tzinfo=timezone.utc)).status, "upcoming")
        self.assertEqual(parse_activation(raw, datetime(2026, 7, 31, 22, 59, 30, tzinfo=timezone.utc)).status, "active")
        self.assertEqual(parse_activation(raw, datetime(2026, 7, 31, 23, tzinfo=timezone.utc)).status, "expired")

    def test_ambiguous_and_nonexistent_times_require_review(self):
        now = datetime(2026, 12, 1, tzinfo=timezone.utc)
        for date in ("25/10/2026", "29/03/2026"):
            with self.subTest(date=date):
                raw = f"Date start on {date} 01:30 and end on 31/12/2026 23:59"
                self.assertEqual(parse_activation(raw, now).status, "review")
