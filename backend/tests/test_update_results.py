"""Offline regression tests: execute production functions with mocked I/O.

Load only the function AST to avoid application startup, credentials, and live
database/market-provider imports. The function bodies are not copied into tests.
"""
import ast
import importlib.util
import sys
import json
import logging
import math
import re
import numpy as np
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]

sys.path.insert(0, str(ROOT))
season_spec = importlib.util.spec_from_file_location("season_policy_for_tests", ROOT / "services" / "season.py")
season_policy = importlib.util.module_from_spec(season_spec)
season_spec.loader.exec_module(season_policy)
season_policy.SEASON_RESULTS_DIGEST = ""


def load_function(path, name, namespace):
    tree = ast.parse((ROOT / path).read_text())
    node = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == name)
    node.decorator_list = []  # external retry wrappers are irrelevant for offline unit tests
    exec(compile(ast.Module(body=[node], type_ignores=[]), str(ROOT / path), "exec"), namespace)
    return namespace[name]


class TaskOutcomeTests(unittest.TestCase):
    def setUp(self):
        self.tasks = {"test": {}}
        self.complete = load_function("api/routes.py", "complete_task", {"tasks": self.tasks})

    def outcome(self, flags, **extra):
        result = {"details": [{"result": {"success": flag}} for flag in flags], **extra}
        self.complete("test", result)
        return self.tasks["test"]["status"], result

    def test_all_success(self):
        status, result = self.outcome([True, True])
        self.assertEqual((status, result["success"], result["failed"]), ("success", 2, 0))

    def test_partial_failure(self):
        status, result = self.outcome([True, False])
        self.assertEqual((status, result["success"], result["failed"]), ("partial", 1, 1))

    def test_all_failed_and_empty_are_not_success(self):
        for flags in ([False, False], []):
            with self.subTest(flags=flags):
                self.assertEqual(self.outcome(flags)[0], "failed")

    def test_ranking_error_not_hidden(self):
        self.assertEqual(self.outcome([True], error="rankings failed")[0], "partial")

    def test_selected_assets_normalized(self):
        result = {"results": [{"asset_id": 1, "success": True}, {"asset_id": 2, "success": False}]}
        self.complete("test", result)
        self.assertEqual(self.tasks["test"]["status"], "partial")
        self.assertEqual((result["total"], result["success"], result["failed"]), (2, 1, 1))


