import runpy
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch, Mock
import requests

quotes = runpy.run_path(str(Path(__file__).resolve().parents[1] / "services/live_quotes.py"))
now = datetime(2026, 12, 14, 9, 42)


class QuoteTests(unittest.TestCase):
    def test_calendar(self):
        pause = quotes["pause_reason"]
        for day in (datetime(2026, 12, 12, 16), datetime(2026, 10, 1, 10),
                    datetime(2026, 12, 14, 9, 29)):
            self.assertTrue(pause(day))
        self.assertIsNone(pause(now))

    def test_symbols(self):
        for code, symbol in [("IF=F", "nf_IF0"), ("518880", "sh518880"),
                             ("SZ001280", "sz001280"), ("SH513010", "sh513010")]:
            self.assertEqual(quotes["symbol_for"](code), symbol)

    def test_dated_futures(self):
        fields = ["0"] * 38
        fields[3], fields[36], fields[37] = "4005.8", "2026-12-14", "09:41:00"
        raw = 'var hq_str_nf_IF0="' + ",".join(fields) + '";'
        parse = quotes["parse_quote"]
        self.assertEqual(parse(raw, "nf_IF0", now, "sina")["close_price"], 4005.8)
        self.assertIsNone(parse(raw.replace("12-14", "12-11"), "nf_IF0", now, "sina"))
        self.assertIsNone(parse(raw, "nf_IF0", now.replace(hour=16), "sina"))

    @patch("requests.get")
    def test_fallback_and_errors(self, get):
        fields = ["0"] * 31
        fields[3], fields[30] = "51", "20261214094100"
        raw = 'v_sz001280="' + "~".join(fields) + '";'
        get.side_effect = [requests.Timeout(), Mock(content=raw.encode())]
        quote, status = quotes["live_quote"]("SZ001280", now)
        self.assertEqual((quote["close_price"], status), (51, "updated"))
        get.side_effect = requests.Timeout()
        self.assertEqual(quotes["live_quote"]("SZ001280", now), (None, "provider_error"))
