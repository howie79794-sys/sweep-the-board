# 部署指南

## 当前生产架构（2026-12-31 已验证）

- 正式入口：<https://cooldown.gordon-berkshire.com/>
- 备用入口：<https://sweep-the-board.vercel.app/>（不设置跳转，留作故障定位）
- 前端：Vercel 项目 `sweep-the-board`，Root Directory `frontend`，Next.js。
- 后端：Vercel 项目 `sweep-the-board-api`，Root Directory `backend`，FastAPI；生产后端 `https://sweep-the-board-api.vercel.app`。
- 浏览器 API 使用相对路径 `/api/*`，Vercel 前端转发至后端；`NEXT_PUBLIC_API_URL` 保持后端生产地址，不改为前端域名，以免循环转发。
- Supabase PostgreSQL 与 Storage 不迁移。GitHub main 自动部署至 Vercel；**2026 赛季已封存，不能因部署重新启用行情工作流。**

### Cloudflare 域名接入

1. Vercel 前端项目 Domains 绑定 `cooldown.gordon-berkshire.com`，保留默认的 `vercel.app` 域名。
2. 在 Cloudflare 的 `gordon-berkshire.com` zone 中，只新增子域名记录。2026-12-31 核验的配置如下（未来重建时以 Vercel Domains 当前推荐值为准）：

   | 类型 | 名称 | 目标 | 代理状态 | TTL |
   |---|---|---|---|---|
   | CNAME | cooldown | `01ebf887b2a9da19.vercel-dns-017.com` | Proxied（橙云） | Auto |

3. 初次接入时先使用 DNS only（灰云）确认 Vercel 域名验证通过、源站 HTTPS 证书有效，再启用橙云。代理回源应使用 HTTPS 且验证证书（推荐 Full (strict)）；若出现 525/526 或重定向循环，检查证书与回源模式，**不要**为修复这一个子域名修改整个 zone 的 SSL 设置或降低证书验证。
4. 不修改 Berkshire 主站的记录、Worker 路由、其他子域名或 nameserver，不新增额外的 API 公网域名。Cloudflare 不启用针对本站 `/api/*`、`/admin` 的强制缓存（Cache Everything）；遵守源站缓存头，管理请求及鉴权头不能被缓存或剥离。
5. 分享链接、canonical、Open Graph、sitemap、robots 统一使用 `frontend/lib/site.ts` 中的站点 URL；生产默认值为正式域名，可用 `NEXT_PUBLIC_SITE_URL` 覆盖。该变量不是 API 回源地址。管理密钥存在浏览器按域名隔离的 localStorage，换域名后管理员需要在新站重新输入已有密钥，严禁写入仓库。
6. Cloudflare 和 Vercel 的 DNS/域名配置属于平台控制面，GitHub 文档仅记录实际配置，不会自动创建这些记录。请勿提交 API Token、账号密钥、数据库连接串或其他凭据。

### 验收与回退

```bash
curl -fsS https://cooldown.gordon-berkshire.com/api/health
curl -fsS https://cooldown.gordon-berkshire.com/api/season/2026
curl -fsS https://sweep-the-board.vercel.app/api/season/2026
curl -fsS https://cooldown.gordon-berkshire.com/sitemap.xml
curl -fsS https://cooldown.gordon-berkshire.com/robots.txt
```

- 2026-12-31 实测新旧域名结算 API 均为 finalized，8/8 名次、`history_verified`、`market_updates_paused`、`metadata_locked` 以及年度和图表两个指纹一致。验证页面还应包含年度走势图、最后一周和财务指标图表，不进行管理写入或重新取数。
- 用户已确认新域名打开成功。Cloudflare 普通代理非中国大陆专用网络，应继续以实际无代理 Wi-Fi / 手机流量为准；头像目前仍由 Supabase Storage 公开地址直接加载，如遇国内头像失败再实施同源资源方案。
- 如果新域名出现问题，先用原 Vercel 入口区分源站故障与代理/DNS 问题；必要时仅将 cooldown 记录暂时切回灰云（确认源站证书有效）。不要为回退而删除数据、解锁赛季、重建数据库或调整其他域名。HTTPS 证书自动续期也需保持可验证。

---

## 历史部署记录（Hugging Face Spaces / 本地持久化，仅作参考）

以下为旧版架构说明，不适用于当前 Vercel + Supabase 生产环境；不据此开启旧工作流或迁移数据库。

## 重要说明

本项目的部署配置确保用户数据（个人信息、头像等）在每次更新时不会被覆盖。

## 数据持久化策略

### 1. 用户数据存储位置

- **数据库文件**: `data/database.db`
- **用户头像**: `data/avatars/`

这些文件已添加到 `.gitignore`，**不会**提交到Git仓库。

### 2. 部署时的数据保护

#### GitHub Actions 部署流程

1. **首次部署**:
   - 数据库和头像目录会被创建
   - 初始数据（用户、资产）会被导入

2. **后续更新**:
   - 只更新代码文件
   - **不会覆盖**现有的数据库文件和头像文件
   - 确保数据持久化

#### Hugging Face Spaces 部署

- 使用持久化存储（persistent storage）来保存数据目录
- 确保 `data/` 目录在容器重启后仍然存在

## 配置文件说明

### 开发环境 vs 生产环境

- **开发环境**: 使用 `data/` 目录（相对路径）
- **生产环境**: 可以通过环境变量 `DATA_DIR` 指定数据目录

### 环境变量配置

在生产环境中，可以设置以下环境变量：

```bash
# 数据目录（可选，默认使用 data/）
DATA_DIR=/path/to/persistent/storage

# 数据库路径
DATABASE_URL=sqlite:///path/to/persistent/storage/database.db

# 上传目录（头像存储）
UPLOAD_DIR=/path/to/persistent/storage/avatars
```

## 部署检查清单

- [ ] 确保 `.gitignore` 包含 `data/database.db` 和 `data/avatars/*`
- [ ] 确保部署脚本不会覆盖现有数据库
- [ ] 确保数据目录有持久化存储配置
- [ ] 测试首次部署和更新部署流程

## 无感更新部署流程

### 1. 代码更新

```bash
git add .
git commit -m "更新功能"
git push origin main
```

### 2. 自动部署

- GitHub Actions 自动触发
- 部署到 Hugging Face Spaces
- **现有数据保持不变**

### 3. 验证

- 检查用户数据是否完整
- 检查头像是否正常显示
- 验证新功能是否正常工作

## 注意事项

1. **数据备份**: 定期备份 `data/database.db` 和 `data/avatars/` 目录
2. **迁移脚本**: 如果需要数据库结构变更，需要编写迁移脚本
3. **权限设置**: 确保数据目录有正确的读写权限

## 数据迁移

如果需要更新数据库结构：

1. 编写数据库迁移脚本
2. 在部署时检查数据库版本
3. 自动执行迁移（如果版本不匹配）
4. 确保向后兼容

## 故障恢复

如果部署出现问题：

1. 数据文件未受影响（已持久化）
2. 回滚到上一个版本
3. 数据仍然可用
