# Backup & Restore Runbook — Sadeed (`سَديد`)

All application data (users, hashed sessions, templates, generated letters, vehicles, reference staff, per-user memory, history, and private staff supplements) is stored in a single SQLite database in WAL mode (`SQLITE_DB_PATH`, default `./data/app.sqlite`).

> **Important:** Restore is strictly **manual**. The server never auto-restores or overwrites the live database on startup.

## Automatic Daily Backups

- Triggered on server startup and every 24 hours by `server/dbBackup.ts` (`runDailySqliteBackup`).
- Uses `node:sqlite` online `backup()` into a temporary file, atomically renames to `backups/app-YYYY-MM-DD.sqlite` (`0600`), and deletes backups older than the newest **14** daily copies.
- Override backup directory with `SQLITE_BACKUP_DIR` (must stay inside the app working directory).

## Manual Backup

You can take a consistent backup at any time while the app is stopped (or using SQLite's online `.backup` command):

```bash
# Option A: server stopped (recommended before upgrades)
cp -p data/app.sqlite "backups/app-manual-$(date +%Y-%m-%d_%H%M).sqlite"
chmod 600 "backups/app-manual-"*.sqlite

# Option B: hot backup using sqlite3 CLI (if installed)
sqlite3 data/app.sqlite ".backup 'backups/app-manual-$(date +%Y-%m-%d_%H%M).sqlite'"
```

Also back up `server/data/staff-directory.txt` (permissions `0600`) whenever staff records change.

## Manual Restore Procedure (Stop → Copy → Start)

1. **Stop the Node.js server completely** so no process holds `app.sqlite`, `-wal`, or `-shm` open.
2. **Preserve the current database before replacing it:**
   ```bash
   cp -p data/app.sqlite "backups/pre-restore-$(date +%Y-%m-%d_%H%M).sqlite"
   ```
   (Also copy `data/app.sqlite-wal` and `data/app.sqlite-shm` if present.)
3. **Remove stale WAL/SHM sidecar files** so SQLite does not replay old transactions onto the restored snapshot:
   ```bash
   rm -f data/app.sqlite-wal data/app.sqlite-shm
   ```
4. **Copy the chosen backup over `SQLITE_DB_PATH`:**
   ```bash
   cp -p backups/app-YYYY-MM-DD.sqlite data/app.sqlite
   chmod 600 data/app.sqlite
   ```
5. **Verify integrity before restarting** (optional if `sqlite3` CLI is available):
   ```bash
   sqlite3 data/app.sqlite "PRAGMA integrity_check;"
   ```
   Expected output: `ok`.
6. **Start the server:**
   ```bash
   NODE_ENV=production npm start
   ```
7. **Smoke-check:**
   - `GET /api/health` returns `{ ok: true, ... }`.
   - Log in with an existing account and confirm templates, generated letters, vehicles, and staff records appear as expected.
   - Note: existing in-memory browser sessions will need to log in again after restart/restore.
