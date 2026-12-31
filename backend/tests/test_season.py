"""Offline integration coverage for exact season settlement and pause."""
import asyncio
from datetime import date, datetime
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from services import season
from services import market_data, ranking
from api import routes
from database.models import Base, User, Asset, MarketData, Ranking

START, END = season.ORIGIN, season.CUTOFF
AFTER = date(2027, 1, 4)


class SeasonTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        # Two synthetic competitors, no external quotes or real participant records.
        for index, close in [(1, 120), (2, 90)]:
            asset = Asset(code=f"TEST{index}", user=User(name=f"测试选手{index}"), asset_type="stock",
                          market="CN", name=f"模拟标的{index}", is_core=True,
                          baseline_date=START, start_date=START, end_date=END)
            self.db.add(asset)
            for day, price in [(START, 100), (date(2026,12,25), 110),
                               (date(2026,12,30), 100), (END, close), (AFTER, 300)]:
                self.db.add(MarketData(asset=asset, date=day, close_price=price))
        self.db.commit()
        with patch.object(season, "SEASON_RESULTS_DIGEST", ""), patch.object(ranking, "beijing_now", return_value=datetime(2026,12,31,16)):
            self.assertTrue(ranking.save_rankings(END, self.db))
        # Even bad, future data must not leak into archive.
        for a in self.db.query(Asset):
            self.db.add(Ranking(date=AFTER, asset_id=a.id, user_id=a.user_id, rank_type="user_rank", change_rate=200))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def payload(self):
        with patch.object(routes, "get_beijing_date", return_value=AFTER):
            snap = asyncio.run(routes.get_snapshot_data(self.db))
            chart = asyncio.run(routes.get_all_assets_chart_data(db=self.db))
            rank = asyncio.run(routes.get_rankings(db=self.db))
        return snap, chart, rank

    def test_future_data_is_excluded_and_week_remains_last_week(self):
        snap, chart, rank = self.payload()
        self.assertEqual(rank["date"], END.isoformat())
        self.assertEqual([r["change_rate"] for r in rank["user_rankings"]], [20, -10])
        self.assertTrue(all(s["latest_date"] == END.isoformat() for s in snap))
        self.assertTrue(all(c["data"][-1]["date"] == END.isoformat() for c in chart))
        with patch.object(ranking, "get_beijing_date", return_value=AFTER):
            self.assertEqual(ranking.get_weekly_baseline_date(), date(2026,12,25))
        with patch.object(ranking,"get_beijing_date",return_value=AFTER), patch.object(routes,"get_beijing_date",return_value=AFTER), patch.object(market_data,"get_beijing_time",return_value=datetime(2027,1,4,16)):
            weekly = asyncio.run(routes.get_weekly_chart_data(self.db))
            self.assertEqual(weekly[0]["data"][-2]["date"], END.isoformat())
            self.assertIsNotNone(weekly[0]["data"][-2]["change_rate"])
            self.assertIsNone(weekly[0]["data"][-1]["change_rate"])
            ranked = ranking.calculate_weekly_rankings(self.db)
            self.assertAlmostEqual(ranked[0]["change_rate"], (120/110-1)*100)

    def test_complete_but_unreviewed_is_pending(self):
        candidate = season.build_candidate(*self.payload(), expected=2)
        self.assertEqual(candidate["coverage"], 2)
        self.assertTrue(candidate["digest"])
        with patch.object(season, "SEASON_RESULTS_DIGEST", ""):
            self.assertEqual(season.settlement_status(candidate, datetime(2026,12,31,16)), "pending")
        with patch.object(season, "SEASON_RESULTS_DIGEST", candidate["digest"]):
            self.assertEqual(season.settlement_status(candidate, datetime(2026,12,31,14)), "live")
            self.assertEqual(season.settlement_status(candidate, datetime(2026,12,31,16)), "finalized")
            self.assertTrue(season.market_write_pause(datetime(2027,1,1,16), END))

    def test_historical_metric_change_does_not_change_annual_digest(self):
        snap, chart, rank = self.payload()
        candidate = season.build_candidate(snap,chart,rank,expected=2)
        chart[0]["data"][1]["pe_ratio"] = 99
        edited = season.build_candidate(snap,chart,rank,expected=2)
        self.assertEqual(edited["digest"], candidate["digest"])
        self.assertNotEqual(edited["chart_digest"], candidate["chart_digest"])

    def test_no_final_digest_for_stale_or_incomplete_coverage(self):
        snap, chart, rank = self.payload()
        snap[0]["latest_date"] = "2026-12-30"
        candidate = season.build_candidate(snap,chart,rank,expected=2)
        self.assertEqual(candidate["coverage"], 1)
        self.assertIsNone(candidate["digest"])

    def test_full_signed_digest_rejects_changed_distribution(self):
        snap,chart,rank = self.payload()
        original = season.build_candidate(snap, chart, rank, expected=2)
        snap[0]["distributions"] = [{"date": "2026-12-30","cash": 1,"bonus": 0,"transfer": 0}]
        changed = season.build_candidate(snap, chart, rank, expected=2)
        with patch.object(season, "SEASON_RESULTS_DIGEST", original["digest"]):
            self.assertEqual(season.settlement_status(changed, datetime(2027,1,4,16)), "verification_required")

    def test_update_api_postseason_does_not_create_task_or_open_provider(self):
        with patch.object(routes,"get_beijing_time",return_value=datetime(2027,1,4,16)), patch.object(season,"SEASON_RESULTS_DIGEST",""), patch.object(routes,"create_task") as task:
            result = asyncio.run(routes.trigger_update(routes.DataUpdateRequest(asset_ids=None,force=True),MagicMock(),self.db))
            self.assertEqual(result["status"],"skipped")
            task.assert_not_called()

    def test_settlement_endpoint_exposes_no_winner_until_signed(self):
        snap,chart,rank = self.payload()
        fingerprint = season.build_candidate(snap,chart,rank,expected=2)
        build = season.build_candidate
        with patch.object(routes,"get_beijing_date",return_value=AFTER), patch.object(routes,"get_beijing_time",return_value=datetime(2027,1,4,16)), patch.object(routes,"SEASON_EXPECTED_CORE_COUNT",2), patch.object(routes,"build_candidate",side_effect=lambda *args: build(*args,expected=2)):
            with patch.object(season,"SEASON_RESULTS_DIGEST",""):
                pending = asyncio.run(routes.get_season_settlement(self.db))
                self.assertEqual(pending["state"], "pending")
                self.assertEqual(pending["rankings"], [])
            with patch.object(season,"SEASON_RESULTS_DIGEST",fingerprint["digest"]), patch.object(season,"SEASON_CHART_DIGEST",fingerprint["chart_digest"]):
                final = asyncio.run(routes.get_season_settlement(self.db))
                self.assertEqual(final["state"], "finalized")
                self.assertEqual(len(final["rankings"]), 2)
                self.assertTrue(final["history_verified"])
                self.assertTrue(final["market_updates_paused"])

    def test_signed_season_blocks_admin_asset_changes(self):
        from fastapi.testclient import TestClient
        import main
        with patch.object(main,"ADMIN_API_KEY","synthetic-key"), patch.object(main,"beijing_now",return_value=datetime(2027,1,4,16)):
            with TestClient(main.app) as client:
                response = client.post("/api/users",headers={"X-Admin-Key":"synthetic-key"},json={"name":"synthetic"})
                self.assertEqual(response.status_code,409)
                response = client.delete("/api/assets/123",headers={"X-Admin-Key":"synthetic-key"})
                self.assertEqual(response.status_code,409)

    def test_low_level_market_service_skips_database_and_network(self):
        dummy = MagicMock()
        with patch.object(market_data,"get_beijing_time",return_value=datetime(2027,1,4,16)), patch.object(season,"SEASON_RESULTS_DIGEST",""), patch.object(market_data,"fetch_asset_data") as fetch, patch.object(market_data,"live_quote") as live:
            self.assertFalse(market_data.update_asset_data(1,dummy,force=True)["success"])
            self.assertIn("error",market_data.update_all_assets_data(dummy,force=True))
            fetch.assert_not_called()
            live.assert_not_called()
            dummy.query.assert_not_called()
