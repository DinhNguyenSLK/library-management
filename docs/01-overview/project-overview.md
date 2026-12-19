# Project Overview & Implementation Roadmap

## 1. Project Identity
- **Project Name:** Library Management System ("Quản lý thư viện")
- **Course Context:** Introduction to Software Engineering ("Nhập môn Công nghệ Phần mềm") — Class `SE104.R11`, Group 15, University of Information Technology (UIT — VNUHCM).
- **Primary Source:** 220-page SE104.R11 Course Project Report (Chapters 1–5).

## 2. Goals & Scope

### 2.1 Core Objectives
1. **Digitize daily counter workflows:** reader card creation/renewal, reader search/update/delete, book cataloging/intake, book search, borrowing, returning, lost/damaged handling, and fine collection.
2. **Enforce library regulations automatically:** validate age limits, card validity, publication-year gap, borrow quota, overdue status, late fine rate, and loss compensation rate without manual calculation errors.
3. **Support regulation evolution without code edits:** store all 8 policy parameters in `thamso` and all master catalogs (`loaidocgia`, `theloai`, `tacgia`) in relational tables so administrators can update policies dynamically without altering historical slips.
4. **Provide operational reporting:** generate printable and Excel-exportable (`.xlsx` Unicode) monthly borrowing statistics by genre (BM10.1) and daily overdue book lists (BM10.2).

### 2.2 In-Scope vs. Out-of-Scope
- **In Scope:** Single-branch, small-scale library operating at a staff counter via desktop web browsers (Chrome/Firefox, minimum `1366 x 768`).
- **Explicitly Out of Scope:**
  - Reader self-service portal, self-borrowing, or online book reservations.
  - Barcode scanners, RFID readers, or magnetic cards (DFD input stream `D2` is always empty; keyboard and mouse only).
  - Online / electronic payment gateways.
  - E-books or digital lending.
  - Multi-branch inventory synchronization.

## 3. User Roles & Permissions Matrix (Table 2.20)

Readers ("Độc giả") never interact with the software directly; librarians operate the system on their behalf. All users must log in ("Đăng nhập") before accessing any feature, and any logged-in user can change their own password (MH03).

| Req ID (`MaChucNang`) | Requirement (English) | Report Name (`TenChucNang`) | Forms | Regulation | Default "Thủ thư" (Librarian) | Default "Quản trị viên" (Admin) |
| :---: | :--- | :--- | :--- | :--- | :---: | :---: |
| 1 | Create reader card | "Lập thẻ độc giả" | BM1 | "QĐ1" | Yes | Yes |
| 2 | Renew reader card | "Gia hạn thẻ độc giả" | BM2 | "QĐ2" | Yes | Yes |
| 3 | Search & update/delete readers | "Tra cứu và cập nhật thông tin độc giả" | BM3 | "QĐ1" (on update) | Yes | Yes |
| 4 | Receive new books | "Tiếp nhận sách mới" | BM4 | "QĐ4" | Yes | Yes |
| 5 | Search books | "Tra cứu sách" | BM5 | — | Yes | Yes |
| 6 | Borrow books | "Cho mượn sách" | BM6 | "QĐ6" | Yes | Yes |
| 7 | Return books | "Nhận trả sách" | BM7 | "QĐ7" | Yes | Yes |
| 8 | Collect fines | "Lập phiếu thu tiền phạt" | BM8 | "QĐ8" | Yes | Yes |
| 9 | Handle lost/damaged books | "Xử lý sách mất, hư hỏng" | BM9 | "QĐ9" | Yes | Yes |
| 10 | Generate statistical reports | "Lập báo cáo" | BM10.1, BM10.2 | — | Yes | Yes |
| 11 | Change regulations & catalogs | "Thay đổi qui định" | — | "QĐ11" | No | Yes |
| 12 | Manage accounts & RBAC | "Quản lý tài khoản và phân quyền" | BM12 | "QĐ12" | No | Yes |

Administrators may create additional custom user groups (`nhomnguoidung`) and assign any subset of the 12 functions (`phanquyen`).

## 4. Non-Functional & Quality Requirements (Tables 2.18–2.21)

