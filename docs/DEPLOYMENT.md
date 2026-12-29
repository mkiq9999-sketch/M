# Deployment & Runtime Guide — Sadeed (`سَديد`)

## Requirements

- **Node.js** 22+ (required for built-in `node:sqlite` `DatabaseSync` and `backup()`).
- **npm** (use `npm ci` without `--legacy-peer-deps`).
- External CLI tools required **only** for `POST /api/outgoing/analyze` (PDF rasterization and image preprocessing for local Arabic OCR):
  - **ImageMagick** (`convert`)
  - **Ghostscript** (`gs`)

If `convert` or `gs` is missing, the application and UI continue to render normally, and `POST /api/outgoing/analyze` returns HTTP `503` with an Arabic message naming the missing tool(s).

### Installing ImageMagick & Ghostscript

#### Linux (Debian / Ubuntu)
```bash
sudo apt-get update
sudo apt-get install -y imagemagick ghostscript
convert --version
gs --version
```

#### Linux (Alpine)
```bash
apk add --no-cache imagemagick ghostscript
```

#### Linux (RHEL / Fedora)
```bash
sudo dnf install -y ImageMagick ghostscript
```

#### Windows
Using `winget`:
```powershell
winget install --id ImageMagick.ImageMagick -e
winget install --id ArtifexSoftware.Ghostscript -e
```
Or using Chocolatey:
```powershell
choco install imagemagick ghostscript -y
```
After installation, ensure `convert` and `gs` (or a `gs.exe` shim on `PATH`) are accessible from the Node.js process environment and restart the shell/service. Verify with:
```powershell
convert --version
gs --version
```

## Required & Optional Environment Variables

Set these in the server environment (never commit `.env` or secrets):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes (for AI letter drafting) | — | Server-side Gemini API key (never exposed to browser) |
| `OWNER_INITIAL_PASSWORD` | First run only | — | Enables `POST /api/auth/setup-owner` / seeds initial owner (min 12 chars); cleared from `process.env` after seeding |
| `OWNER_USERNAME` | Optional | `owner` | Initial owner username when bootstrapping from env |
| `SQLITE_DB_PATH` | Recommended in prod | `./data/app.sqlite` | Path to SQLite DB (must be inside app working directory and backed by a **persistent volume**) |
| `SQLITE_BACKUP_DIR` | Optional | `./backups` | Directory for automatic daily backups (keeps 14 copies) |
| `TRUST_PROXY` | If behind reverse proxy | `0` | Non-negative integer hop count (`1` behind single proxy/Cloud Run) |
| `PORT` | Optional | `3000` | HTTP port |
| `NODE_ENV` | Production | — | Set to `production` to serve `dist/` and enable HSTS |

## Persistent Volume Configuration (`SQLITE_DB_PATH`)

SQLite stores all users, hashed sessions, templates, generated letters, vehicles, reference staff, per-user memory, and history on disk.

- Mount a persistent volume at the workspace's `data/` directory (and optionally `backups/`).
- Set `SQLITE_DB_PATH` to a path inside that mounted volume (note: `resolveSafeDataPath` confines paths inside `process.cwd()`, e.g., `/app/data/app.sqlite` when `cwd` is `/app`).
- Ensure directory permissions are restricted (`0700`) and DB/backup files are `0600`.
- **Never** run production with an ephemeral container filesystem if you expect data to survive redeploys.

### Post-Redeploy Persistence Verification

After every redeploy, run this quick checklist:
1. `GET /api/health` returns HTTP `200` with `{ "ok": true, ... }`.
2. `GET /api/auth/status` returns `hasOwner: true` (and `ownerSetupAvailable: false`).
3. Confirm `POST /api/auth/setup-owner` returns HTTP `404`.
4. Confirm a protected endpoint (e.g., `GET /api/book-templates`) returns HTTP `401` without a Bearer token.
5. Sign in with an existing account (remember: Bearer tokens live **in memory** only, not in `localStorage`) and verify previously saved templates, letters, and vehicles are still present.
6. Confirm the latest `backups/app-YYYY-MM-DD.sqlite` file exists on disk.

## Local Run & Production Build Commands

```bash
# Clean install
npm ci

# Typecheck & lint
npm run lint
npx tsc --noEmit --noUnusedLocals

# Regression & security tests
npm test

# Production build
NODE_ENV=production npm run build

# Start production server
NODE_ENV=production npm start
```