class AssetFreshnessTests(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 11, 10)
        self.db = MagicMock()
        asset = SimpleNamespace(id=1, name="Test", code="SZ001280", asset_type="stock")
        history = SimpleNamespace(date=date(2026, 10, 30), close_price=100,
                                  pe_ratio=10, pb_ratio=1, market_cap=1000, eps_forecast=2)
        asset_query = MagicMock()
        asset_query.filter.return_value.first.return_value = asset
        market_query = MagicMock()
        market_query.filter.return_value.order_by.return_value.first.return_value = history
        market_query.filter.return_value.first.return_value = None
        self.db.query.side_effect = lambda model: asset_query if model is self.asset_model else market_query
        self.asset_model = MagicMock()
        self.provider = MagicMock()
        self.update = load_function("services/market_data.py", "update_asset_data", {
            "Session": object, "Dict": dict, "date": date, "timedelta": timedelta,
            "get_beijing_time": lambda: datetime(2026, 11, 10, 16),
            "BASELINE_DATE": self.today, "Asset": self.asset_model, "MarketData": MagicMock(),
            "market_write_pause": season_policy.market_write_pause, "CUTOFF": season_policy.CUTOFF,
            "sync_events": MagicMock(), "is_trading_hours": lambda: False, "fetch_asset_data": self.provider,
            "live_quote": lambda *args: (None, "pending"),
            "json": json, "math": math, "traceback": MagicMock(), "print": MagicMock(),
        })

    def test_real_today_data_succeeds_after_commit(self):
        self.provider.return_value = [{"date": self.today.isoformat(), "close_price": 110}]
        result = self.update(1, self.db)
        self.assertTrue(result["success"])
        self.assertTrue(result["today_updated"])
        self.db.add.assert_called_once()
        self.db.commit.assert_called_once()
        self.assertIsNone(self.provider.call_args.kwargs["db"])

    def test_intraday_uses_dated_quote_first(self):
        self.update.__globals__.update(is_trading_hours=lambda: True,
            live_quote=lambda *args: ({"date": self.today, "close_price": 103}, "updated"))
        self.assertTrue(self.update(1, self.db)["success"])
        self.provider.assert_not_called()

    def test_historical_target_never_uses_live_or_wrong_day(self):
        self.update.__globals__.update(get_beijing_time=lambda: datetime(2026, 11, 11, 6),
            is_trading_hours=lambda: True, live_quote=MagicMock())
        self.provider.return_value = [{"date": "2026-11-11", "close_price": 130}]
        self.assertFalse(self.update(1, self.db, target_date=self.today)["success"])
        self.update.__globals__["live_quote"].assert_not_called()
        self.db.add.assert_not_called()
        self.provider.assert_called_once_with(code="SZ001280", asset_type="stock",
            start_date=self.today.isoformat(), end_date=self.today.isoformat(), db=None)
        self.provider.return_value = [{"date": self.today.isoformat(), "close_price": 110}]
        self.assertTrue(self.update(1, self.db, target_date=self.today)["success"])
        self.update.__globals__["MarketData"].assert_called_with(asset_id=1, date=self.today,
            close_price=110, volume=None, turnover_rate=None, pe_ratio=None, pb_ratio=None,
            market_cap=None, eps_forecast=None, additional_data=None)
        self.update.__globals__["sync_events"].assert_called_once()
        self.assertEqual(self.update.__globals__["sync_events"].call_args.args[-1], self.today)

    def test_postseason_unrequested_fetch_never_calls_provider(self):
        self.update.__globals__.update(get_beijing_time=lambda: datetime(2027, 1, 4, 16))
        self.assertFalse(self.update(1, self.db)["success"])
        self.provider.assert_not_called()
        self.db.query.assert_not_called()
        self.db.commit.assert_not_called()

    def test_empty_response_does_not_copy_old_price_to_today(self):
        self.provider.return_value = []
        result = self.update(1, self.db)
        self.assertFalse(result["success"])
        self.assertFalse(result["today_updated"])
        self.db.add.assert_not_called()

    def test_old_external_record_is_not_today(self):
        self.provider.return_value = [{"date": "2026-10-30", "close_price": 100}]
        self.assertFalse(self.update(1, self.db)["success"])
        self.db.add.assert_not_called()

    def test_provider_exception_is_failure(self):
        self.provider.side_effect = RuntimeError("offline")
        self.assertFalse(self.update(1, self.db)["success"])
        self.db.add.assert_not_called()

    def test_commit_failure_is_failure(self):
        self.provider.return_value = [{"date": self.today, "close_price": 110}]
        self.db.commit.side_effect = RuntimeError("database unavailable")
        self.assertFalse(self.update(1, self.db)["success"])
        self.db.rollback.assert_called_once()

    def test_invalid_prices_are_not_success(self):
        for price in (None, 0, -1, float("nan"), float("inf")):
            with self.subTest(price=price):
                self.provider.return_value = [{"date": self.today, "close_price": price}]
                self.assertFalse(self.update(1, self.db)["success"])
        self.db.add.assert_not_called()


