# 服务器备份脚本

`backup-local.sh` 在运行 Baby Feed 的服务器上调用应用自带的 SQLite 备份功能，将数据库备份写入本地目录，上传到腾讯云 COS，并在两处备份都成功后清理超过保留期的本地备份。

脚本依赖 Bash、Docker、`coscli`，以及服务器上已配置的 COS 凭据。仓库不保存 COS 密钥。

可通过环境变量覆盖部署参数：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `BACKUP_DIR` | `/opt/baby-feed/data/backups` | 服务器本地备份目录 |
| `CONTAINER_NAME` | `baby-feed` | Docker 容器名称 |
| `COS_BUCKET` | `cos://baby-feed-backup-2026-1300015950/baby-feed` | COS 目标前缀 |
| `RETENTION_DAYS` | `7` | 本地备份保留天数，必须为正整数 |

定时任务应以有权限管理容器和备份目录的账号运行。首次接入仓库中的脚本前，先核对服务器当前脚本、定时任务、变量值和备份保留规则，再安排切换。