| Category | Target Specification |
| :--- | :--- |
| **Evolvability** | All 8 regulation values in `thamso`; catalogs (`loaidocgia`, `theloai`, `tacgia`) in DB; regulation changes apply only to future transactions and never mutate historical slips. |
| **Usability** | Vietnamese UI ("Giao diện tiếng Việt") closely matching forms BM1–BM12; searchable dropdowns instead of raw text for catalogs; auto-populated lookup info from IDs; clear Vietnamese error reasons; learnable within ~30 minutes. |
| **Performance** | Design capacity up to 5,000 readers and 20,000 book copies; response time < 2 seconds per search or slip creation on standard desktop hardware (2+ cores 2.0 GHz, 4+ GB RAM); indexed search columns. |
| **Compatibility** | Printable forms/reports via browser print dialog (`D5`); BM10.1 and BM10.2 exportable to `.xlsx` with proper Vietnamese Unicode; UTF-8 storage and rendering everywhere. |
| **Formatting** | Dates in `dd/MM/yyyy`; currency in VND ("đồng") with dot thousands separator (e.g., `30.000` "đồng"). |
| **Concurrency** | Up to 4 concurrent staff (1 Admin + 3 Librarians) sharing one PostgreSQL DB; strict transactional protection against double-borrowing, quota overrun, double-returning, lost debt updates, stale renewal dates, and deleting/demoting the last Admin. |
| **Backup** | Documented PostgreSQL backup and restore runbook (`pg_dump` / `pg_restore`). |

## 5. Phased Implementation Roadmap

Build vertically in clean, testable slices so every milestone is demoable and verified against Chapter 2–5 requirements:

1. **Phase 1 — Foundation, Database & Auth (MH01–MH03):**
   - Docker PostgreSQL, FastAPI + SQLAlchemy 2.0 async + Alembic migrations for all 21 tables, idempotent seed script (8 `thamso`, 2 `loaidocgia`, 3 `theloai`, 100 `tacgia`, 2 `nhomnguoidung`, 12 `chucnang`, default `phanquyen`, default Admin `taikhoan`).
   - HttpOnly cookie JWT auth + live-DB permission dependency (`401`/`403`), React + Vite + Tailwind + shadcn/ui shell, fixed permission-driven navigation bar (MH02), Login (MH01), Dashboard KPIs (MH02), Change Password (MH03).
2. **Phase 2 — Regulations, Catalogs & RBAC (YC11–YC12, MH19–MH36):**
   - Implement Admin settings & catalogs early so dynamic parameters and master lists are live for all downstream modules.
   - Screens: MH19 (8 parameters), MH20–MH22 (Reader Types), MH23–MH25 (Genres), MH26–MH28 (Authors), MH29–MH32 (Accounts), MH33–MH36 (Groups & Permissions).
3. **Phase 3 — Reader Management (YC1–YC3, MH04–MH08):**
   - Search Readers with 5 AND filters + BM3 print (MH04), Create Reader + BM1 print (MH05), Edit Reader (MH06), Delete Reader with `RESTRICT` check (MH07), Renew Reader Card with lock & early-renewal confirmation modal + BM2 print (MH08).
4. **Phase 4 — Book Management & Stock Retirement (YC4–YC5 & YC9-Stock, MH09–MH12):**
   - Search Book Copies with 5 AND filters + BM5 print (MH09), Retire Damaged Book in Stock without `phieuxuly` (MH10), Add Book Title with multi-author duplicate check (MH11), Create Book Receipt with edition reuse (`ON CONFLICT`) & copy generation + BM4 print (MH12).
5. **Phase 5 — Circulation, Loss Handling & Fine Collection (YC6–YC9, MH13–MH16):**
   - Create Borrow Slip with `FOR UPDATE` reader lock + `MaCuonSach ASC` conditional copy update + BM6 print (MH13).
   - Create Return Slip + atomic debt addition + conditional close + BM7 print (MH14), Lost/Damaged Book Form pre-save & post-save print BM9 (MH15).
   - Create Fine Receipt with atomic conditional debt subtraction + BM8 print (MH16).
6. **Phase 6 — Statistical Reports & Export (YC10, MH17–MH18):**
   - Borrowing by Genre Monthly Report BM10.1 with print & `.xlsx` Unicode export (MH17).
   - Daily Overdue Books Report BM10.2 with print & `.xlsx` Unicode export (MH18).
7. **Phase 7 — Concurrency, E2E & Report Parity Verification:**
   - Automated concurrency tests (simultaneous borrow of same copy, simultaneous borrow exceeding quota, simultaneous return, simultaneous fine payment, concurrent last-Admin deletion/demotion).
   - Full walkthrough of all 36 screens (`MH01`–`MH36`), all 13 formulas, all print templates, and Excel exports using [feature-verification-checklist.md](../05-templates/feature-verification-checklist.md).
