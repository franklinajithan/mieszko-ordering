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

    def test_four_workers_process_all_seven_stores(self):
        from threading import Barrier, Lock
        from unittest.mock import patch
        from . import worker

        lock = Lock()
        first_four = Barrier(4, timeout=5)
        seen = []
        running = 0
        peak = 0

        def fake_scan(run, shop, settings, *, stop, timeout):
            nonlocal running, peak
            with lock:
                seen.append(shop)
                wait = len(seen) <= 4
                running += 1
                peak = max(peak, running)
            if wait:
                first_four.wait()
            with lock:
                running -= 1

        with patch.object(worker, "scan_store", side_effect=fake_scan):
            worker.scan_all(1, {shop: {} for shop in worker.SHOPS})
        self.assertEqual(peak, 4)
        self.assertCountEqual(seen, worker.SHOPS)

    def test_selected_shops_receive_stop_and_timeout(self):
        from threading import Event
        from unittest.mock import patch
        from . import worker

        stop = Event()
        shops = ("Hayes", "Perivale")
        with patch.object(worker, "scan_store") as scan:
            worker.scan_all(2, {shop: {} for shop in shops}, shops=shops, worker_limit=1, stop=stop, timeout=35)
            self.assertEqual([call.args[1] for call in scan.call_args_list], list(shops))
            self.assertTrue(all(call.kwargs == {"stop": stop, "timeout": 35} for call in scan.call_args_list))

        stop.set()
        with patch.object(worker, "connect") as connect:
            worker.scan_store(2, "Hayes", {}, stop=stop)
            connect.assert_not_called()

    def test_stale_empty_banner_can_be_followed_by_fresh_results(self):
        from unittest.mock import Mock, patch
        from . import adapter

        page, frame, row, panel = Mock(), Mock(), Mock(), Mock()
        row.inner_text.return_value = "12\nTest deal"
        panel.inner_text.return_value = "No record(s) found"
        frame.get_by_text.return_value.all.return_value = [Mock()]
        frame.locator.return_value.all.return_value = [panel]
        frame.locator.return_value.first.input_value.return_value = "000123"
        frame.locator.return_value.first.inner_text.side_effect = ["Buy 1 @ 89 p", "On"]
        with patch.object(adapter, "wait_frame", return_value=frame):
            with patch.object(adapter, "visible_rows", side_effect=[[], [], [row], [row]]):
                self.assertEqual(adapter.extract_deals(page, "000123", 10, 0, include_id=True),
                                 [("12", "Test deal", "Buy 1 @ 89 p", "On")])
