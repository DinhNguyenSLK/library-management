# Library Management System ("Quản lý thư viện")

A three-tier web application for small-scale counter library operations, built for the Introduction to Software Engineering ("Nhập môn Công nghệ Phần mềm") course project — **Class `SE104.R11`, Group 15**, University of Information Technology (UIT — VNUHCM).

> **Conventions:** All source code and developer documentation are written in English; exact Vietnamese UI labels, domain terms, enum values, and form names from the project specification appear inside double quotes (`"..."`). PostgreSQL tables and columns strictly preserve the 21-table Chapter 4 logical design.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend (`frontend/`)** | React 19, TypeScript, Vite 6, Tailwind CSS 4, shadcn/ui (Radix UI), React Router v7, TanStack Query v5, React Hook Form, Zod, Vitest, Testing Library |
| **Backend (`backend/`)** | Python 3.12+, FastAPI, SQLAlchemy 2.0 (async), `asyncpg`, Alembic, Pydantic v2, `pwdlib` (Argon2id), `PyJWT`, `openpyxl`, Ruff, Pytest |
| **Database** | PostgreSQL 16 (`Asia/Ho_Chi_Minh`, UTF-8) via Docker Compose |

---

## Core Architectural Principles

- **Exact 21-Table Schema (Chapter 4):** `loaidocgia`, `docgia`, `phieugiahan`, `theloai`, `tacgia`, `dausach`, `cttacgia`, `phieunhap`, `sach`, `ctphieunhap`, `cuonsach`, `phieumuon`, `ctmuon`, `phieutra`, `phieuthu`, `phieuxuly`, `thamso`, `nhomnguoidung`, `chucnang`, `phanquyen`, `taikhoan`. Hard deletes only (`ON DELETE RESTRICT`, with `ON DELETE CASCADE` solely on `phanquyen.manhom`).
- **Dynamic Policy Engine ("QĐ11"):** All 8 regulation parameters (`thamso`) and master catalogs (`loaidocgia`, `theloai`, `tacgia`) live in PostgreSQL. Policy updates apply strictly to future transactions and never retroactively alter historical slips.
- **Live-DB Auth & RBAC ("QĐ12"):** HttpOnly JWT session cookie (`library_access_token`) validated against live `taikhoan` and `phanquyen` tables on every protected request (`401` on deleted/expired sessions, `403` on revoked permissions).
- **Deadlock-Free Concurrency:** Explicit transactional row locking (`FOR UPDATE`), deterministic lock ordering, conditional updates, atomic SQL debt arithmetic, and concurrent Last-Admin protection.
- **36 Dedicated Routes (`MH01`–`MH36`):** 1-to-1 route parity with Chapter 5, Vietnamese UI matching forms `BM1`–`BM12`, `dd/MM/yyyy` dates, dot-separated VND (`"đồng"`), browser print layouts (`@media print`), and UTF-8 Unicode `.xlsx` reports.

---

## Implementation Roadmap & Status

| Phase | Scope | Screens | Status |
| :---: | :--- | :--- | :--- |
| **1** | Foundation, 21-table DB migration, idempotent seed, Auth, Dashboard & Shell | `MH01`–`MH03` | Completed |
| **2** | Dynamic Regulations (8 params), Master Catalogs (Reader Types, Genres, Authors) & Accounts/RBAC | `MH19`–`MH36` | Completed |
| **3** | Reader Management (Create, Renew, Search, Edit, Delete) | `MH04`–`MH08` | Planned |
| **4** | Book Management, Intake Receipts & Stock Retirement | `MH09`–`MH12` | Planned |
| **5** | Circulation (Borrow, Return, Lost/Damaged BM9, Fine Collection) | `MH13`–`MH16` | Planned |
| **6** | Statistical Reports (`BM10.1`, `BM10.2`) with Print & `.xlsx` Unicode Export | `MH17`–`MH18` | Planned |
| **7** | End-to-End Concurrency Stress & Full 36-Screen Report Parity Audit | `MH01`–`MH36` | Planned |

---

## Repository Layout

```text
library_management/
├── backend/                # FastAPI application, SQLAlchemy models, Alembic migrations, seed & pytest suite
│   ├── alembic/            # Database migrations (0001_initial_schema.py)
│   ├── app/                # api/v1/, core/, db/, models/, schemas/, services/
│   └── tests/              # Unit, API integration, RBAC & PostgreSQL concurrency tests
├── frontend/               # React + TypeScript + Vite SPA
│   └── src/                # app/, components/, constants/, features/, lib/
├── docs/                   # Authoritative architecture, schema, API, business-rule & UI specs
├── docker-compose.yml      # PostgreSQL 16 (+ optional full-stack Docker profile)
└── .env.example            # Environment variable template
```

---

## Quick Start

### 1. Prerequisites
- Docker Desktop (for PostgreSQL 16)
- Python 3.12+
- Node.js 20+

### 2. Configure Environment Variables
```powershell
Copy-Item .env.example .env
```
Review `.env` and update `POSTGRES_PASSWORD`, `JWT_SECRET_KEY`, and `DEFAULT_ADMIN_PASSWORD` as needed.

### 3. Start PostgreSQL
```powershell
docker compose up -d db
docker compose ps
```

### 4. Run Backend Migrations, Seed & Dev Server
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

> The idempotent seed script initializes 8 `thamso` parameters, 2 reader types (`"X"`, `"Y"`), 3 genres (`"A"`, `"B"`, `"C"`), 100 authors, 2 system groups (`"Quản trị viên"`, `"Thủ thư"`), 12 `chucnang` entries, default `phanquyen` grants, and the default Admin account from `.env`.

### 5. Run Frontend Dev Server
```powershell
cd frontend
npm install
npm run dev
```

- **Web Application:** http://localhost:5173
- **FastAPI Interactive Docs (Swagger UI):** http://localhost:8000/docs

### Optional: Full-Stack Docker Compose
```powershell
docker compose --profile full up --build
```

---

## Verification & Testing

### Backend
```powershell
cd backend
ruff check .
pytest
```

### Frontend
```powershell
cd frontend
npm run typecheck
npm run lint
npm run test
npm run build
```

---

## Documentation

Browse the full specification index in [docs/README.md](docs/README.md):
- [Project Overview & Roadmap](docs/01-overview/project-overview.md)
- [System Architecture & Concurrency](docs/02-technical/ARCHITECTURE.md)
- [Database Schema & Seed Specification](docs/02-technical/database-schema.md)
- [REST API Specification (`/api/v1`)](docs/02-technical/api-spec.md)
- [Business Rules, Formulas (2.1)–(2.13) & Workflows](docs/03-product/business-rules.md)
- [Local Development, Backup & Ops Runbook](docs/04-ops/local-dev-and-ops.md)
- [Design System & Global UI Standards](docs/06-design/DESIGN_SYSTEM.md)
- [Feature Verification Checklist](docs/05-templates/feature-verification-checklist.md)
