# Feature Verification Checklist

Run this checklist after implementing or modifying any vertical slice (YC1–YC12 / MH01–MH36).

## 1. Database & Schema Parity
- [ ] PostgreSQL table and column names strictly match `docs/02-technical/database-schema.md` (Chapter 4 of the report).
- [ ] All foreign keys enforce `ON DELETE RESTRICT` (except `phanquyen.manhom -> nhomnguoidung.manhom` which uses `ON DELETE CASCADE`).
- [ ] No soft-delete columns introduced; deletion checks reference counts and relies on DB FK constraints.
- [ ] Partial unique index on `ctmuon(macuonsach) WHERE maphieutra IS NULL` exists and is tested.
- [ ] Alembic migration upgrades cleanly from scratch and passes idempotent seeding.

## 2. Business Rules & Formulas
- [ ] All applicable formulas **(2.1)–(2.13)** verified with boundary test cases (e.g., leap-day age, end-of-month +6 months clamping, 0-day late return, `ROUND_HALF_UP` compensation, 0-borrow month `0,00%`).
- [ ] All policy parameters read dynamically from `thamso` (zero hardcoded defaults in business logic).
- [ ] Historical slips remain unchanged when `thamso` values are later modified.
- [ ] Business date back-entry allowed, future dates (`> today` in `Asia/Ho_Chi_Minh`) rejected on both client and server.
- [ ] Text normalization applied (trimmed strings, collapsed whitespace for `TenDauSach`/`NhaXuatBan`, untrimmed passwords with `len >= 6` and non-blank check).

## 3. Concurrency & Transaction Safety
- [ ] **MH08 (Renew):** `docgia` locked (`FOR UPDATE`), `NgayHetHanCu` re-read, early-renewal warning returns `409` if unconfirmed.
- [ ] **MH12 (Receipt):** `sach` edition lookup/create uses `INSERT ... ON CONFLICT DO NOTHING` + `SELECT`.
- [ ] **MH13 (Borrow):** Locks `docgia` (`FOR UPDATE`), re-checks quota/overdue/expiry, updates `cuonsach` sorted by `MaCuonSach ASC` with `WHERE TinhTrang = :available` (`"Có thể mượn"`).
- [ ] **MH14 (Return):** Locks `docgia` (`FOR UPDATE`), adds debt via `TongNo = TongNo + :fine RETURNING TongNo`, updates `ctmuon` (`WHERE MaPhieuTra IS NULL`) and `cuonsach` sorted by `MaCuonSach ASC` (`WHERE TinhTrang = :borrowed`, `"Đang được mượn"`).
- [ ] **MH16 (Fine):** Deducts debt atomically `WHERE TongNo >= :amount RETURNING TongNo`; returns `409` with latest `current_debt` on conflict.
- [ ] **MH31/MH32 (Admin Edit/Delete):** Locks Admin rows in `taikhoan` (`FOR UPDATE`) to preserve at least 1 Admin account; blocks self-demotion and self-deletion.
- [ ] **MH35 (Permissions):** Locks `nhomnguoidung` (`FOR UPDATE`), enforces mandatory YC12 retention for `"Quản trị viên"` and caller's own group.

## 4. Security & RBAC
- [ ] HttpOnly JWT cookie validated on every protected endpoint with live DB lookup of `taikhoan` and `phanquyen`.
- [ ] Deleted account or expired session returns HTTP `401` and forces frontend redirect to MH01.
- [ ] Revoked permission returns HTTP `403` and redirects frontend to MH02 with red alert banner + menu resync.
- [ ] Dual-permission rules enforced: MH14 `"Mất"`/`"Hư hỏng"` requires YC7 + YC9; MH15 requires YC7 + YC9; MH10 requires YC9.

## 5. UI, Formatting, Print & Export Parity
- [ ] Dedicated route exists for every affected `MH01`–`MH36` screen matching `docs/06-design/screens-navigation.md`.
- [ ] All UI labels, table headers, enum badges, and messages are accurate Vietnamese strings from Chapter 5.
- [ ] Dates display and parse in `dd/MM/yyyy`; currency displays with dot thousands separator (`"đồng"`).
- [ ] Submit buttons disable while in-flight and lock/disable after slip creation until `"Làm mới"` is clicked (where specified).
- [ ] Print templates (`@media print`) match exact form columns/fields (BM1–BM10.2) and omit Action columns and navigation chrome.
- [ ] Excel exports (`.xlsx`) for BM10.1 and BM10.2 open cleanly in Excel/LibreOffice with intact Vietnamese Unicode characters.

## 6. Code & Documentation Standards
- [ ] Zero Vietnamese prose outside double quotes (`"..."`) in docs, code comments, and agent files.
- [ ] All linters, type checks, and automated tests pass (`ruff`, `pytest`, `tsc`, `eslint`, `vite build`).
