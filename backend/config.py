"""配置文件"""
import os
from pathlib import Path

# 项目根目录
BASE_DIR = Path(__file__).parent.parent
IS_VERCEL = bool(os.getenv("VERCEL"))

# 数据库配置（从环境变量读取，必须配置）
# 注意：DATABASE_URL 在 database/base.py 中处理，这里不再重复定义

# API配置
API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", "8000"))

# 文件上传配置
# Vercel 函数的代码目录是只读的，仅 /tmp 可写。头像已迁移到 Supabase
# Storage，这个目录只为兼容旧的本地头像路径。
UPLOAD_DIR = Path("/tmp/avatars") if IS_VERCEL else BASE_DIR / "data" / "avatars"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_SIZE = 5 * 1024 * 1024  # 5MB
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

# CORS配置 - 允许所有来源（在生产环境中更灵活）
CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS",
    "*"  # 在生产环境中允许所有来源，或使用环境变量配置
).split(",") if "," in os.getenv("CORS_ORIGINS", "*") else ["*"]

# 基准日期
BASELINE_DATE = "2026-01-05"
START_DATE = "2026-01-05"
END_DATE = "2026-12-31"

# Only fill with the digest after independent year-end close and distribution
# verification. Dated bars alone can be intraday and are not a final sign-off.
SEASON_RESULTS_DIGEST = "fbc743ea6a9b79d7033ae09106d7cb27a07c798a5f42fabd909bc8f0a1ec73d1"
SEASON_CHART_DIGEST = "a0ac519366f513e362ca912e43af08753714babf192cf29c5fe7613b4eccc44c"
SEASON_EXPECTED_CORE_COUNT = 8

# Supabase Storage 配置
# 确保去除空格和换行符，避免连接错误
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip() if os.getenv("SUPABASE_URL") else None
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip() if os.getenv("SUPABASE_SERVICE_ROLE_KEY") else None
