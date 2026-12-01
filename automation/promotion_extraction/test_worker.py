import unittest
from datetime import timedelta

from .worker import activation


class ActivationTests(unittest.TestCase):
    def test_explicit_activation(self):
        self.assertEqual(activation(" On "), ("on", None, None))
        self.assertEqual(activation("OFF"), ("off", None, None))
        self.assertEqual(activation("Unavailable"), ("unknown", None, None))

    def test_london_periods(self):
        kind, start, end = activation("Date start on 01/06/2026 00:00 and end on 31/12/2026 23:59")
        self.assertEqual(kind, "dated")
        self.assertEqual(start.hour, 23)
        self.assertEqual(start.day, 31)
        self.assertEqual(end.utcoffset(), timedelta(0))
        for value in (
            "Date start on 25/10/2026 01:30 and end on 31/12/2026 23:59",
            "Date start on 29/03/2026 01:30 and end on 31/12/2026 23:59",
            "Date start on 31/02/2026 01:00 and end on 31/12/2026 23:59",
            "Date start on 25/11/2026 01:30 and end on 21/11/2026 23:59",
        ):
            self.assertEqual(activation(value), ("unknown", None, None))


class CheckpointTests(unittest.TestCase):
    def test_completed_checkpoint_is_not_written_twice(self):
        from unittest.mock import MagicMock
        from .worker import save_check

        db = MagicMock()
        db.execute.return_value.rowcount = 0
        save_check(db, 15, 10, "Hayes", "observed", [("1", "Deal", "Buy 1 @ £1.00", "On")], None)
        db.execute.assert_called_once()
        self.assertIn("state='pending'", db.execute.call_args.args[0])
