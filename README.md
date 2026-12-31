# CoolDown 龙虎榜 · Sweep The Board

> 一个金融资产年度涨幅追踪与多人 PK 比拼平台。多人各选一支核心资产，按相对基准日的持有收益率实时排名，配合丰富的图表和管理后台。

🌐 **线上访问**：<https://sweep-the-board.vercel.app>
📦 **GitHub**：<https://github.com/howie79794-sys/sweep-the-board>

---

## ✨ 功能亮点

- 🏆 **核心资产龙虎榜**：第 1/2/3 名展示金银铜奖牌，4-8 名清晰序号
- 🌡️ **涨跌热力色**：A 股惯例红涨绿跌，按强度 4 档渐变（>10% / >5% / >2% / <2%）
- 📊 **多维度可视化**：年度涨幅曲线、周度收益、PE/PB 比率、资产快照表
- 👥 **多人多资产**：每人可挂一支核心资产 + 多支辅助资产
- ⚔️ **PK 比拼池**：自定义资产对决，独立看板
- 🔁 **数据自动更新**：工作日 16:00 / 22:30 定时拉取行情，无需手动操作
- 📱 **响应式 UI**：桌面端侧边榜单 + 移动端友好布局
- 🛡️ **稳定性保障**：行情拉取自带重试 + 超时，单点失败不阻塞批量更新

---

## 🏗️ 系统架构

```
                    ┌──────────────────────────────┐
                    │   用户浏览器                  │
                    └───────────────┬──────────────┘
                                    │ HTTPS
                                    ▼
            ┌──────────────────────────────────────┐
            │  Vercel                              │
            │  - Next.js 14 前端 + Edge CDN         │
            │  - FastAPI Python Function            │
            │  - SWR 客户端缓存                     │
            └───────────────┬──────────────────────┘
                            │
                            ▼
   ┌─────────────────────────────────────────────────┐
   │  GitHub Actions（定时任务）                      │
   │  - 工作日 16:00 / 22:30 更新行情                │
   │  - 无需常驻容器                                  │
   └────┬──────────────────────┬─────────────────────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌───────────────────────────┐
│ 外部行情源     │    │ Supabase                  │
│ - akshare      │    │ - PostgreSQL（业务数据）  │
│ - yfinance     │    │ - Storage（用户头像）     │
│ - baostock     │    │                           │
└────────────────┘    └───────────────────────────┘
```

### 三平台分工

| 平台 | 角色 | 关键配置 |
|------|------|---------|
| **Vercel** | 前端 + FastAPI 后端 | 前端 Root Directory: `frontend`<br>后端 Root Directory: `backend` |
| **GitHub Actions** | 定时行情更新 | `.github/workflows/market-data-update.yml`，不运行常驻容器 |
| **Supabase** | 数据库 + 文件存储 | PostgreSQL 6 张表 + `avatars` storage bucket |

---

## 🛠️ 技术栈

### 前端
- **框架**：Next.js 14.2（App Router）+ TypeScript 5.5
- **UI**：Tailwind CSS 3.4 + Radix UI + Lucide Icons
- **数据可视化**：Recharts 2.12
- **数据请求**：SWR 2.2（自动缓存、去重、后台 revalidate）
- **校验**：Zod

### 后端
- **框架**：FastAPI 0.111 + Uvicorn 0.30（standard）
- **ORM**：SQLAlchemy 2.0
- **数据库**：Supabase PostgreSQL（通过 Transaction Pooler 连接）
- **行情数据源**：
  - `akshare` ≥ 1.16（A 股、ETF、期货）
  - `yfinance` ≥ 0.2.28（美股、国际市场）
  - `baostock` ≥ 0.8.8（A 股复权数据备份）
- **容错**：`tenacity` 8.5（指数退避重试） + 线程池超时
- **定时任务**：`apscheduler` 3.10（cron 触发，时区 Asia/Shanghai）
- **存储**：`supabase-py` ≥ 2.0（头像上传）

---

## 📁 项目结构

