import asyncio
from datetime import date, datetime
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, MagicMock

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import routes
from database.models import Base, Asset, User, MarketData, Ranking
from services.ranking import save_rankings
from services.returns import holding, parse_events, sync_events, SEED, VERIFIED

START = date(2026, 1, 5)


class HoldingTests(unittest.TestCase):
    def test_ex_date_and_price_reference(self):
        before = holding(SEED, "300857.SZ", START, date(2026, 4, 21), 100, 100)
        self.assertEqual(before["change_rate"], 0)
        after = holding(SEED, "SZ300857", START, date(2026, 4, 22), 140.34, 100)
        self.assertEqual(after["change_rate"], 0)
        self.assertLess(after["price_change_rate"], -28)
        self.assertIsNone(holding(SEED, "SZ300857", START, VERIFIED, None, 100)["change_rate"])

    def test_multiple_distributions(self):
        book = {"123456": [("2026-02-02", "2", "2", "3"), ("2026-02-03", "1", "0", "0")]}
        result = holding(book, "123456", START, VERIFIED, 10, 7)
        self.assertAlmostEqual(result["change_rate"], 8.5)
        self.assertEqual(result["cash_per_original"], 0.35)
        week = holding(book, "123456", date(2026, 2, 2), VERIFIED, 7, 7)
        self.assertEqual(week["cash_per_original"], 0.1)
        self.assertEqual(week["share_factor"], 1)

    def test_event_metadata_and_bad_data(self):
        row = ["2026-04-22", None, 1, None, None, None,
               {"FHcontent": "10派3.4元转4股", "fh_sh": "3.4", "cqr": "2026-04-22"}]
        self.assertEqual(parse_events([row], START, VERIFIED)[date(2026, 4, 22)][2], 4)
        with self.assertRaises(ValueError):
            parse_events([row, row], START, VERIFIED)
        row[-1]["FHcontent"] = "10配3"
        with self.assertRaises(ValueError):
            parse_events([row], START, VERIFIED)

    @patch("requests.get")
    def test_replay_distribution_ledger_stops_at_exact_session(self, get):
        db = MagicMock()
        db.get_bind.return_value.dialect.name = "postgresql"
        asset = Asset(code="SH601727")
        target = date(2026, 12, 21)
        bars = [["2026-12-21", None, 1, None, None, None],
                ["2026-12-22", None, 1, None, None, None,
                 {"FHcontent": "10派1元", "fh_sh": "1", "cqr": "2026-12-22"}]]
        get.return_value.json.return_value = {"data": {"sh601727": {"qfqday": bars}}}
        sync_events(db, asset, target)
        db.execute.assert_not_called()  # later dividend is not part of the replay
        get.return_value.json.return_value = {"data": {"sh601727": {"qfqday": bars[1:]}}}
        with self.assertRaises(ValueError):
            sync_events(db, asset, target)
        db.execute.assert_not_called()

    def test_snapshot_board_chart_and_history(self):
        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        with Session(engine) as db, patch.object(routes, "get_beijing_date", return_value=VERIFIED), patch("services.season.SEASON_RESULTS_DIGEST", ""), patch("services.ranking.beijing_now", return_value=datetime(2026, 12, 14, 16)):
            for code, base, price in [("SZ300857", 185.73, 130.92), ("SH601877", 28.59, 23.45)]:
                asset = Asset(code=code, user=User(name=code), asset_type="stock",
                              name=code, market="CN", is_core=True, baseline_date=START,
                              start_date=START, end_date=VERIFIED)
                db.add(asset)
                for day, close in [(START, base), (VERIFIED, price)]:
                    db.add(MarketData(asset=asset, date=day, close_price=close))
            db.commit()
            self.assertTrue(save_rankings(VERIFIED, db))
            db.query(Ranking).update({"change_rate": -99})
            board = asyncio.run(routes.get_rankings(db=db))["user_rankings"]
            self.assertEqual(board[0]["asset"]["code"], "SZ300857")
            expected = ((130.92 * 1.4 + .34) / 185.73 - 1) * 100
            self.assertAlmostEqual(board[0]["change_rate"], expected)
            self.assertAlmostEqual(board[1]["cash_per_original"], .65)
            history = asyncio.run(routes.get_ranking_history(db=db, asset_id=board[0]["asset_id"]))
            self.assertAlmostEqual(history[0]["change_rate"], expected)
            snapshots = asyncio.run(routes.get_snapshot_data(db=db))
            charts = asyncio.run(routes.get_all_assets_chart_data(end_date=VERIFIED.isoformat(), db=db))
            for items in [snapshots, charts]:
                entry = next(i for i in items if i["code"] == "SZ300857")
                point = entry["data"][-1] if "data" in entry else entry
                self.assertAlmostEqual(point["change_rate"], expected)
                self.assertAlmostEqual(point["price_change_rate"], (130.92 / 185.73 - 1) * 100)
