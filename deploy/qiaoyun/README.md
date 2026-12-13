# 与投资云同机部署（data.fdtennis.cn）

目标服务器已运行投资云（AIVestor）。本方案**只新增、不修改**投资云的任何东西。

| 资源 | 投资云（不动） | 本系统（新增） |
|---|---|---|
| 目录 | /opt/aivestor、/opt/aivestor-src | /opt/qiaoyun（部署）、/opt/qiaoyun-src（源码，供系统管理员链路） |
| 端口 | 127.0.0.1:3001 | 127.0.0.1:3002 |
| 数据库 | 库 oa | 库 qiaoyun，独立角色 qiaoyun（不是超级用户，连不了 oa） |
| PM2 | aivestor | qiaoyun（--max-old-space-size=512，超 700M 自动重启） |
| Nginx | sites-available/aivestor | sites-available/qiaoyun（server_name data.fdtennis.cn） |
| 证书 | aivestor.fdtennis.cn | data.fdtennis.cn（certbot 只改本站点 server 块） |
| 备份 | /usr/local/bin/aivestor-backup.sh | /usr/local/bin/qiaoyun-backup.sh，03:40 执行，落 /var/backups/qiaoyun |

会触及共享组件的只有两处：
1. 在同一个 PostgreSQL 实例里 `CREATE ROLE` / `CREATE DATABASE`（不重启数据库，不碰 oa）。
2. `nginx -t` 通过后 `systemctl reload nginx`（平滑重载，不断开投资云连接；`-t` 不通过则不重载并删掉新站点文件）。

## 步骤

```bash
# 0. 前置：DNS 已加 A 记录 data.fdtennis.cn → 服务器公网 IP
# 1. 只读预检（不改任何东西）
bash deploy/qiaoyun/preflight.sh
# 2. 安装（幂等，可重复执行）
bash deploy/qiaoyun/install.sh
# 3. 证书（DNS 生效后）
certbot --nginx -d data.fdtennis.cn --non-interactive --agree-tos --redirect -m <邮箱>
```

升级：`bash deploy/qiaoyun/install.sh`（拉最新 main → 依赖 → 迁移 → `pm2 reload qiaoyun`）。

关键环境变量（`/opt/qiaoyun/.env`，600 权限，口令在服务器生成，不进仓库）：`AIVESTOR_SRC_DIR=/opt/qiaoyun-src`、`AIVESTOR_APP_DIR=/opt/qiaoyun`、`AIVESTOR_PM2_NAME=qiaoyun`。这三项必须设置，否则系统管理员发布链路会默认指向投资云的目录和进程。

## Agent 引擎（基模 + Harness）移植

`bash /opt/qiaoyun/deploy/qiaoyun/port-ai.sh`：只读投资云的数据库与 DSH 配置，把基模与 Harness 连接复制到乔天平台。

- 密钥用投资云的 `OA_TOOL_SECRET` 解密、用乔天自己的 `OA_TOOL_SECRET`（首次运行时随机生成，写入 `/opt/qiaoyun/.env`）重新加密，不出现在仓库和日志里。
- Harness 用独立的 DSH_HOME（`/opt/dsh-home-qiaoyun`，从投资云复制后改写路径与端口）、独立工作区 `/opt/qiaoyun`、独立令牌文件 `AIVESTOR_TOKEN_FILE=/opt/qiaoyun/data/dsh-token`，两套系统并发调用互不覆盖身份。
- 技能文件 `.dsh/skills/aivestor-oa/SKILL.md` 已改为乔天平台口径，CLI 新增 `qy:workbench / qy:projects / qy:contracts / qy:metrics`。
- 脚本末尾用 `scripts/qy-ai-smoke.mjs` 真实调用一次并打印结果。
