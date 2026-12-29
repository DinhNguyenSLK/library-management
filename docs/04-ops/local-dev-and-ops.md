# Local Development & Operations Runbook

## 1. Prerequisites
- Docker Desktop (for PostgreSQL 16 via `docker-compose.yml`)
- Python 3.12+ (with `uv` or `venv` + `pip`)
- Node.js 20+ (with `npm` or `pnpm`)
- PostgreSQL client utilities (`pg_dump`, `pg_restore`, `psql`) or execution via `docker compose exec db`

## 2. Initial Setup

### 2.1 Environment Variables
Copy `.env.example` to `.env` at the repository root and update secrets for local/production use:
```powershell
Copy-Item .env.example .env
```
Key variables:
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`
- `DATABASE_URL` (`postgresql+asyncpg://...`)
- `JWT_SECRET_KEY`, `JWT_ALGORITHM=HS256`, `JWT_EXPIRE_MINUTES=480`
- `COOKIE_NAME=library_access_token`, `COOKIE_SECURE=false` (set `true` behind HTTPS in production), `COOKIE_SAMESITE=lax`
- `APP_TIMEZONE=Asia/Ho_Chi_Minh`
- `CORS_ORIGINS=http://localhost:5173`
- `DEFAULT_ADMIN_USERNAME`, `DEFAULT_ADMIN_PASSWORD`, `DEFAULT_ADMIN_FULL_NAME`
- `VITE_API_BASE_URL=http://localhost:8000/api/v1`

### 2.2 Start PostgreSQL
```powershell
docker compose up -d db
docker compose ps
```
Wait until `db` reports `healthy`.

### 2.3 Backend Setup, Migrations & Seed
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
- The seed script (`python -m app.db.seed`) MUST be **idempotent** (`ON CONFLICT DO NOTHING` / check-before-insert):
  - Inserts 8 `thamso` rows (Table 4.23)
  - Inserts 2 `loaidocgia` rows (`"X"`, `"Y"`)
  - Inserts 3 `theloai` rows (`"A"`, `"B"`, `"C"`)
  - Inserts 100 `tacgia` rows (per "QĐ4" / MH26)
  - Inserts 2 `nhomnguoidung` rows (`"Quản trị viên"`, `"Thủ thư"`)
  - Inserts 12 `chucnang` rows (YC1–YC12) and default `phanquyen` grants
  - Inserts 1 default Admin account in `taikhoan` from `DEFAULT_ADMIN_*` env vars (if not already present)
- Optional demo dataset (`python -m app.db.seed_demo`):
  - Populates 25 readers, 5 card renewals, 26 book titles, 6 intake receipts (104 physical copies), 18 borrow slips, 12 return slips, 4 loss/damage records, 5 fine receipts, custom RBAC groups, and demo staff accounts.
  - Pass `--reset` (`python -m app.db.seed_demo --reset`) to truncate all 21 tables, restore base regulations/catalogs, and re-seed fresh demo data before a presentation.

### 2.4 Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```
Access the web app at `http://localhost:5173` and FastAPI Swagger UI at `http://localhost:8000/docs`.

## 3. Verification Commands

| Layer | Command | Purpose |
| :--- | :--- | :--- |
| Backend lint & format | `cd backend; ruff check .; ruff format --check .` | Style & static lint |
| Backend tests | `cd backend; pytest` | Unit, API, RBAC, and concurrency tests |
| Frontend typecheck | `cd frontend; npm run typecheck` | TypeScript strict check |
| Frontend lint | `cd frontend; npm run lint` | ESLint check |
| Frontend build | `cd frontend; npm run build` | Production Vite bundle verification |

## 4. Database Backup & Restore Runbook (Table 2.21 Item 5)

Backups use PostgreSQL custom dump format (`.dump`) to preserve UTF-8 Vietnamese data, sequences, and constraints. Store ad-hoc dumps inside `tmp/` (gitignored) or an external backup volume — never commit dumps to git.

### 4.1 Create Backup
```powershell
$timestamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
New-Item -ItemType Directory -Force -Path tmp | Out-Null
docker compose exec -T db pg_dump -U $env:POSTGRES_USER -d $env:POSTGRES_DB -Fc > "tmp/$timestamp-library-backup.dump"
```

### 4.2 Restore Backup
```powershell
Get-Content "tmp/<backup-file>.dump" -Encoding Byte -Raw | docker compose exec -T db pg_restore -U $env:POSTGRES_USER -d $env:POSTGRES_DB --clean --if-exists --no-owner
```
After restore, verify sequences and row counts:
```powershell
docker compose exec db psql -U $env:POSTGRES_USER -d $env:POSTGRES_DB -c "\dt"
```

## 5. Optional Agent Hooks (`.agents/hooks.json`)
`.agents/hooks.json` ships with quality-check hook templates (`backend-lint`, `frontend-typecheck`) set to `"enabled": false` so they do not fail before `backend/` and `frontend/` are scaffolded. Once both directories and their toolchains are installed, toggle `"enabled": true` on the desired hooks.
