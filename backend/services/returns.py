"""Buy and hold, gross cash retained. Inputs are always unadjusted."""
from datetime import date
from decimal import Decimal
import re

from sqlalchemy import text

# Ex-date, cash, bonus and capitalization per TEN old shares.
# Verified against implemented distributions and Tencent day-bar events.
VERIFIED = date(2026, 12, 14)
SEED = {
    "001280": [("2026-07-06", "2.6", "0", "0")],
    "601727": [("2026-07-31", "0.1425", "0", "0")],
    "601877": [("2026-06-05", "6", "0", "0"), ("2026-09-30", "0.5", "0", "0")],
    "300019": [("2026-04-30", "3", "0", "0")],
    "600580": [("2026-04-30", "1.8", "0", "0")],
    "300857": [("2026-04-22", "3.4", "0", "4")],
    "002444": [("2026-06-18", "4", "0", "0"), ("2026-10-23", "3", "0", "0")],
    "601288": [("2026-05-13", "1.3", "0", "0"), ("2026-10-21", "1.297", "0", "0")],
    "600345": [("2026-07-17", "1.1", "0", "0")],
    "513010": [], "518880": [],
}


def symbol(code):
    match = re.fullmatch(r"(?:SH|SZ)?(\d{6})(?:\.SH|\.SZ)?", code.upper())
    return match[1] if match else code


def ledger(db):
    """Load once per request/session; no third-party calls on page views."""
    if "distributions" not in db.info:
        book = {k: list(v) for k, v in SEED.items()}
        if db.get_bind().dialect.name == "postgresql" and db.scalar(
            text("SELECT to_regclass('cooldown_private.distributions') IS NOT NULL")
        ):
            for code, day, cash, bonus, transfer in db.execute(text(
                "SELECT code, ex_date, cash, bonus, transfer FROM cooldown_private.distributions ORDER BY ex_date"
            )):
                if code not in SEED or day > VERIFIED:
                    book.setdefault(code, []).append((day.isoformat(), cash, bonus, transfer))
        db.info["distributions"] = book
    return db.info["distributions"]


def holding(book, code, start, end, base, price):
    shares, cash = Decimal(1), Decimal(0)
    events = []
    if end is not None:
        for day, dividend, bonus, transfer in book.get(symbol(code), ()):
            if start < date.fromisoformat(day) <= end:
                cash += shares * Decimal(dividend) / 10
                shares *= 1 + (Decimal(bonus) + Decimal(transfer)) / 10
                events.append(dict(date=day, cash=float(dividend), bonus=float(bonus), transfer=float(transfer)))
    valid = end is not None and end >= start and base and base > 0 and price and price > 0
    value = Decimal(str(price)) * shares + cash if price else None
    return {
        "change_rate": float((value / Decimal(str(base)) - 1) * 100) if valid else None,
        "price_change_rate": (price / base - 1) * 100 if valid else None,
        "share_factor": float(shares), "cash_per_original": float(cash),
        "holding_value": float(value) if value is not None else None,
        "distributions": events,
    }


def parse_events(rows, start, end):
    """Read only the event metadata; never persist a qfq quote."""
    found = {}
    for row in rows:
        day = date.fromisoformat(row[0])
        if not start < day <= end:
            continue
        for info in row[6:]:
            if not isinstance(info, dict) or not ("cqr" in info or "FHcontent" in info):
                continue
            plan = info.get("FHcontent", "").replace(" ", "").replace("(含税)", "")
            plan = re.sub(r"^10(派[\d.]+元?)(送[\d.]+股?)", r"10\2\1", plan)
            match = re.fullmatch(r"10(?:送([\d.]+)股?)?(?:派([\d.]+)元?)?(?:转增?([\d.]+)股?)?", plan)
            if not match or info.get("cqr") != row[0] or day in found:
                raise ValueError(f"需核实分配方案 {day}: {plan}")
            bonus, cash, transfer = [Decimal(v or "0") for v in match.groups()]
            if not (bonus or cash or transfer) or Decimal(info.get("fh_sh") or "0") != cash:
                raise ValueError(f"分配字段不一致 {day}: {plan}")
            found[day] = (cash, bonus, transfer)
    return found


def sync_events(db, asset, today):
    import requests
    code = symbol(asset.code)
    if not re.fullmatch(r"\d{6}", code) or db.get_bind().dialect.name != "postgresql":
        return
    start = VERIFIED if code in SEED else date(2026, 1, 5)
    if today <= start:
        return
    ticker = ("sh" if code.startswith(("5", "6")) else "sz") + code
    response = requests.get("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
                            params={"param": f"{ticker},day,,,500,qfq"}, timeout=8)
    response.raise_for_status()
    data = response.json()["data"][ticker]
    rows = data.get("qfqday") or data.get("day")
    # A dated replay can be older than the last bar. Require the exact
    # session, and parse_events excludes all subsequent distributions.
    if not rows or not any(row[0] == today.isoformat() for row in rows):
        raise ValueError(f"{ticker} 分配记录未更新至 {today}")
    events = parse_events(rows, start, today)
    if not events:
        return
    db.execute(text("CREATE SCHEMA IF NOT EXISTS cooldown_private"))
    db.execute(text("REVOKE ALL ON SCHEMA cooldown_private FROM PUBLIC"))
    db.execute(text("""CREATE TABLE IF NOT EXISTS cooldown_private.distributions (
        code text NOT NULL, ex_date date NOT NULL, cash numeric NOT NULL,
        bonus numeric NOT NULL, transfer numeric NOT NULL, PRIMARY KEY(code, ex_date))"""))
    for day, (cash, bonus, transfer) in events.items():
        db.execute(text("""INSERT INTO cooldown_private.distributions(code, ex_date, cash, bonus, transfer)
            VALUES (:code, :day, :cash, :bonus, :transfer)
            ON CONFLICT (code, ex_date) DO UPDATE SET cash=excluded.cash,
            bonus=excluded.bonus, transfer=excluded.transfer"""),
            dict(code=code, day=day, cash=cash, bonus=bonus, transfer=transfer))
    db.info.pop("distributions", None)
