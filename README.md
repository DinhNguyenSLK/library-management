<div align="center">

# Library Management System ("Quản lý thư viện")

**A full-stack, concurrency-safe library operations platform featuring live-database RBAC, a dynamic business-policy engine, real-time circulation workflows, print-ready forms, and Unicode Excel analytics.**

[![CI](https://github.com/DinhNguyenSLK/library-management/actions/workflows/ci.yml/badge.svg)](https://github.com/DinhNguyenSLK/library-management/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

[Highlights](#engineering-highlights) • [Architecture](#system-architecture) • [UI Showcase](#ui-showcase) • [Features](#feature-modules) • [Quick Start](#quick-start) • [Testing & CI](#testing--quality-assurance) • [Docs](#documentation)

<br />

<img src="assets/screenshots/dashboard-overview.png" alt="Library Management System Dashboard Overview" width="100%" />

</div>

---

## At a Glance

| Metric | Value | Details |
| :--- | :---: | :--- |
| **Dedicated Screens** | **36** | Full SPA routing (`MH01`–`MH36`) with permission-driven vertical navigation |
| **REST API Endpoints** | **70** | Versioned `/api/v1` FastAPI routers with OpenAPI / Swagger documentation |
| **Normalized DB Tables** | **21** | PostgreSQL 16 schema managed via Alembic migrations with `ON DELETE RESTRICT` integrity |
| **Automated Test Suite** | **208** | **105** backend Pytest tests (unit, API, RBAC, concurrency) + **103** frontend Vitest tests |
| **Documents & Exports** | **11 + 2** | 11 `@media print` form templates (`BM1`–`BM10.2`) & 2 styled UTF-8 `.xlsx` reports |

---

## Engineering Highlights

- **Deadlock-Free Transactional Concurrency:** Borrow, return, fine-collection, and renewal transactions acquire row-level locks (`SELECT ... FOR UPDATE`) in deterministic order (`docgia` before `cuonsach` sorted by `MaCuonSach ASC`), use atomic SQL debt updates (`RETURNING TongNo`), and guard against concurrent Last-Admin deletion or demotion.
- **Live-Database Auth & Zero-Lag RBAC:** Passwords are hashed with **Argon2id** (`pwdlib`), sessions are issued via **HttpOnly JWT cookies**, and every protected request validates both account existence (`401`) and group permissions (`403`) directly against PostgreSQL — revoking a role or deleting an account takes effect immediately mid-session.
- **Dynamic Policy Engine with Historical Immutability:** All 8 operational regulations (`thamso`: reader age bounds, card validity months, max publish-year gap, max borrowed books/days, daily overdue fine, compensation multiplier) and 3 master catalogs (`loaidocgia`, `theloai`, `tacgia`) are read dynamically at runtime. Historical slips preserve exact snapshots (`Decimal` `ROUND_HALF_UP`) so future policy edits never distort past records.
- **Field-Level RBAC Data Masking:** Cross-module details — such as active borrower info on book copy inspection and active loans on reader inspection — are conditionally populated on the backend and gated in the UI based on the caller's live permission set.
- **End-to-End Type Safety & CI Enforcement:** Pydantic v2 + SQLAlchemy 2.0 async on the backend, strict TypeScript + Zod + TanStack Query v5 on the frontend, verified automatically via GitHub Actions (`ruff`, `alembic`, idempotent seed, `pytest`, `tsc`, `eslint`, `vitest`, `vite build`).

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend SPA (React 19 + TypeScript + Vite)"]
        UI["36 Dedicated Screens<br/>Tailwind CSS 4 + shadcn/ui"]
        TQ["TanStack Query v5<br/>AuthContext & 401/403 Interceptor"]
        Print["Print Templates (@media print)<br/>BM1 – BM10.2"]
    end

    subgraph Server["Backend API (FastAPI + Python 3.12)"]
        Router["REST Routers (/api/v1)<br/>70 Endpoints + Pydantic v2"]
        Auth["Live-DB Auth & RBAC<br/>HttpOnly JWT + Argon2id"]
        Service["Domain Services<br/>Policy Engine & Decimal Math"]
        Excel["OpenPyXL Builder<br/>UTF-8 Styled .xlsx"]
    end

    subgraph Storage["Database (PostgreSQL 16)"]
        PG["21 Normalized Tables<br/>Row Locks (FOR UPDATE) + Alembic"]
    end

    UI --> TQ
    UI --> Print
    TQ -- "HTTPS / JSON + HttpOnly Cookie" --> Router
    Router --> Auth
    Auth --> Service
    Service --> Excel
    Service -- "SQLAlchemy 2.0 Async (asyncpg)" --> PG
    Auth -- "Live Permission Check" --> PG
```

---

## UI Showcase

<table>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/readers-management.png" alt="Reader Search and Management" />
      <p align="center"><sub><b>Reader Management</b> — Multi-criteria live search, prefix ID parsing (<code>DG</code>), active-loan detail modal, and 1-click actions.</sub></p>
    </td>
    <td width="50%">
      <img src="assets/screenshots/books-catalog.png" alt="Book Catalog and Inventory Search" />
      <p align="center"><sub><b>Book Catalog &amp; Inventory</b> — Co-author filtering without duplicate rows, copy lifecycle badges, and RBAC-gated borrower details.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/circulation-return.png" alt="Book Return, Late Fines, and Loss Handling" />
      <p align="center"><sub><b>Circulation &amp; Return Processing</b> — Partial returns, automatic overdue fine &amp; compensation previews, and slip history reprinting.</sub></p>
    </td>
    <td width="50%">
      <img src="assets/screenshots/reports-analytics.png" alt="Statistical Reports and Excel Export" />
      <p align="center"><sub><b>Statistical Reports</b> — Monthly borrowing share by genre and point-in-time overdue tracking with browser print &amp; <code>.xlsx</code> export.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/settings-parameters.png" alt="Dynamic Regulation Parameters" />
      <p align="center"><sub><b>Dynamic Policy Engine</b> — Adjust 8 live library regulations with forward-only enforcement and historical immutability.</sub></p>
    </td>
    <td width="50%">
      <img src="assets/screenshots/rbac-permissions.png" alt="Role-Based Access Control Matrix" />
      <p align="center"><sub><b>Fine-Grained RBAC</b> — 12 system functions per user group with Admin self-lockout protection and live mid-session revocation.</sub></p>
    </td>
  </tr>
</table>

---

## Feature Modules

| Module | Key Capabilities | Screens |
| :--- | :--- | :--- |
| **Authentication & Dashboard** | HttpOnly JWT login/logout with confirmation, password change, real-time KPI cards, SVG circulation donut chart, and 0-permission isolation | `MH01`–`MH03` |
| **Reader Management** | Reader card creation with end-of-month clamping & duplicate detection, multi-criteria live search, profile editing, card renewal with early-renewal day-loss warning, history reprinting, and `ON DELETE RESTRICT` deletion | `MH04`–`MH08` |
| **Books & Warehouse Intake** | Multi-author book title CRUD with genre-lock after borrowing, multi-edition intake receipts with automatic edition reuse & draft preservation, copy search (`CS`/`MS` prefix), and stock retirement | `MH09`–`MH12` |
| **Circulation & Fine Collection** | Multi-copy borrow slips with eligibility/quota checks, partial returns with auto-calculated late fines, lost/damaged compensation records, partial/full fine receipts, and full slip history dialogs | `MH13`–`MH16` |
| **Statistical Reports** | Monthly borrows by genre (including 0-borrow genres) and point-in-time historical overdue books report (with web copy IDs) + styled UTF-8 `.xlsx` export & print layouts | `MH17`–`MH18` |
| **Policies, Catalogs & RBAC** | Live configuration of 8 regulation parameters, full CRUD for Reader Types, Genres, and 100+ seeded Authors, Staff Accounts with password reset & self-edit sync, and Custom User Groups with 12-permission matrix | `MH19`–`MH36` |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS 4, shadcn/ui (Radix UI), React Router v7, TanStack Query v5, React Hook Form, Zod, Lucide Icons |
| **Backend** | Python 3.12+, FastAPI, SQLAlchemy 2.0 (async), `asyncpg`, Alembic, Pydantic v2, `pwdlib` (Argon2id), `PyJWT`, `openpyxl` |
| **Database** | PostgreSQL 16 (`UTF-8`, `Asia/Ho_Chi_Minh`) |
| **Testing & Lint** | Pytest, `pytest-asyncio`, `httpx`, Ruff, Vitest, React Testing Library, ESLint |
| **DevOps & CI** | Docker, Docker Compose (DB-only & full-stack profiles), GitHub Actions |

---

## Quick Start

### Prerequisites

- **Docker Desktop** (for PostgreSQL 16 or full-stack execution)
- **Python 3.12+** and **Node.js 20+** *(only required for local non-Docker development)*

### Option A: Full-Stack Docker Compose (Fastest)

```bash
# 1. Clone and create environment file
git clone https://github.com/DinhNguyenSLK/library-management.git
cd library-management
cp .env.example .env

# 2. Build and start PostgreSQL, FastAPI backend, and React frontend
docker compose --profile full up -d --build

# 3. Apply database migrations and seed initial catalogs, regulations & admin account
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.db.seed
```

### Option B: Local Development (PostgreSQL in Docker)

```bash
# 1. Start PostgreSQL 16
cp .env.example .env
docker compose up -d db

# 2. Set up & run Backend (terminal 1)
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# 3. Set up & run Frontend (terminal 2)
cd frontend
npm install
npm run dev
```

### Access Points

- **Web Application:** [http://localhost:5173](http://localhost:5173)
- **Interactive API Docs (Swagger UI):** [http://localhost:8000/docs](http://localhost:8000/docs)
- **Seeded Data:** Running `python -m app.db.seed` idempotently initializes 8 regulation parameters (`thamso`), default reader types (`"X"`, `"Y"`), genres (`"A"`, `"B"`, `"C"`), 100 Vietnamese & international authors, 2 system groups (`"Quản trị viên"`, `"Thủ thư"`), 12 system functions (`chucnang`), and the initial administrator account configured in `.env`.

---

## Testing & Quality Assurance

Every push and pull request runs both backend and frontend pipelines automatically via [`.github/workflows/ci.yml`](.github/workflows/ci.yml) against a live PostgreSQL 16 service container.

### Backend (`105` Pytest tests + Ruff)

```bash
cd backend
ruff check .
pytest -v
```

Covers deterministic domain math, schema/seed idempotency, REST API validation, live RBAC enforcement, Excel workbook integrity, and PostgreSQL row-level concurrency stress tests.

### Frontend (`103` Vitest tests + TypeScript + ESLint + Build)

```bash
cd frontend
npm run typecheck
npm run lint
npm run test
npm run build
```

Covers unit formatters/validators, reusable UI components (`Label`, `Toaster`), feature workflows across all modules, and full 36-screen / 11-print-form parity checks.

---

## Repository Structure

```text
library_management/
├── .github/workflows/      # Automated CI pipeline (PostgreSQL 16 + Backend + Frontend)
├── assets/screenshots/     # Curated UI screenshots for documentation & portfolio showcase
├── backend/
│   ├── alembic/versions/   # Database schema migrations (21 tables + case-insensitive indexes)
│   ├── app/
│   │   ├── api/v1/         # Thin FastAPI routers (70 endpoints)
│   │   ├── core/           # Security (Argon2id/JWT), RBAC guards, constants, error handlers
│   │   ├── db/             # Async session factory & idempotent database seeder
│   │   ├── models/         # SQLAlchemy 2.0 ORM models mapped to Chapter 4 schema
│   │   ├── schemas/        # Pydantic v2 request/response DTOs
│   │   └── services/       # Domain rules, concurrency locks, and OpenPyXL report builders
│   └── tests/              # 105 Pytest tests (unit, API, RBAC, concurrency)
├── frontend/
│   ├── src/
│   │   ├── app/            # Router (36 routes) & global providers (QueryClient, Auth, Toaster)
│   │   ├── components/     # Design-system UI primitives, AppShell, PrintSheet
│   │   ├── constants/      # Centralized Vietnamese UI strings & permission IDs
│   │   ├── features/       # Feature-sliced modules (auth, dashboard, readers, books, circulation, reports, settings, admin)
│   │   └── lib/            # API client (401/403 interceptors), VN formatters, validators, toast store
│   └── tests/              # 103 Vitest tests (components, libs, feature workflows, 36-screen parity)
├── docs/                   # Technical architecture, DB schema, API spec, business rules & design specs
├── docker-compose.yml      # PostgreSQL 16 & full-stack containerized stack
└── .env.example            # Environment variable template
```

---

## Documentation

Full technical and product specifications are indexed in [docs/README.md](docs/README.md):

- [Project Overview & Roadmap](docs/01-overview/project-overview.md)
- [System Architecture & Concurrency Design](docs/02-technical/ARCHITECTURE.md)
- [21-Table Database Schema & Seed Specification](docs/02-technical/database-schema.md)
- [REST API Specification (`/api/v1`)](docs/02-technical/api-spec.md)
- [Business Rules, Formulas & Domain Workflows](docs/03-product/business-rules.md)
- [Local Development, Backup & Ops Runbook](docs/04-ops/local-dev-and-ops.md)
- [Design System & UI Standards](docs/06-design/DESIGN_SYSTEM.md)

---

## Context & Engineering Notes

- Originally designed around the Vietnamese library operations specification for **Software Engineering (`SE104.R11`)** at the **University of Information Technology (UIT — VNUHCM)**, and engineered end-to-end with production-grade concurrency controls, live-DB RBAC, responsive UI ergonomics, and CI-verified test coverage.
- **Language Convention:** All source code, technical documentation, and commit messages are written in English, while end-user UI copy and domain literals follow Vietnamese library standards (`dd/MM/yyyy` dates, dot-separated VND currency `"đồng"`, UTF-8 Unicode `.xlsx` reports).