```
sweep-the-board/
├── frontend/                          # Next.js 前端
│   ├── app/
│   │   ├── layout.tsx                 # 根布局 + SEO 元数据
│   │   ├── page.tsx                   # 首页（龙虎榜）
│   │   ├── sitemap.ts                 # 自动生成 sitemap.xml
│   │   ├── admin/page.tsx             # 管理后台
│   │   └── pk-pools/                  # PK 池页面
│   ├── components/
│   │   ├── DragonTigerBoard.tsx       # 核心资产龙虎榜（带金银铜奖牌）
│   │   ├── Leaderboard.tsx            # 综合排行榜
│   │   ├── WeeklySidebar.tsx          # 周度榜单（侧边栏）
│   │   ├── AssetSnapshotTable.tsx     # 资产快照表
│   │   ├── AllAssetsChart.tsx         # 多资产收益曲线
│   │   ├── WeeklyReturnChart.tsx      # 周度收益图
│   │   ├── PERatioChart.tsx           # PE 比率图
│   │   ├── PBRatioChart.tsx           # PB 比率图
│   │   └── ui/
│   │       ├── medal-badge.tsx        # 金银铜徽章
│   │       ├── skeleton.tsx           # 加载骨架屏
│   │       └── avatar.tsx             # 头像组件
│   ├── lib/
│   │   ├── api.ts                     # API 客户端
│   │   ├── hooks.ts                   # SWR hooks 封装
│   │   └── utils.ts                   # 工具函数（颜色、奖牌、日期）
│   ├── public/
│   │   └── robots.txt
│   ├── next.config.js                 # API 代理规则
│   └── tailwind.config.ts             # Tailwind 配置 + safelist
│
├── backend/                           # FastAPI 后端
│   ├── main.py                        # 应用入口（含 lifespan、CORS、日志）
│   ├── config.py                      # 应用配置
│   ├── .python-version                # Vercel Python 运行时版本
│   ├── vercel.json                    # Vercel Function 配置
│   ├── requirements.txt
│   ├── app/main.py                    # Vercel FastAPI 入口
│   ├── scripts/update_scheduled.py    # GitHub Actions 单次更新入口
│   ├── api/
│   │   └── routes.py                  # API 路由（users / assets / data / ranking / pk-pools）
│   ├── database/
│   │   ├── config.py                  # 数据库连接（连接池 + SSL）
│   │   ├── models.py                  # SQLAlchemy 模型 + 索引定义
│   │   ├── init_db.py                 # 表初始化
│   │   └── migrations/
│   │       ├── 001_add_is_core.sql
│   │       ├── 002_add_pk_pools.sql
│   │       ├── 003_add_pk_pool_date_range.sql
│   │       └── 004_add_indexes.sql    # 性能索引（手动执行）
│   └── services/
│       ├── market_data.py             # 行情拉取主逻辑
│       ├── ranking.py                 # 排名计算
│       ├── asset.py                   # 资产业务逻辑
│       ├── storage.py                 # 文件存储（Supabase Storage）
│       ├── scheduler.py               # APScheduler 定时任务
│       └── _resilience.py             # 重试 + 超时装饰器
│
├── data/
│   └── avatars/                       # 本地头像缓存（gitignored）
│
└── README.md                          # 本文档
```

---

## 🚀 部署指南

### 准备工作

1. **GitHub 仓库**：已托管在 <https://github.com/howie79794-sys/sweep-the-board>
2. **Supabase 项目**：创建 PostgreSQL 数据库 + 名为 `avatars` 的 storage bucket
3. **Vercel 账号**：用于前端与后端部署
4. **GitHub Actions**：用于工作日定时更新行情

### Step 1: Vercel 后端部署

1. Vercel 控制台 → **Add New Project → Import Git Repository** → 选择本仓库
2. 将 **Root Directory** 设为 `backend`，Framework Preset 设为 **FastAPI**
3. 在 **Production Environment Variables** 添加：

   | 变量名 | 值 |
   |--------|-----|
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → service_role key |
   | `DATABASE_URL` | `postgresql://postgres.<project-ref>:<密码>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require` |
   | `LOG_LEVEL` | `INFO`（可选） |

   > ⚠️ **DATABASE_URL 关键点**：
   > - 推荐使用 **Transaction Pooler** 地址（端口 `6543`），避免无服务器实例占满数据库连接
   > - 用户名格式必须是 `postgres.<project-ref>`（Pooler 多租户识别要求）
   > - 末尾必须带 `?sslmode=require`

