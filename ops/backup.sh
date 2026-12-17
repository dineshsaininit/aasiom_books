#!/bin/sh
set -eu
umask 077
: "${BOOKS_BACKUP_DIR:?Set a private absolute backup directory outside the repository}"
case "$BOOKS_BACKUP_DIR" in /*) ;; *) exit 2 ;; esac
mkdir -p "$BOOKS_BACKUP_DIR"
file="$BOOKS_BACKUP_DIR/ledger-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
docker compose -f compose.release.yml exec -T db pg_dump -U books -Fc books > "$file.partial"
docker compose -f compose.release.yml exec -T db pg_restore --list < "$file.partial" > /dev/null
mv "$file.partial" "$file"
sha256sum "$file" > "$file.sha256"
printf '%s\n' "$file"
