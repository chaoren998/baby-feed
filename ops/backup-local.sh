#!/usr/bin/env bash
set -Eeuo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/baby-feed/data/backups}"
CONTAINER_NAME="${CONTAINER_NAME:-baby-feed}"
COS_BUCKET="${COS_BUCKET:-cos://baby-feed-backup-2026-1300015950/baby-feed}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

if [[ ! "$RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]; then
  echo "ERROR: RETENTION_DAYS must be a positive integer." >&2
  exit 1
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
FILE_NAME="baby-feed-${STAMP}.db"
CONTAINER_FILE="/app/data/backups/${FILE_NAME}"
HOST_FILE="$BACKUP_DIR/$FILE_NAME"

mkdir -p "$BACKUP_DIR"
chown 1001:1001 "$BACKUP_DIR"
chmod 750 "$BACKUP_DIR"

echo "===== Backup started: $(date '+%F %T') ====="

RESULT="$(docker exec -u nextjs "$CONTAINER_NAME" \
  node scripts/backup.mjs "$CONTAINER_FILE")"

echo "$RESULT"

if ! grep -q '"ok":true' <<< "$RESULT"; then
  echo "ERROR: database backup failed; existing backups were retained." >&2
  exit 1
fi

if [[ ! -s "$HOST_FILE" ]]; then
  echo "ERROR: backup file is missing or empty: $HOST_FILE" >&2
  exit 1
fi

echo "Local backup verified: $HOST_FILE"
echo "Uploading backup to COS..."
coscli cp "$HOST_FILE" "$COS_BUCKET/"
echo "COS upload succeeded: $COS_BUCKET/$FILE_NAME"

find "$BACKUP_DIR" -maxdepth 1 -type f \
  -name 'baby-feed-*.db' -mtime "+$((RETENTION_DAYS - 1))" -print -delete

echo "===== Backup completed: $(date '+%F %T') ====="