4. 部署后访问 `https://<your-api-domain>/api/health`，看到 `{"status":"ok"}` 即成功。

### Step 2: Vercel 前端部署

1. Vercel 控制台 → **Add New Project → Import Git Repository** → 选择本仓库
2. **Configure Project**：
   - **Root Directory**：`frontend`
   - **Framework Preset**：Next.js（自动识别）
3. **Environment Variables**：

   | 变量名 | 值 |
   |--------|-----|
   | `NEXT_PUBLIC_API_URL` | Step 1 拿到的 Vercel 后端域名 |
   | `NEXT_PUBLIC_SITE_URL` | Vercel 给的前端域名（用于 SEO sitemap，可选） |

4. 点 **Deploy**。完成后访问 Vercel 域名验证。

### Step 3: GitHub Actions 定时任务

在仓库 **Settings → Secrets and variables → Actions** 中添加
`DATABASE_URL`、`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`。
工作流会在工作日北京时间 16:00 和 22:30 运行，也可从 Actions 页面手动触发。

### 更新结果与日常检查

- 当前沪深资产按北京时间运行。周末、2026 年上交所休市日和 09:30 前跳过更新，不写入新价格；Actions 日志中显示 SKIPPED。每年请按交易所公告更新 `backend/services/live_quotes.py` 的节假日表。
- 盘中优先读取带交易日期和时间的新浪报价，股票和 ETF 另有腾讯备用源；日线仍使用原有数据源。盘中最新价不是最终收盘价，收盘后应再更新。首页“核心资产明细表”逐项显示最后有效行情日期。

- **成功**：外部行情返回当天有效价格，数据库提交成功，且排名保存成功。仅运行结束或保留旧价格不算成功。
- **部分完成 / 失败**：管理页显示成功、失败数量及失败资产；GitHub Actions 只要有资产未更新，就以失败状态结束，已经写入的成功数据不会撤销。
- 休市、行情延迟、海外市场交易日期差异等情况可能没有当天数据，此时会如实提示“未取得今日有效行情”，保留原有记录及真实日期，不复制旧价格冒充今日行情。
- 首页保留 ISR 首屏预取，但进入页面、重新聚焦及每 5 分钟会重新取数；管理页更新完成后会让相关客户端缓存失效。
- **公开仓库连续 60 天没有仓库活动时，GitHub 可能自动停用定时工作流**。在 Actions → Update market data 检查是否被禁用；若被禁用，点击 Enable workflow，再 Run workflow 验证。运行成功不等于此限制被永久解除。
- 排查时先看 Actions 运行日期及失败日志，再看网站资产的实际行情日期，不要只看绿色提示。无需重启 Vercel 容器。

回归测试（不访问数据库或外部行情）：`cd backend && python -m unittest discover -s tests -v`。

### Step 4: Supabase 性能索引（一次性操作）

新部署后，需要在 Supabase 加一次性能索引：

1. Supabase 控制台 → **SQL Editor**
2. 复制 `backend/database/migrations/004_add_indexes.sql` 全部内容粘进去
3. 点 **Run**

文件中所有语句都是 `CREATE INDEX IF NOT EXISTS`，可重复执行、不会锁表、不会破坏数据。

### Step 5: 验证

```bash
# 后端在线
curl https://<your-api-domain>/api/health

# 前后端链路通
curl https://<your-vercel-domain>/api/users
```

### 自动部署

Vercel 项目连接 GitHub 后，**push 到 `main` 分支会自动重新构建+部署**；定时行情更新由 GitHub Actions 独立运行。

---

## 💻 本地开发

### 环境要求

- Python 3.12
- Node.js 20+
- 一个 Supabase 项目（直接复用线上的即可）

### 1. 克隆仓库

```bash
git clone https://github.com/howie79794-sys/sweep-the-board.git
cd sweep-the-board
```

### 2. 启动后端

