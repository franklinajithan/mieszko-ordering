"""Offline tests for the checked-in adapter, independent of the Ubuntu sync worker."""

import unittest
from unittest.mock import Mock, patch

from automation import Nebula_Promotion_Multiple_Deals as adapter


class PromotionAdapterTests(unittest.TestCase):
    def setUp(self):
        self.page = Mock()
        self.frame = Mock()
        self.search = Mock()
        self.search.is_visible.return_value = True
        self.frame.get_by_text.return_value.all.return_value = [self.search]
        self.wait = patch.object(adapter, "wait_frame", return_value=self.frame)
        self.wait.start()
        self.addCleanup(self.wait.stop)

    def test_reads_two_deals_and_preserves_raw_activation(self):
        first, second = Mock(), Mock()
        first.inner_text.return_value = "12\nSummer price"
        second.inner_text.return_value = "15\nMultibuy"
        offer = Mock()
        offer.first.inner_text.side_effect = ["Buy 1 @ 89 p", "Buy 2 @ £1.00"]
        activation = Mock()
        activation.first.inner_text.side_effect = [
            "On",
            "Date start on 30/11/2026 00:00 and end on 31/12/2026 23:59",
        ]
        selectors = {
            "#selectBarcode": Mock(),
            "#lblPoName": offer,
            "#lblPromStatusText": activation,
        }
        self.frame.locator.side_effect = selectors.__getitem__
        with patch.object(adapter, "visible_rows", side_effect=[[], [first, second], [first, second], [first, second]]):
            self.assertEqual(adapter.extract_deals(self.page, "0000123", 5, 0), [
                ("Summer price", "Buy 1 @ 89 p", "On"),
                ("Multibuy", "Buy 2 @ £1.00", "Date start on 30/11/2026 00:00 and end on 31/12/2026 23:59"),
            ])
        selectors["#selectBarcode"].first.fill.assert_called_once_with("0000123")
        first.click.assert_called_once()
        second.click.assert_called_once()

    def test_empty_message_alone_cannot_verify_a_zero_result(self):
        panel = Mock()
        panel.inner_text.return_value = "No record(s) found"
        self.frame.locator.return_value.all.return_value = [panel]
        with patch.object(adapter, "visible_rows", return_value=[]):
            with patch.object(adapter.time, "monotonic", side_effect=[0, 1, 2, 3]):
                with self.assertRaisesRegex(RuntimeError, "Zero deals could not be verified"):
                    adapter.extract_deals(self.page, "0000123", 2, 0)

    def test_unchanged_rows_are_unverified(self):
        row = Mock()
        row.inner_text.return_value = "12\nPrior product"
        with patch.object(adapter, "visible_rows", return_value=[row]):
            with patch.object(adapter.time, "monotonic", side_effect=[0, 1, 2, 3]):
                with self.assertRaisesRegex(RuntimeError, "Search result not verified"):
                    adapter.extract_deals(self.page, "0000123", 2, 0)

    def test_blank_search_is_unverified(self):
        self.frame.locator.return_value.all.return_value = []
        with patch.object(adapter, "visible_rows", return_value=[]):
            with patch.object(adapter.time, "monotonic", side_effect=[0, 1, 2, 3]):
                with self.assertRaisesRegex(RuntimeError, "Search result not verified"):
                    adapter.extract_deals(self.page, "0000123", 2, 0)


if __name__ == "__main__":
    unittest.main()