class ScheduledExitTests(unittest.TestCase):
    def make_main(self, now, result=None, event="", requested="", rank_ok=True, pause=None):
        session = MagicMock()
        update = MagicMock(return_value=result if result is not None else {
            "total": 2, "success": 2, "failed": 0, "details": []})
        ranks = MagicMock(return_value=rank_ok)
        quotes = {"timedelta": timedelta}
        load_function("services/live_quotes.py", "pause_reason", quotes)
        load_function("services/live_quotes.py", "latest_closed_session", quotes)
        env = {"GITHUB_EVENT_NAME": event, "MARKET_TARGET_DATE": requested}
        main = load_function("scripts/update_scheduled.py", "main", {
            "get_beijing_time": lambda: now, "pause_reason": pause or quotes["pause_reason"],
            "latest_closed_session": quotes["latest_closed_session"],
            "BASELINE_DATE": "2026-01-05", "market_write_pause": season_policy.market_write_pause, "os": SimpleNamespace(getenv=lambda key, default=None: env.get(key, default)),
            "SessionLocal": session, "update_all_assets_data": update, "save_rankings": ranks,
            "date": date, "datetime": datetime, "json": json, "logger": MagicMock(spec=logging.Logger),
        })
        return main, session, update, ranks

    def test_exit_status_reflects_partial_and_total_failures(self):
        for total, success, failed, expected in [(2, 2, 0, 0), (2, 1, 1, 1), (2, 0, 2, 1), (0, 0, 0, 1)]:
            with self.subTest(total=total, success=success):
                main, session, update, ranks = self.make_main(datetime(2026, 11, 10, 16), {
                    "total": total, "success": success, "failed": failed})
                self.assertEqual(main(), expected)
                session.return_value.close.assert_called_once()
                if expected:
                    ranks.assert_not_called()
                else:
                    ranks.assert_called_once_with(date(2026, 11, 10), session.return_value)

    def test_skip_before_db_and_fail_on_ranking_error(self):
        main, session, _, ranks = self.make_main(datetime(2026, 12, 12, 16))
        self.assertEqual(main(), 0)
        session.assert_not_called()
        ranks.assert_not_called()
        main, _, _, ranks = self.make_main(datetime(2026, 12, 14, 16), rank_ok=False)
        self.assertEqual(main(), 1)
        ranks.assert_called_once()

    def test_delayed_scheduled_job_targets_prior_close(self):
        for now, target in [(datetime(2026, 12, 22, 1, 40), date(2026, 12, 21)),
                            (datetime(2026, 12, 22, 6, 9), date(2026, 12, 21)),
                            (datetime(2026, 12, 19, 6), date(2026, 12, 18)),
                            (datetime(2026, 10, 8, 6), date(2026, 9, 30)),
                            (datetime(2026, 12, 22, 16), date(2026, 12, 22))]:
            with self.subTest(now=now):
                main, session, update, ranks = self.make_main(now, event="schedule")
                self.assertEqual(main(), 0)
                update.assert_called_once_with(session.return_value, force=False, target_date=target)
                ranks.assert_called_once_with(target, session.return_value)

    def test_season_pause_does_not_even_open_db_or_fetch_quotes(self):
        now = datetime(2027, 1, 4, 16)
        for event in ("schedule", "workflow_dispatch"):
            main, session, update, ranks = self.make_main(now, event=event)
            self.assertEqual(main(), 0)
            session.assert_not_called()
            update.assert_not_called()
            ranks.assert_not_called()
        for invalid in ("2027-01-04", "2026-12-30"):
            main, session, update, ranks = self.make_main(now, requested=invalid)
            self.assertEqual(main(), 1)
            session.assert_not_called()
            update.assert_not_called()
        main, _, update, ranks = self.make_main(now, requested="2026-12-31")
        self.assertEqual(main(), 0)
        self.assertEqual(update.call_args.kwargs["target_date"], date(2026, 12, 31))
        self.assertEqual(ranks.call_args.args[0], date(2026, 12, 31))

    def test_manual_historical_replay_and_reject_invalid_date(self):
        now = datetime(2026, 12, 22, 16)
        main, session, update, ranks = self.make_main(now, requested="2026-12-21")
        self.assertEqual(main(), 0)
        update.assert_called_once_with(session.return_value, force=False, target_date=date(2026, 12, 21))
        ranks.assert_called_once_with(date(2026, 12, 21), session.return_value)
        for requested in ["bad", "2026-12-23", "2026-12-19", "2026-01-02"]:
            main, session, _, ranks = self.make_main(now, requested=requested)
            self.assertEqual(main(), 1)
            session.assert_not_called()
            ranks.assert_not_called()