```bash
cd backend

# 安装依赖
pip install -r requirements.txt

# 设置环境变量
export SUPABASE_URL="https://<your-project>.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="<your-service-role-key>"
export DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require"
export LOG_LEVEL="DEBUG"

# 启动（本地不要开 SCHEDULER_ENABLED，避免频繁打外部 API）
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

后端访问入口：
- API 文档（Swagger）：<http://localhost:8000/docs>
- 健康检查：<http://localhost:8000/api/health>

### 3. 启动前端

```bash
cd frontend

# 安装依赖
npm install

# 设置后端地址（指向本地后端）
export NEXT_PUBLIC_API_URL="http://localhost:8000"

# 启动开发服务器
npm run dev
```

前端访问入口：
- 主页：<http://localhost:3000>
- 管理后台：<http://localhost:3000/admin>
- PK 池：<http://localhost:3000/pk-pools>

### 4. 一键启动（可选）

仓库根目录提供了 shell 脚本（前后端同时启动）：

```bash
./start.sh
```

---

## 🔧 环境变量速查

### 后端（Vercel / 本地）

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `DATABASE_URL` | ✅ | - | PostgreSQL 连接串（必须 Pooler + SSL） |
| `SUPABASE_URL` | ✅ | - | Supabase 项目 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | - | Supabase service_role 密钥（用于头像上传） |
| `SCHEDULER_ENABLED` | ❌ | `false` | 仅用于常驻容器；Vercel 会忽略该开关 |
| `LOG_LEVEL` | ❌ | `INFO` | 日志级别（DEBUG/INFO/WARNING/ERROR） |
| `API_HOST` | ❌ | `0.0.0.0` | 监听地址 |
| `API_PORT` | ❌ | `8000` | 本地监听端口 |
| `CORS_ORIGINS` | ❌ | `*` | 允许的来源（逗号分隔） |

### 前端（Vercel / 本地）

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `NEXT_PUBLIC_API_URL` | ✅ | `http://localhost:8000` | 后端 API 地址 |
| `NEXT_PUBLIC_SITE_URL` | ❌ | `https://sweep-the-board.vercel.app` | 站点 URL（用于 SEO） |

---

## 🗄️ 数据库结构

### 表清单

| 表名 | 用途 |
|------|------|
| `users` | 用户信息（姓名、头像 URL、激活状态） |
| `assets` | 资产信息（代码、市场、基准价、是否核心） |
| `market_data` | 每日行情（收盘价、成交量、PE、PB、市值、EPS 预测） |
| `rankings` | 排名快照（按日期 / 资产 / 用户三个维度） |
| `pk_pools` | 自定义 PK 比拼池 |
| `pk_pool_assets` | PK 池与资产的多对多关联 |

### 关键索引（migrations/004）

- `assets`: `(user_id, is_core)` `(user_id, asset_type)`
- `market_data`: `UNIQUE (asset_id, date)` `(date)`
- `rankings`: `(date, change_rate)` `(user_id, date)` `(asset_id, date)` `(date)`

---

## 📡 API 速查

后端 base URL：Vercel `sweep-the-board-api` 项目的生产域名
前端代理路径：`https://sweep-the-board.vercel.app/api/...`

| 路径 | 方法 | 用途 |
|------|------|------|
| `/api/health` | GET | 健康检查 |
| `/api/users` | GET / POST | 用户列表 / 创建用户 |
| `/api/users/{id}` | GET / PUT / DELETE | 用户 CRUD |
| `/api/users/{id}/avatar` | POST | 上传头像（multipart，≤5MB） |
| `/api/assets` | GET / POST | 资产列表 / 创建资产 |
| `/api/assets/{id}` | GET / PUT / DELETE | 资产 CRUD |
| `/api/data/snapshot` | GET | 资产快照（含涨跌幅、稳健度） |
| `/api/data/update` | POST | 手动触发数据更新（Vercel 同步返回结果） |
| `/api/data/task/{task_id}` | GET | 常驻容器模式查询更新任务状态 |
| `/api/data/charts/all` | GET | 所有资产收益曲线 |
| `/api/data/charts/weekly` | GET | 周度图表 |
| `/api/data/assets/{id}` | GET | 单个资产历史行情 |
| `/api/ranking` | GET | 综合排行榜（资产 + 用户） |
| `/api/ranking/weekly` | GET | 周度 TOP5 |
| `/api/ranking/users/{user_id}` | GET | 单用户排名历史 |
| `/api/pk-pools` | GET / POST | PK 池列表 / 创建 |
| `/api/pk-pools/{id}/detail` | GET | PK 池详情（含图表） |

