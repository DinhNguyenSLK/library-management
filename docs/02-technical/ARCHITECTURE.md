# System Architecture

## 1. Architectural Pattern (Chapter 3)

The Library Management System ("Quản lý thư viện") follows a strict **3-tier web architecture** where each tier communicates only with its adjacent tier:

```mermaid
flowchart TB
  subgraph Presentation["Presentation Tier (Browser — Chrome / Firefox)"]
    UI["React 19 + TypeScript SPA (Vite + Tailwind + shadcn/ui)"]
    Router["React Router (36 Dedicated Routes MH01-MH36)"]
    Query["TanStack Query + Global 401/403 Interceptor"]
    Print["Browser Print Engine (@media print for BM1-BM10.2)"]
  end

  subgraph Business["Business Tier (FastAPI Application Server)"]
    API["FastAPI REST Routers (/api/v1/*, JSON & .xlsx)"]
    Auth["Auth & Live-DB RBAC Dependencies (HttpOnly JWT Cookie)"]
    Services["Domain Services (Validation, Formulas 2.1-2.13, Transactions)"]
    Export["Excel Generator (openpyxl UTF-8 Vietnamese)"]
  end

  subgraph Data["Data Tier (PostgreSQL 16)"]
    ORM["SQLAlchemy 2.0 Async + asyncpg + Alembic"]
    DB[("PostgreSQL 16 (21 Chapter-4 Tables, Constraints, Partial Indexes)")]
  end

  UI --> Router
  UI --> Query
  UI --> Print
  Query -- "HTTP/JSON + HttpOnly Cookie" --> API
  API --> Auth
  Auth --> Services
  Services --> Export
  Services --> ORM
  Auth --> ORM
  ORM --> DB
```

## 2. Technology Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Frontend Core** | React 19 + TypeScript + Vite | Matches Chapter 3; fast builds and strict compile-time typing |
| **Styling & UI** | Tailwind CSS + shadcn/ui + Lucide icons | Clean accessible components mapped to Chapter 5 control types |
| **Routing & State** | React Router v7 + TanStack Query v5 | Strict 36-route mapping (`MH01`–`MH36`) + deterministic server-state caching |
| **Form Validation** | React Hook Form + Zod | Fast preliminary client validation mirroring server schemas |
| **Backend Core** | Python 3.12+ + FastAPI + Uvicorn | Matches Chapter 3; async REST JSON API with OpenAPI docs |
| **ORM & Migrations** | SQLAlchemy 2.0 (async) + `asyncpg` + Alembic | Full transactional control (`FOR UPDATE`, `RETURNING`, `ON CONFLICT`) |
| **Schemas & Settings** | Pydantic v2 + `pydantic-settings` | Strict input coercion, date/decimal validation, `.env` configuration |
| **Security & Hashing** | `pwdlib` (Argon2id) + `PyJWT` | Salted one-way password hashing ("QĐ12") + signed HttpOnly JWT cookie |
| **Excel Export** | `openpyxl` | Generates `.xlsx` files for BM10.1 & BM10.2 with full Vietnamese Unicode |
| **Database** | PostgreSQL 16 | Matches Chapter 3 & 4; `NUMERIC(12,0)`, `ON DELETE RESTRICT`, partial unique indexes |
| **Testing & Lint** | `pytest` + `pytest-asyncio` + `httpx` + `ruff` / Vitest + ESLint | Automated API, RBAC, formula, and concurrency race-condition tests |

## 3. Repository Layout

