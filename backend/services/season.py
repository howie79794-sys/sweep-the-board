"""2026 season boundary and content-bound settlement.

This module deliberately has no network or database dependencies. The digest is
not a substitute for external close/distribution validation.
"""
from datetime import date, datetime, time, timedelta, timezone
from hashlib import sha256
import json
import math

from config import BASELINE_DATE, END_DATE, SEASON_EXPECTED_CORE_COUNT, SEASON_RESULTS_DIGEST, SEASON_CHART_DIGEST

ORIGIN = date.fromisoformat(BASELINE_DATE)
CUTOFF = date.fromisoformat(END_DATE)
BEIJING = timezone(timedelta(hours=8))
PAUSED = "2026 赛季已收官，行情更新暂停，等待新赛季规则"
LOCKED = "2026 年度结算已封存；修改历史成绩须先进行独立复核并重新发布"


def beijing_now():
    return datetime.now(BEIJING)


def season_as_of(day):
    return min(day, CUTOFF)


def season_closed(now):
    return now.date() > CUTOFF or (now.date() == CUTOFF and now.time() >= time(15, 30))


def market_write_pause(now, target=None):
    """After season end, only an explicit final-session repair may run.
    Once the digest is signed off, even that path is locked.
    """
    if SEASON_RESULTS_DIGEST:
        return LOCKED
    if target is not None and not ORIGIN <= target <= CUTOFF:
        return "目标日期不在 2026 赛季内"
    if now.date() > CUTOFF and target != CUTOFF:
        return PAUSED
    return None


def metadata_write_pause(now):
    return LOCKED if SEASON_RESULTS_DIGEST or season_closed(now) else None


def finite(value, positive=False):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and (not positive or value > 0)


def agree(a, b):
    return finite(a) and finite(b) and math.isclose(a, b, rel_tol=1e-10, abs_tol=1e-9)


def build_candidate(snapshot, charts, rankings, expected=SEASON_EXPECTED_CORE_COUNT):
    """Return a stable digest only when each core has exact start/end bars,
    its own ranked participant, and consistent closing price and holding return.
    Distribution ledger, identities and final ranks have a settlement fingerprint;
    historical chart points have a separate fingerprint. Mutable row timestamps
    and non-result metrics do not enter the annual fingerprint.
    """
    end, start = CUTOFF.isoformat(), ORIGIN.isoformat()
    snap = {x["asset_id"]: x for x in snapshot}
    series = {x["asset_id"]: x for x in charts}
    users = rankings.get("user_rankings", [])
    ranks = {x["asset_id"]: x for x in users}
    valid = []
    records = []
    chart_records = []
    for aid, s in snap.items():
        chart = series.get(aid, {})
        r = ranks.get(aid, {})
        pts = chart.get("data", [])
        try:
            points = sorted(pts, key=lambda p: p["date"])
            if not points or points[0]["date"] != start or points[-1]["date"] != end:
                continue
            if len({p["date"] for p in points}) != len(points):
                continue
            if s["latest_date"] != end or r["date"] != end:
                continue
            if not all(finite(x, True) for x in (s["baseline_price"], s["latest_close_price"])):
                continue
            if not all((agree(s["baseline_price"], points[0]["close_price"]),
                        agree(s["latest_close_price"], points[-1]["close_price"]),
                        agree(s["latest_close_price"], r["current_price"]),
                        agree(s["change_rate"], r["change_rate"]),
                        agree(s["change_rate"], points[-1]["change_rate"]),
                        agree(s["price_change_rate"], r["price_change_rate"]))):
                continue
            if not (s["user"]["id"] == r["user_id"] == r["user"]["id"] == chart["user"]["id"]
                    and s["code"] == r["asset"]["code"] == chart["code"]):
                continue
            if not isinstance(r["user_rank"], int) or not 1 <= r["user_rank"] <= expected:
                continue
            records.append({
                "asset_id": aid, "code": s["code"], "name": s["name"],
                "user_id": s["user"]["id"], "user_name": s["user"]["name"],
                "rank": r["user_rank"], "baseline": s["baseline_price"],
                "close": s["latest_close_price"], "return": s["change_rate"],
                "price_return": s["price_change_rate"],
                "distributions": sorted(s["distributions"], key=lambda d: d["date"]),
            })
            chart_records.append({"asset_id": aid, "points": points})
            valid.append(aid)
        except (KeyError, TypeError, ValueError):
            continue
    coverage = len(valid)
    if (rankings.get("date") != end or not (len(snapshot) == len(charts) == len(users)
            == len(snap) == len(series) == len(ranks) == coverage == expected)
            or len({x["user_id"] for x in records}) != expected
            or len({x["code"] for x in records}) != expected
            or sorted(x["rank"] for x in records) != list(range(1, expected + 1))):
        return {"coverage": coverage, "digest": None, "chart_digest": None}

    ordered = sorted(records, key=lambda r: r["rank"])
    if any(a["return"] < b["return"] for a, b in zip(ordered, ordered[1:])):
        return {"coverage": coverage, "digest": None, "chart_digest": None}
    try:
        canonical = json.dumps(
            {"version": 1, "start": start, "end": end, "records": ordered},
            sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False,
        )
    except (ValueError, TypeError):
        return {"coverage": coverage, "digest": None, "chart_digest": None}
    try:
        chart_canonical = json.dumps(
            {"version": 1, "start": start, "end": end,
             "records": sorted(chart_records, key=lambda r: r["asset_id"])},
            sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False,
        )
        chart_digest = sha256(chart_canonical.encode("utf-8")).hexdigest()
    except (ValueError, TypeError):
        chart_digest = None
    return {"coverage": coverage, "digest": sha256(canonical.encode("utf-8")).hexdigest(),
            "chart_digest": chart_digest}


def history_verified(candidate):
    return bool(SEASON_CHART_DIGEST and candidate.get("chart_digest") == SEASON_CHART_DIGEST)


def settlement_status(candidate, now):
    if not season_closed(now):
        return "live"
    if SEASON_RESULTS_DIGEST and candidate["digest"] == SEASON_RESULTS_DIGEST:
        return "finalized"
    return "verification_required" if SEASON_RESULTS_DIGEST else "pending"