完整 API 文档：`https://<your-api-domain>/docs`

---

## 🛡️ 稳定性设计

### 行情拉取容错

`services/_resilience.py` 提供 `with_retry` 装饰器，给所有外部数据源调用加了：

- **3 次指数退避重试**（首次失败后 2s → 4s → 10s 重试）
- **单次 30s 超时**（用 ThreadPoolExecutor 包裹同步调用，强制取消）
- **统一异常类型** `ExternalAPIError`，方便上层捕获

涉及的外部调用：
- `_ak_stock_zh_a_hist` / `_ak_futures_zh_daily_sina` / `_ak_fund_etf_hist_sina`
- `_yf_ticker_history`
- `_bs_query_history_k_data_plus`

### 定时任务

生产环境由 `.github/workflows/market-data-update.yml` 运行
`scripts/update_scheduled.py`：

| 任务 | Cron | 用途 |
|------|------|------|
| 行情主更新 | 工作日 16:00（Asia/Shanghai） | A 股收盘后拉取所有资产 |
| 行情兜底更新 | 工作日 22:30 | 美股开盘前补漏 |
Vercel Function 不运行常驻调度器。本地或其他常驻容器仍可通过
`SCHEDULER_ENABLED=true` 启用 `services/scheduler.py`。

### 前端 SWR 缓存

`lib/hooks.ts` 封装了所有 SWR hooks：

- 30 秒内同 key 自动去重
- 窗口聚焦时后台 revalidate
- 失败自动重试 3 次（指数退避）
- 数据更新后调用 `invalidateAfterDataUpdate()` 让所有相关缓存过期

---

## 📅 数据配置

- **基准日期**：2026 年 1 月 5 日
- **追踪窗口**：2026-01-05 ~ 2026-12-31
- **正式排名**：2026-01-05 不复权收盘价买入 1 股，按 (持股数 × 当日原价 + 累计税前现金) / 基准价 − 1 排名。现金不再投资，不扣费用，允许理论碎股。除权除息日先按旧股数计息，再累加送转股份。周榜以此前周末的最后交易收盘重新起算。盘中为估算。
- **对照数据**：接口 change_rate 为持有收益率，price_change_rate 为原价涨跌（均为百分数）；收盘价和基准价始终不复权，不能再叠加复权因子。
- **分配记录**：backend/services/returns.py 内置截至 2026-12-14 核对的 11 个标的。之后常规手动和定时更新从腾讯日线读取分配事件，不使用其前复权价格。按证券和除权日写入 PostgreSQL 的 cooldown_private.distributions 表，同日重复更新不重复分红。首次出现新增分配时需建表权限。缺当日行情或无法解析分配时检查更新日志并对照实施公告；上游漏报或更正、ETF 特殊分配、配股、合并等需人工复核，历史补价不替代权益同步。

---

## 🐛 已知问题与排坑记录

迁移到 Vercel 无服务器架构过程中遇到的坑（避免后来人踩同样的坑）：

| 现象 | 根因 | 解决方案 |
|------|------|---------|
| 无服务器实例间查不到内存 task_id | 实例不共享进程内状态 | Vercel 上同步执行手动更新并直接返回结果 |
| 数据库连接数增长 | 每个无服务器实例各自创建连接池 | Vercel 使用 SQLAlchemy `NullPool` |
| `FATAL: no tenant identifier provided` | Pooler 需要多租户标识 | 用户名改为 `postgres.<project-ref>` |
| 涨跌色徽章不显示 / 颜色错乱 | Tailwind 默认 `content` 不扫 `lib/` 目录 | 在 `tailwind.config.ts` 加 `./lib/**/*.{ts,tsx}` + safelist |

---

