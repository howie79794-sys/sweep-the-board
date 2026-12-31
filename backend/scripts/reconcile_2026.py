"""One-off audited close repair. No raw provider export or database backup in Git."""
import argparse
import hashlib
from datetime import date
import requests
from sqlalchemy import text
from database.config import SessionLocal
from services.season import SEASON_RESULTS_DIGEST, LOCKED

START, END = date(2026, 1, 5), date(2026, 12, 11)
# SHA-256 over the 228 date:close pairs independently matched to Wind (aftype=2).
EXPECTED = {
    "518880": "59039589da6941b0874571f13551b1c70981e30dfe375df1be14a1df6a598aff",
    "SZ001280": "54e104288ead2383d90a2d9c0f2c226c553376c365c90eaafbf0d33ead112477",
    "SH513010": "d51598348ebbd027a7e8efa5ea2f2b74c945cd6f0c6c85497e119cff39f08bfc",
    "SH601727": "e7962cde7be94caf6a7ee2978eb2479432b58919f053a4ac08c802a4692336f4",
    "SH601877": "bd66d7749a3fa108b41a7c98dc041f8e0d32ea2da579c27878fdf8e050a21474",
    "SZ300019": "5371289e13a665017943782660e267aa8285e9862a35ed2c83527bcf933d3205",
    "SH600580": "8ea20a6198d074ab77abd9f7071e4572d7b70b43554a8a5a841e7af6914c5bff",
    "SZ300857": "21fb7c85aa81795ac7ccaa16348f2230ea1f4d69724f63b6f44db8e1afbb6173",
    "SZ002444": "e5b8292fd7680da19aa6c5b0adbdc5e5f6bc9efac166224583ac318306f65a83",
    "SH601288": "c652dea5066416a1d521fa1dd83cd7d089b271c357dbbc9ad160bb60e2d4fc43",
    "SH600345": "27657b7d1c27797d7cc5f9409458d04732a905081d6db4a7e7f8a14c96c3bcda"
}


def fetch(code):
    symbol = "sh518880" if code == "518880" else code.lower()
    response = requests.get("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
                            params={"param": f"{symbol},day,{START},{END},500,"}, timeout=15)
    response.raise_for_status()
    rows = response.json()["data"][symbol]["day"]
    prices = {date.fromisoformat(r[0]): float(r[2]) for r in rows}
    verify(code, prices)
    return prices


def verify(code, prices):
    raw = ",".join(f"{d}:{prices[d]:.3f}" for d in sorted(prices))
    if len(prices) != 228 or hashlib.sha256(raw.encode()).hexdigest() != EXPECTED[code]:
        raise ValueError(f"{code}: unverified close series; abort")


def run(apply):
    if apply and SEASON_RESULTS_DIGEST:
        raise RuntimeError(LOCKED)
    series = {code: fetch(code) for code in EXPECTED}
    with SessionLocal() as db:
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("CREATE TEMP TABLE evidence(asset_id int, date date, price float8, PRIMARY KEY(asset_id,date)) ON COMMIT DROP"))
        values = []
        for code, prices in series.items():
            asset_id = db.execute(text("SELECT id FROM assets WHERE code=:code FOR UPDATE"), {"code": code}).scalar_one()
            values.extend({"id": asset_id, "day": d, "price": p} for d, p in prices.items())
        import json
        db.execute(text("""INSERT INTO evidence
            SELECT id,day,price FROM jsonb_to_recordset(CAST(:rows AS jsonb))
            AS v(id integer,day date,price float8)"""), {"rows": json.dumps(values, default=str)})
        db.execute(text("LOCK TABLE market_data IN SHARE ROW EXCLUSIVE MODE"))
        db.execute(text("""CREATE TEMP VIEW scoped AS SELECT m.* FROM market_data m
            WHERE m.asset_id IN (SELECT asset_id FROM evidence)
            AND m.date BETWEEN DATE '2026-01-05' AND DATE '2026-12-11'"""))
        counts = db.execute(text("""SELECT
            count(*) FILTER (WHERE abs(m.close_price-e.price)>0.0001),
            count(*) FILTER (WHERE m.id IS NULL),
            count(*) FILTER (WHERE e.price IS NULL)
            FROM scoped m FULL JOIN evidence e USING(asset_id,date)""")).one()
        print("mismatched, missing, non-trading:", tuple(counts))
        if not apply or tuple(counts) == (0, 0, 0):
            db.rollback()
            return
        if tuple(counts) != (646, 129, 405):
            raise ValueError("Data changed since review; abort")
        db.execute(text("CREATE SCHEMA IF NOT EXISTS cooldown_private"))
        db.execute(text("REVOKE ALL ON SCHEMA cooldown_private FROM PUBLIC, anon, authenticated"))
        db.execute(text("CREATE TABLE cooldown_private.closes_20261214 AS SELECT * FROM scoped"))
        db.execute(text("""CREATE TABLE cooldown_private.bases_20261214 AS
            SELECT id,code,baseline_date,baseline_price FROM assets WHERE id IN (SELECT asset_id FROM evidence)"""))
        db.execute(text("""DELETE FROM market_data WHERE id IN (
            SELECT m.id FROM scoped m LEFT JOIN evidence e USING(asset_id,date) WHERE e.price IS NULL)"""))
        db.execute(text("""INSERT INTO market_data (asset_id,date,close_price)
            SELECT asset_id,date,price FROM evidence
            ON CONFLICT (asset_id,date) DO UPDATE SET close_price=EXCLUDED.close_price
            WHERE market_data.close_price IS DISTINCT FROM EXCLUDED.close_price"""))
        db.execute(text("""UPDATE assets a SET baseline_date=e.date,baseline_price=e.price
            FROM evidence e WHERE e.asset_id=a.id AND e.date=DATE '2026-01-05'"""))
        for code in EXPECTED:
            result = db.execute(text("""SELECT m.date,m.close_price FROM scoped m
                JOIN assets a ON a.id=m.asset_id WHERE a.code=:code"""), {"code": code})
            verify(code, dict(result.all()))
        db.execute(text("DROP VIEW scoped"))
        db.commit()
        print("Verified 2508 closes and committed. Backup: cooldown_private.*_20261214")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    run(parser.parse_args().apply)
