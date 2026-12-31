"""GitHub Actions 定时行情更新入口。

该脚本替代常驻容器里的 APScheduler：执行一次完整更新、保存排名后退出。
所有业务数据仍写入 Supabase，不依赖运行器本地文件。
"""
from __future__ import annotations

import json
import logging
import os
import sys
from datetime import date, datetime
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database.config import SessionLocal  # noqa: E402
from services.market_data import update_all_assets_data, get_beijing_time  # noqa: E402
from services.live_quotes import pause_reason, latest_closed_session
from config import BASELINE_DATE
from services.season import market_write_pause
from services.ranking import save_rankings  # noqa: E402


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("scheduled-market-data-update")


def main() -> int:
    now = get_beijing_time()
    requested = os.getenv("MARKET_TARGET_DATE", "").strip()
    try:
        if requested:
            target = date.fromisoformat(requested)
            pause = market_write_pause(now, target)
            if pause:
                logger.error("SKIPPED: %s", pause)
                return 1
            baseline = date.fromisoformat(BASELINE_DATE) if isinstance(BASELINE_DATE, str) else BASELINE_DATE
            if target < baseline or target > latest_closed_session(now) or pause_reason(datetime.combine(target, datetime.min.time()).replace(hour=16)):
                raise ValueError("指定日期不是已收盘的有效赛季交易日")
        elif os.getenv("GITHUB_EVENT_NAME") == "schedule":
            pause = market_write_pause(now)
            if pause:
                logger.info("SKIPPED: %s", pause)
                return 0
            target = latest_closed_session(now)
        else:
            pause = market_write_pause(now) or pause_reason(now)
            if pause:
                logger.info("SKIPPED: %s", pause)
                return 0
            target = now.date()
    except ValueError as exc:
        logger.error("无效的目标交易日: %s", exc)
        return 1
    db = SessionLocal()
    try:
        logger.info("开始执行定时行情更新: target_date=%s, actual_time=%s", target, now)
        result = update_all_assets_data(db, force=False, target_date=target)

        summary = {
            "total": result.get("total", 0),
            "success": result.get("success", 0),
            "failed": result.get("failed", 0),
        }
        logger.info("定时行情更新完成: %s", json.dumps(summary, ensure_ascii=False))

        # 已成功写入的资产保留；任何资产失败都必须反映在工作流状态中。
        for item in result.get("details", []):
            if not item["result"].get("success"):
                logger.error("未更新 %s: %s", item["asset_name"], item["result"].get("message"))
        if (summary["failed"] > 0 or summary["total"] == 0
                or summary["success"] != summary["total"] or result.get("error")):
            logger.error("目标交易日 %s 存在未取得有效行情的资产，保留部分行情，不生成不完整排名", target)
            return 1
        logger.info("开始保存交易日 %s 排名", target)
        if not save_rankings(target, db):
            logger.error("排名保存失败")
            return 1
        logger.info("目标交易日 %s 行情及排名均已保存", target)
        return 0
    except Exception:
        logger.exception("定时行情更新发生未捕获异常")
        db.rollback()
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