```text
library_management/
├── AGENTS.md                         # Root instructions for AI agents
├── docker-compose.yml                # PostgreSQL 16 (+ optional full-stack services)
├── .env.example                      # Safe environment template
├── .gitignore
├── .agents/                          # Agent rules, skills, and hooks
├── docs/                             # Complete project documentation (this suite)
├── backend/
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── alembic/versions/             # Versioned PostgreSQL migrations
│   ├── app/
│   │   ├── main.py                   # FastAPI app, CORS, exception handlers
│   │   ├── core/                     # config.py, constants.py, errors.py, security.py, text_utils.py, timezone.py
│   │   ├── db/                       # base.py, errors.py, seed.py, session.py
│   │   ├── models/                   # SQLAlchemy models mapped to exact Chapter 4 tables
│   │   ├── schemas/                  # base.py + Pydantic v2 request/response DTOs
│   │   ├── api/
│   │   │   ├── deps.py               # Auth cookie parser + live-DB RBAC guards
│   │   │   └── v1/                   # Thin routers (auth, dashboard, readers, books, ...)
│   │   └── services/                 # All business rules, formulas, locking transactions, xlsx
│   └── tests/                        # Unit, API, RBAC, and concurrency tests
└── frontend/
    ├── package.json
    ├── vite.config.ts
    ├── vitest.config.ts
    ├── tests/                        # Centralized Vitest unit & UI test suite
    └── src/
        ├── app/                      # router.tsx (36 MH routes), providers.tsx
        ├── lib/                      # api-client.ts (401/403 handler), formatters.ts, validators.ts
        ├── constants/                # ui-strings.ts (centralized Vietnamese labels/messages)
        ├── components/               # Shared layout shell (MH02 nav), shadcn/ui, print wrappers
        └── features/                 # auth, dashboard, readers, books, circulation, reports, admin
```

## 4. Authentication & Live-DB RBAC Architecture

Chapter 5 mandates that:
- If an account is deleted or its session expires, **any** subsequent API call MUST immediately return HTTP `401 Unauthorized` (frontend clears local session state and redirects to MH01 with `"Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"`).
- If a user's group permission is revoked while logged in, **any** subsequent call to that feature MUST immediately return HTTP `403 Forbidden` (frontend redirects to MH02, displays a red permission alert, and refreshes the navigation menu via `GET /api/v1/auth/me`).

