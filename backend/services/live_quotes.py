"""当前项目的沪深股票、场内 ETF 和股指连续合约；不推测行情日期。"""
import math
import re
from datetime import datetime, timedelta

import requests


def pause_reason(now):
    # 上交所 2026 年休市通知（上证公告〔2025〕45号）；未知年份不猜节假日。
    holidays = ((101, 103), (215, 223), (404, 406), (501, 505),
                (619, 621), (925, 927), (1001, 1007))
    if now.weekday() >= 5 or (now.year == 2026 and any(
            left <= now.month * 100 + now.day <= right for left, right in holidays)):
        return "今日休市，已跳过更新，保留最近交易日行情"
    if (now.hour, now.minute) < (9, 30):
        return "尚未开盘，行情暂未发布，请在北京时间 09:30 后重试"
    return None


def latest_closed_session(now):
    """Return the latest completed mainland trading session, even after midnight."""
    candidate = now.replace(hour=16, minute=0, second=0, microsecond=0)
    if (now.hour, now.minute) < (15, 30):
        candidate -= timedelta(days=1)
    # Reuse the published holiday calendar in pause_reason, not just weekdays.
    for _ in range(31):
        if pause_reason(candidate) is None:
            return candidate.date()
        candidate -= timedelta(days=1)
    raise ValueError("无法确定最近一个已收盘交易日")


def symbol_for(code):
    code = code.upper().strip()
    future = re.fullmatch(r"(?:CF\.)?(IF|IC|IM|IH)(?:0|=F)?", code)
    if future:
        return "nf_" + future[1] + "0"
    match = re.fullmatch(r"(SH|SZ)?(\d{6})(?:\.(SS|SH|SZ))?", code)
    if not match:
        return None
    prefix, number, suffix = match.groups()
    exchange = prefix or suffix or ("SH" if number.startswith(("5", "6")) else "SZ")
    return ("sh" if exchange in ("SH", "SS") else "sz") + number


def parse_quote(body, symbol, now, source):
    future = symbol.startswith("nf_")
    if source == "sina":
        if not body.startswith(f'var hq_str_{symbol}="'):
            raise ValueError("行情代码不匹配")
        fields = body.split('"')[1].split(",")
        pos = 36 if future else 30
        stamp = datetime.fromisoformat(fields[pos] + "T" + fields[pos + 1])
    else:
        if future or not body.startswith(f'v_{symbol}="'):
            raise ValueError("行情代码不匹配")
        fields = body.split('"')[1].split("~")
        stamp = datetime.strptime(fields[30], "%Y%m%d%H%M%S")
    price = float(fields[3])
    local = now.replace(tzinfo=None)
    if stamp.date() != local.date() or stamp > local + timedelta(minutes=2):
        return None
    # 收盘后不能拿盘中的旧报价当收盘价。
    if stamp.hour * 60 + stamp.minute < (900 if local.hour >= 15 else 570):
        return None
    if not math.isfinite(price) or price <= 0:
        return None
    return {"date": stamp.date().isoformat(), "close_price": price,
            "additional_data": {"source": source, "quote_time": stamp.isoformat()}}


def live_quote(code, now):
    symbol = symbol_for(code)
    if not symbol:
        return None, "pending"
    sources = [("sina", "https://hq.sinajs.cn/list=")]
    if not symbol.startswith("nf_"):
        sources.append(("tencent", "https://qt.gtimg.cn/q="))
    status = "pending"
    for name, url in sources:
        try:
            response = requests.get(url + symbol, timeout=3,
                                    headers={"Referer": "https://finance.sina.com.cn/"})
            response.raise_for_status()
            quote = parse_quote(response.content.decode("gb18030").strip(), symbol, now, name)
            if quote:
                print(f"[行情] {symbol} {name} {quote['additional_data']['quote_time']}")
                return quote, "updated"
        except (requests.RequestException, ValueError, IndexError) as exc:
            print(f"[行情] {symbol} {name} {type(exc).__name__}")
            status = "provider_error"
    return None, status