## 📝 版本历史

### v1.2.0（2026-07）— 公益零常驻成本架构

- 🚀 FastAPI 从 Railway 常驻容器迁移到 Vercel Python Functions
- ⏰ 定时行情更新迁移到 GitHub Actions
- 🧩 Vercel 环境使用无状态任务返回、`/tmp` 临时目录与数据库 `NullPool`
- 🗑️ 移除已废弃的 Hugging Face 自动部署工作流

### v1.1.0（2026-05）— 部署架构迁移 + 性能优化

**部署架构**：
- 🚀 从 HuggingFace Spaces 迁移到 **Vercel + Railway + Supabase** 三平台
- ⚡ 前端走 Vercel CDN，告别冷启动
- 🐍 后端固定 Python 3.11，Supabase Pooler IPv4 连接

**视觉升级**：
- 🥇 龙虎榜金银铜奖牌徽章 + 涨跌热力色（4 档强度）
- 🦴 统一 Skeleton 骨架屏替代"加载中..."
- 🎨 颜色编码统一为 A 股惯例红涨绿跌 + ↑/↓ 箭头辅助
- 🔍 SEO 元数据完善（OG / Twitter Card / sitemap.xml / robots.txt）

**性能稳定性**：
- 💾 引入 SWR 客户端缓存，消除组件重复请求
- 🛡️ 行情拉取自带 3 次重试 + 30s 超时（tenacity）
- 🤖 APScheduler 定时任务（工作日 16:00 / 22:30 自动更新）
- ⚡ 数据库索引补齐（assets / market_data / rankings 共 9 个索引）
- 📋 结构化日志替代 print

### v1.0.0（2026-01-11）— 首版发布

- 用户和资产管理（CRUD）
- 排行榜（资产排名 + 用户排名）
- 数据可视化（Recharts）
- 管理后台（用户、资产、数据更新）
- 头像上传（≤5MB，JPG/PNG/WebP）
- 多市场支持（股票、基金、期货）
- 一人多资产
- 响应式设计

---

## 📚 相关文档

- [部署文档](./sweep-the-board-deployment.md)（如有） — 详细的部署配置记录
- [本地运行指南](./LOCAL_RUN_GUIDE.md)
- [Hugging Face 部署存档](./README_HF.md)（已废弃，保留参考）

---

## 📄 许可证

MIT License

## 🤝 贡献

欢迎提 Issue 和 PR！

---

🤖 *Sections of this README were generated with assistance from [Claude](https://claude.com/claude-code).*

## 2026 赛季结算与封存

2026 年度比赛截至 2026-12-31，基准为 2026-01-05 收盘价。赛季结束前最后交易日的八项核心资产、一人一项的既有规则及现金分配/送转口径不变。结算页面在现有首页展示，年度图表、最后交易周、明细和财务指标仍可查看。

- `/api/season/2026` 对比真实末日及基准日行情、核心排名和完整覆盖。仅凭日期相同**不能**证明收盘价已最终确认。外部独立核验后才把年末结果指纹写入 `backend/config.py`；年度成绩与图表是两个独立指纹。核验不一致则不声称已完成该项核验。
- `python backend/scripts/season_candidate.py` 只读取公开站点并输出覆盖数量及两个指纹，不输出参赛者记录或原始行情。它不接触生产数据库，也不能替代独立的收盘及分配方案核验。
- GitHub Actions 行情 cron 已停止；服务端调度、手动普通更新和用户/资产管理写入在收官后锁定。结算确认前，仅允许显式指定 **2026-12-31** 的完整任务进行末日补齐；确认后任何再取数或历史更改都应经过复核、重新发布，而非跳过冻结。
- 历史行情及最后一周的基准日/结束日均以赛季截止日为上限，避免 2027 年的更新改变旧赛季可见数据。当前应用侧 2026 数据只读，保留原数据库记录，不实施删除或导出。数据库特权操作仍须遵守结算冻结约束；指纹用来检测绕开应用控制的变化。待新策略公布时，首先分离新旧赛季数据，提供旧赛季独立只读版本/归档（包括最后一周），不得通过直接解锁旧记录开始新赛季。