### Implementation Design
1. **Cookie Issuance (`POST /api/v1/auth/login`):**
   - Verifies `TenDangNhap` and `MatKhau` against `taikhoan.MatKhauBam` (Argon2id with random salt).
   - Signs a compact JWT containing `sub` (`TenDangNhap`), `iat`, and `exp`.
   - Sets an `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie (`library_access_token`) with `Path=/`.
   - Frontend uses `credentials: "include"` on all API calls; JWT never touches `localStorage` or JS-readable cookies (XSS protection).
2. **Per-Request Live DB Verification (`get_current_user` dependency):**
   - Decodes and verifies JWT signature + expiry. Missing/invalid/expired token -> HTTP `401`.
   - Queries `taikhoan` joined with `nhomnguoidung` and `phanquyen` by `TenDangNhap`.
   - If the account no longer exists in `taikhoan` -> HTTP `401` (and clears cookie).
   - Populates `CurrentUser(username, full_name, group_id, group_name, permissions: set[int])`.
3. **Permission Guard Dependencies (`require_permissions(*ids)` / `require_any_permission(*ids)`):**
   - Checks `required.issubset(user.permissions)` (or non-empty intersection for shared lookup routes).
   - Missing permission -> HTTP `403` with Vietnamese error detail `"Bạn không có quyền thực hiện chức năng này"`.
   - With at most 4 concurrent users, one indexed PK lookup per request adds `< 1 ms` latency while providing instant revocation consistency.

## 5. Concurrency & Deadlock-Prevention Protocol

All multi-step mutations execute inside a single PostgreSQL transaction (`async with db.begin():`).

### Strict Lock Ordering Invariant
To prevent circular deadlocks between concurrent transactions (e.g., simultaneous borrow + return, or two overlapping borrows):
1. **Always lock `docgia` FIRST** (`SELECT ... FROM docgia WHERE MaDocGia = :id FOR UPDATE`) whenever a transaction mutates reader state (`NgayHetHan`, `TongNo`, or active borrow count).
2. **Always update/lock `cuonsach` SECOND in strictly ascending `MaCuonSach ASC` order.**
3. **Never overwrite columns with stale values read outside the transaction.** Use atomic SQL expressions (`TongNo = TongNo + :delta RETURNING TongNo`, `TongNo = TongNo - :amount WHERE TongNo >= :amount RETURNING TongNo`) and parameterized conditional `WHERE` guards (`WHERE TinhTrang = :available` for `"Có thể mượn"`, `WHERE MaPhieuTra IS NULL`, `WHERE TinhTrang = :borrowed` for `"Đang được mượn"`) with `rowcount` verification.

### Summary of Protected Operations

| Operation | Concurrency Threat | Protection Mechanism |
| :--- | :--- | :--- |
| **MH08** Card renewal | Two renewals race on `NgayHetHanCu` or bypass early-renewal warning | `SELECT docgia FOR UPDATE` + re-read `NgayHetHan` & `MAX(NgayGiaHan)` + `409` confirmation handshake with `expected_old_expiry_date` stale-confirmation guard |
| **MH12** Book receipt | Two receipts insert the same new `sach` edition tuple concurrently | `INSERT INTO sach ... ON CONFLICT (MaDauSach, LOWER(NhaXuatBan), NamXuatBan, TriGia) DO NOTHING` (`uq_sach_edition_lower`) + `SELECT MaSach` |
| **MH13** Borrow slip | Two librarians borrow the same copy OR exceed 5-book quota for same reader | `SELECT docgia FOR UPDATE` + quota re-count + `MaCuonSach ASC` conditional `UPDATE cuonsach WHERE TinhTrang = :available` (`"Có thể mượn"`) + partial unique index `uq_ctmuon_open_copy` |
| **MH14** Return slip | Duplicate return of same copy OR lost debt update | `SELECT docgia FOR UPDATE` + atomic `TongNo = TongNo + :fine RETURNING TongNo` + conditional `UPDATE ctmuon WHERE MaPhieuTra IS NULL` + `MaCuonSach ASC` conditional `UPDATE cuonsach WHERE TinhTrang = :borrowed` (`"Đang được mượn"`) |
| **MH16** Fine receipt | Over-collection / negative debt from concurrent fine payments | Atomic `UPDATE docgia SET TongNo = TongNo - :amt WHERE MaDocGia = :id AND TongNo >= :amt RETURNING TongNo`; `409` with fresh `current_debt` on 0 rows |
| **MH10** Retire copy | Copy borrowed right before retirement click | Conditional `UPDATE cuonsach SET TinhTrang = :retired WHERE MaCuonSach = :id AND TinhTrang = :available` (`"Có thể mượn"` -> `"Ngừng lưu hành"`) |
| **MH31/MH32** Admin edit/delete | Two admins demote/delete each other leaving 0 admins | `SELECT TenDangNhap FROM taikhoan WHERE MaNhom = :admin_group_id FOR UPDATE` inside transaction; reject if `count <= 1` |
| **MH35** Group permissions | Concurrent permission overwrite or deletion of group | `SELECT MaNhom FROM nhomnguoidung WHERE MaNhom = :id FOR UPDATE` inside transaction |

## 6. Print & Export Architecture
- **Browser Printing (`D5`):** Every printable screen (BM1, BM2, BM3, BM4, BM5, BM6, BM7, BM8, BM9, BM10.1, BM10.2) renders a dedicated print-only layout component styled with `@media print` CSS (`display: none` on screen, clean A4/receipt layout on print) hiding navigation chrome and Action columns, triggered via `window.print()`.
- **Excel Export (`.xlsx`):** BM10.1 (MH17) and BM10.2 (MH18) call dedicated FastAPI endpoints that build `.xlsx` workbooks in memory with `openpyxl`, setting UTF-8 Vietnamese titles, headers, bold totals, percentage/integer number formats, and `Content-Disposition: attachment; filename*=UTF-8''...`.

## 7. Error Envelope Standard
All non-2xx API responses follow one predictable JSON structure:
```json
{
  "code": "CONFLICT_BOOK_UNAVAILABLE",
  "message": "Cuốn sách mã 12 hiện không ở trạng thái Có thể mượn.",
  "details": {}
}
```
- `code`: Machine-readable English uppercase identifier for frontend branching (e.g., `RENEWAL_CONFIRMATION_REQUIRED`, `FINE_DEBT_CHANGED`, `LAST_ADMIN_PROTECTED`, `FK_RESTRICT_CONFLICT`).
- `message`: Exact Vietnamese user-facing error message displayed directly in `lblThongBao` / `lblThongBaoLoi`.
- `details`: Optional structured metadata (e.g., `{"latest_expiry_date": "2027-03-18"}`, `{"current_debt": 2000}`, `{"conflicting_copy_ids": [12]}`).