class ProviderDateTests(unittest.TestCase):
    def test_historical_day_before_today_does_not_use_today_fallback(self):
        from typing import Optional, Dict, List
        yesterday, today = "2026-12-21", "2026-12-22"
        historical = MagicMock(return_value=pd.DataFrame({"date": [yesterday], "close": [101]}))
        live_fallback = MagicMock(return_value=pd.DataFrame({"date": [today], "close": [112]}))
        fetch = load_function("services/market_data.py", "fetch_asset_data", {
            "Optional": Optional, "Session": object, "List": List, "Dict": Dict, "date": date,
            "normalize_date_str": lambda value: value,
            "normalize_stock_code": lambda value: value.removeprefix("SH").removeprefix("SZ"),
            "re": re, "np": np, "pd": pd,
            "apply_date_span_patch": lambda start, end: (start, (date.fromisoformat(end) + timedelta(days=1)).isoformat()),
            "get_beijing_time": lambda: datetime(2026, 12, 22, 22),
            "is_futures_main_code": lambda code: False, "is_domestic_code": lambda code: True,
            "convert_to_yfinance_symbol": lambda code: code, "fetch_stock_data_yfinance": historical,
            "fetch_stock_data_with_fallback": live_fallback,
            "parse_market_data": lambda df, *_: df.to_dict("records"),
            "print": MagicMock(), "traceback": MagicMock(),
        })
        result = fetch("SZ001280", "stock", yesterday, yesterday, db=MagicMock())
        self.assertEqual(result, [{"date": yesterday, "close": 101}])
        historical.assert_called_once_with("SZ001280", yesterday, today, use_realtime=False)
        live_fallback.assert_not_called()

    def test_stock_coded_etf_uses_exchange_price_for_missing_exact_bar(self):
        from typing import Optional, Dict, List
        target, next_day = "2026-12-21", "2026-12-22"
        primary = MagicMock()
        fund = MagicMock(return_value=pd.DataFrame({"date": [target, next_day], "close": [0.65, 0.66]}))
        fetch = load_function("services/market_data.py", "fetch_asset_data", {
            "Optional": Optional, "Session": object, "List": List, "Dict": Dict, "date": date,
            "normalize_date_str": lambda value: value, "normalize_stock_code": lambda value: value.removeprefix("SH"),
            "re": re, "np": np, "pd": pd,
            "apply_date_span_patch": lambda start, end: (start, next_day),
            "get_beijing_time": lambda: datetime(2026, 12, 22, 22),
            "is_futures_main_code": lambda code: False, "is_domestic_code": lambda code: False,
            "fetch_stock_data_yfinance": primary, "fetch_fund_data": fund,
            "parse_market_data": lambda df, *_: df.to_dict("records"),
            "print": MagicMock(), "traceback": MagicMock(),
        })
        for frame in [None, pd.DataFrame({"date": [next_day], "close": [0.66]}),
                      pd.DataFrame({"date": [target], "close": [float("nan")]})]:
            primary.return_value = frame
            self.assertEqual(fetch("SH513010", "stock", target, target), [{"date": target, "close": 0.65}])
        self.assertEqual(fund.call_count, 3)
        primary.return_value = pd.DataFrame({"date": [target], "close": [0.67]})
        self.assertEqual(fetch("SH513010", "stock", target, target), [{"date": target, "close": 0.67}])
        self.assertEqual(fund.call_count, 3)

    def test_baseline_never_uses_later_close(self):
        from typing import Optional
        model = MagicMock()
        get_base = load_function("services/ranking.py", "get_or_set_baseline_price", {
            "Asset": object, "Session": object, "Optional": Optional, "date": date,
            "MarketData": model, "BASELINE_DATE": "2026-01-05"})
        db = MagicMock()
        asset = SimpleNamespace(id=10, baseline_date=date(2026, 1, 22), baseline_price=6.81)
        query = db.query.return_value.filter.return_value
        query.first.return_value = None
        self.assertIsNone(get_base(asset, db))
        query.first.return_value = SimpleNamespace(close_price=7.57)
        self.assertEqual(get_base(asset, db), 7.57)
        self.assertEqual(asset.baseline_date, date(2026, 1, 5))
        db.commit.assert_not_called()
    def test_etf_missing_sina_quote_uses_dated_fallback_not_nav(self):
        from typing import Optional
        for available in (True, False):
            fallback = pd.DataFrame({"date": ["2026-11-10"], "close": [8.5]}) if available else None
            provider = MagicMock(return_value=fallback)
            nav = MagicMock()
            fetch = load_function("services/market_data.py", "fetch_fund_data", {
                "Optional": Optional, "pd": pd, "AKSHARE_AVAILABLE": True,
                "normalize_date_str": lambda value: value,
                "apply_date_span_patch": lambda start, end: (start, end),
                "normalize_stock_code": lambda code: code,
                "_ak_fund_etf_hist_sina": lambda code: pd.DataFrame(),
                "fetch_stock_data_yfinance": provider,
                "_ak_fund_open_fund_info_em": nav, "print": MagicMock(),
            })
            result = fetch("518880", "2026-11-10", "2026-11-11")
            self.assertIs(result, fallback)
            provider.assert_called_once_with("518880", "2026-11-10", "2026-11-11")
            nav.assert_not_called()

    def test_etf_symbol_includes_exchange(self):
        ak = MagicMock()
        fetch = load_function("services/market_data.py", "_ak_fund_etf_hist_sina", {"ak": ak})
        for code, expected in [("518880", "sh518880"), ("159919", "sz159919"), ("SH518880", "sh518880")]:
            fetch(code)
            ak.fund_etf_hist_sina.assert_called_with(symbol=expected)

    def test_futures_uses_supported_signature_and_filters_dates(self):
        ak = MagicMock()
        ak.futures_zh_daily_sina.return_value = pd.DataFrame({
            "date": ["2026-10-30", "2026-11-10"], "close": [100, 110]})
        fetch = load_function("services/market_data.py", "_ak_futures_zh_daily_sina", {"ak": ak, "pd": pd})
        result = fetch("IF0", "20261110", "20261110")
        ak.futures_zh_daily_sina.assert_called_once_with(symbol="IF0")
        self.assertEqual(result["date"].tolist(), ["2026-11-10"])

    def test_futures_continuous_symbol(self):
        from typing import Optional
        resolve = load_function("services/market_data.py", "resolve_futures_main_contract", {
            "Optional": Optional, "AKSHARE_AVAILABLE": True, "print": MagicMock()})
        for code in ("IF", "IF0", "CF.IF0", "IF=F"):
            self.assertEqual(resolve(code), "IF0")

    def test_realtime_preserves_provider_date(self):
        from typing import Optional
        ticker = MagicMock()
        fetch = load_function("services/market_data.py", "fetch_realtime_price_yfinance", {
            "Optional": Optional, "pd": pd, "YFINANCE_AVAILABLE": True,
            "yf": SimpleNamespace(Ticker=lambda code: ticker),
            "convert_to_yfinance_symbol": lambda code: code,
            "_yf_ticker_history": lambda *a, **kw: pd.DataFrame({"Close": [100]},
                index=pd.DatetimeIndex(["2026-10-30"], name="Date")),
            "print": MagicMock(),
        })
        self.assertEqual(fetch("TEST")["date"].tolist(), ["2026-10-30"])


if __name__ == "__main__":
    unittest.main()
