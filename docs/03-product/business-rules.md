# Business Rules, Formulas & Workflows

Authoritative functional specification extracted from Chapter 2 (Sections 2.1–2.2) and Chapter 4 (Section 4.1) of the SE104.R11 report. Backend services MUST enforce every rule authoritatively; frontend performs preliminary validation for immediate user feedback.

---

## 1. Global Business Invariants

1. **Timezone & Business Dates:**
   - All "today" checks use local library date (`Asia/Ho_Chi_Minh`, `UTC+7`).
   - Business date fields (`NgayLapThe`, `NgayGiaHan`, `NgayNhap`, `NgayMuon`, `NgayTra`) default to today on UI forms, **allow past dates** (for back-entry / catching up), and **MUST NEVER be after today** (`date <= today`).
   - `NgayThu` (fine collection date) is automatically recorded as today by the server (not user-editable).
   - `NgayBaoCao` (BM10.2 overdue report date) must be any valid calendar date (`dd/MM/yyyy`).
2. **Completed-Year Age Calculation ("Số năm tròn"):**
   - Age at reference date `ref_date` from `birth_date`:
     `age = ref_date.year - birth_date.year - (1 if (ref_date.month, ref_date.day) < (birth_date.month, birth_date.day) else 0)`
   - Leap-day rule: if `birth_date` is Feb 29 and `ref_date` is in a non-leap year, Feb 28 has not completed the year; Mar 1 completes the year (standard tuple comparison `(ref.month, ref.day) < (2, 29)` handles this cleanly).
3. **Calendar Month Addition (Formulas 2.1 & 2.2):**
   - Adding `N` months (`ThoiHanThe`) to date `D` uses calendar-month addition (`dateutil.relativedelta(months=N)` in Python / `make_interval(months => N)` in PostgreSQL), clamping to the last valid day of the target month when needed (e.g., `31/08/2026 + 6 months = 28/02/2027`). Frontend preview MUST use the exact same clamping logic.
4. **Currency & Rounding:**
   - All monetary amounts are whole VND (`NUMERIC(12,0)`).
   - Formula (2.11) compensation fee `TriGia * TiLeBoiThuong` uses exact `Decimal` multiplication and rounds to 0 decimal places via `ROUND_HALF_UP`.
   - Formula (2.12) percentage ratio rounds to 2 decimal places (`0.00%`) using `ROUND_HALF_UP`.
5. **Text Normalization:**
   - All non-password text inputs and `TenDangNhap` are normalized to **Unicode NFC** (`unicodedata.normalize("NFC", value)`), and control characters (`\x00`, C0 control characters, and DEL `0x7F`) are rejected with HTTP `400`/`422`.
   - Single-line text inputs (`HoTen`, `DiaChi`, `Email`, `TenDangNhap`) trim leading/trailing whitespace.
   - Catalog and bibliographic names (`TenDauSach`, `NhaXuatBan`, `TenLoaiDocGia`, `TenTheLoai`, `TenTacGia`, `TenNhom`) trim ends and collapse internal repeated whitespace to a single space (`" ".join(s.split())`).
   - Passwords (`MatKhau`, `MatKhauCu`, `MatKhauMoi`) remain **byte-exact** (never trimmed, no NFC transform), must be `6..128` characters, must **not consist solely of whitespace** (`pwd.strip() != ""`), and must not contain `\x00`.
6. **Immutability Under Regulation Changes ("QĐ11"):**
   - Editing `thamso` applies **only** to transactions created after the change.
   - Already-recorded `NgayHetHan`, `HanTra`, `MucPhatApDung`, `TienPhat`, `TriGiaApDung`, `TiLeBoiThuongApDung`, `TienBoiThuong`, `TienPhatKyNay`, `TongNoMoi`, `TongNoTruocThu`, and `ConLai` are never retroactively recalculated.
   - Late fines and compensation fees on a return slip use the **current** `MucPhatMoiNgay` and `TiLeBoiThuong` at return time, paired with the historical `HanTra` stored on `phieumuon` at borrow time.
7. **Hard Delete Only (`ON DELETE RESTRICT`):**
   - The system does **not** use soft-delete flags.
   - Referenced records (`docgia` with transactions, `loaidocgia` with readers, `theloai`/`tacgia` with book titles, `nhomnguoidung` with accounts) are blocked from deletion by PostgreSQL `ON DELETE RESTRICT` and return HTTP `409 Conflict`.
   - Deleting an empty custom user group cascades deletion to its `phanquyen` rows (`ON DELETE CASCADE`).

---

## 2. Master Formulas (2.1 – 2.13)

| ID | Formula | Variables & Defaults |
| :---: | :--- | :--- |
| **(2.1)** | `NgayHetHan = NgayLapThe + ThoiHanThe` | `ThoiHanThe` default `6` months ("QĐ1") |
| **(2.2)** | `NgayHetHanMoi = NgayGiaHan + ThoiHanThe` | Always calculated from `NgayGiaHan`, NOT from `NgayHetHanCu` ("QĐ2") |
| **(2.3)** | `Year(NgayNhap) - NamXuatBan <= KhoangCachNamXuatBanToiDa` | Default `8` years ("QĐ4"); also requires `0 < NamXuatBan <= Year(NgayNhap)` |
| **(2.4)** | `HanTra = NgayMuon + SoNgayMuonToiDa` | Default `4` days ("QĐ6"); shared across all copies in one `phieumuon` |
| **(2.5)** | `SoNgayMuon = NgayTra - NgayMuon` | In days (`>= 0`) |
| **(2.6)** | `SoNgayTraTre = max(0, NgayTra - HanTra)` | Uses `phieumuon.HanTra` captured at borrow time |
| **(2.7)** | `TienPhat = SoNgayTraTre * MucPhatMoiNgay` | Default `1000` VND/day ("QĐ7"); stored in `ctmuon.TienPhat` |
| **(2.8)** | `TienPhatKyNay = SUM(TienPhat) + SUM(TienBoiThuong)` | Stored in `phieutra.TienPhatKyNay` |
| **(2.9)** | `TongNoMoi = TongNoCu + TienPhatKyNay` | Computed atomically in DB via `TongNo = TongNo + TienPhatKyNay` |
| **(2.10)** | `ConLai = TongNoTruocThu - SoTienThu` | Computed atomically in DB via `TongNo = TongNo - SoTienThu` |
| **(2.11)** | `TienBoiThuong = ROUND_HALF_UP(TriGia * TiLeBoiThuong)` | Default `TiLeBoiThuong = 1.00` (100%, "QĐ9"); excludes late fine |
| **(2.12)** | `TiLe = (SoLuotMuonTheLoai / TongSoLuotMuon) * 100%` | `0.00%` when `TongSoLuotMuon == 0`; rounded to 2 decimal places |
| **(2.13)** | `SoNgayTraTre = NgayBaoCao - HanTra` | BM10.2 only includes rows where `SoNgayTraTre > 0` |

---

## 3. Detailed Specifications by Requirement (YC1 – YC12)

### YC1: Create Reader Card — "Lập thẻ độc giả" (BM1, "QĐ1", MH05)
- **Form BM1 ("Thẻ Độc giả") Fields:** `"Họ và tên"` (`HoTen`), `"Loại độc giả"` (`MaLoaiDocGia`), `"Ngày sinh"` (`NgaySinh`), `"Địa chỉ"` (`DiaChi`), `"Email"` (`Email`), `"Ngày lập thẻ"` (`NgayLapThe`).
- **Regulation "QĐ1":** Default 2 reader types (`"X"`, `"Y"`), age 18–55, card valid 6 months (configurable via `thamso` & `loaidocgia`).
- **Validation:**
  1. All 6 fields required; `HoTen` <= 100 chars, `DiaChi` <= 200 chars, `Email` <= 100 chars and valid email syntax.
  2. `NgayLapThe <= today` and `NgaySinh <= NgayLapThe`.
  3. `MaLoaiDocGia` must exist in `loaidocgia`.
  4. Completed-year age from `NgaySinh` to `NgayLapThe` must satisfy `TuoiToiThieu <= age <= TuoiToiDa`.
- **Effects:** Auto-generate `MaDocGia`, compute `NgayHetHan` via **(2.1)**, initialize `TongNo = 0`, insert into `docgia`. Support printing BM1 with `MaDocGia` and `NgayHetHan`.

### YC2: Renew Reader Card — "Gia hạn thẻ độc giả" (BM2, "QĐ2", MH08)
- **Form BM2 ("Phiếu Gia Hạn Thẻ Độc Giả") Fields:** `"Họ tên độc giả"`, `"Ngày gia hạn"` (`NgayGiaHan`), `"Ngày hết hạn cũ"` (`NgayHetHanCu`), `"Ngày hết hạn mới"` (`NgayHetHanMoi`).
- **Regulation "QĐ2":** Reader age at `NgayGiaHan` must satisfy `[TuoiToiThieu, TuoiToiDa]`. Each renewal grants one `ThoiHanThe` starting from `NgayGiaHan`.
- **Validation:**
  1. `MaDocGia` exists in `docgia`.
  2. `NgayGiaHan <= today`, `NgayGiaHan >= docgia.NgayLapThe`, and `NgayGiaHan >= MAX(phieugiahan.NgayGiaHan)` for that reader (if previously renewed) so expiration dates cannot move backward.
  3. Completed-year age at `NgayGiaHan` satisfies `TuoiToiThieu <= age <= TuoiToiDa`.
  4. **Extension requirement:** Computed `NgayHetHanMoi` via **(2.2)** MUST be strictly after `NgayHetHanCu` (`NgayHetHanMoi > NgayHetHanCu`); otherwise reject with HTTP `400` (`RENEWAL_NOT_EXTENDING`) before any confirmation modal.
  5. **Early-renewal warning:** If `NgayGiaHan <= NgayHetHanCu` (and `NgayHetHanMoi > NgayHetHanCu`, meaning the card is still valid and renewing early forfeits remaining days), UI prompts confirmation modal (`dlgCanhBaoConHan`) and sends `confirmed = true` together with `expected_old_expiry_date = NgayHetHanCu` as a stale-confirmation race guard (no artificial 30-day cap).
- **Concurrency Algorithm:**
  - Inside transaction: lock `docgia` row (`SELECT ... FOR UPDATE`), re-read current `docgia.NgayHetHan` as authoritative `NgayHetHanCu` and `MAX(phieugiahan.NgayGiaHan)`.
  - Re-check date ordering, `NgayHetHanMoi > current_NgayHetHan` (`400 RENEWAL_NOT_EXTENDING`), and early-renewal confirmation: if `NgayGiaHan <= current_NgayHetHan` and either `confirmed == false` OR `expected_old_expiry_date` does not match `current_NgayHetHan`, abort transaction and return HTTP `409` (`RENEWAL_CONFIRMATION_REQUIRED`) with `requires_confirmation: true` and latest `old_expiry_date`.
  - Compute `NgayHetHanMoi` via **(2.2)**, insert `phieugiahan`, update `docgia.NgayHetHan = NgayHetHanMoi`. Support printing BM2.

### YC3: Search, Update & Delete Reader — "Tra cứu và cập nhật thông tin độc giả" (BM3, MH04/MH06/MH07)
- **Form BM3 ("Danh Sách Độc Giả") Columns:** `"STT"`, `"Mã Độc Giả"`, `"Họ Và Tên"`, `"Loại Độc Giả"`, `"Ngày Hết Hạn"`, `"Tổng Nợ"`.
- **Search Filters (AND logic; empty = return all):**
  1. `MaDocGia` (exact positive 32-bit integer)
  2. `HoTen` (case-insensitive substring match)
  3. `MaLoaiDocGia` (exact FK match or `"Tất cả"`)
  4. Card status: `"Còn hạn"` (`NgayHetHan >= today`), `"Hết hạn"` (`NgayHetHan < today`), or `"Tất cả"`
  5. Debt status: `"Có nợ"` (`TongNo > 0`), `"Không nợ"` (`TongNo = 0`), or `"Tất cả"`
  - Empty result message: `"Không tìm thấy độc giả phù hợp"`. Support printing BM3 (6 columns, excluding Action column).
- **Update (MH06):**
  - Editable: `HoTen`, `MaLoaiDocGia`, `NgaySinh`, `DiaChi`, `Email`.
  - Conditionally editable: `NgayLapThe` (optional in `PUT /readers/{id}`) may be changed **only** when the reader has zero referencing transactions across `phieugiahan`, `phieumuon`, `phieutra`, and `phieuthu` (`can_delete == true`), serialized under `DOCGIA FOR UPDATE`. Attempting to change `NgayLapThe` for a reader with transactions returns HTTP `409` (`READER_CARD_CREATED_DATE_LOCKED`). When `NgayLapThe` changes, it must satisfy `NgayLapThe <= today` and `NgaySinh <= NgayLapThe`, completed-year age is validated against current `[TuoiToiThieu, TuoiToiDa]` at the new `NgayLapThe`, and `NgayHetHan` is recalculated via Formula **(2.1)** using the current `ThoiHanThe` setting. Passing an omitted or unchanged `NgayLapThe` leaves `NgayHetHan` untouched ("QĐ11").
  - Immutable: `MaDocGia`, `NgayHetHan`, `TongNo` (rejected via Pydantic `extra="forbid"` if supplied).
  - Must satisfy `MaLoaiDocGia` exists and `NgaySinh <= NgayLapThe`.
  - **Age validation ("QĐ1" & "QĐ11" forward-only):** When both `NgaySinh` and `NgayLapThe` are unchanged from the stored record, current `[TuoiToiThieu, TuoiToiDa]` re-validation is skipped so existing readers are not blocked after regulation changes. When `NgaySinh` is modified (with unchanged `NgayLapThe`), completed-year age is validated against `[TuoiToiThieu, TuoiToiDa]` at `NgayLapThe` AND at every existing `phieugiahan.NgayGiaHan` renewal date for that reader.
- **Delete (MH07):**
  - Hard delete only if reader has zero rows in `phieugiahan`, `phieumuon`, `phieutra`, and `phieuthu`.
  - Enforced by PostgreSQL `ON DELETE RESTRICT`; violation returns HTTP `409` with `"Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống"`.

### YC4: Receive New Books — "Tiếp nhận sách mới" (BM4, "QĐ4", MH11/MH12)
Split into a 3-tier bibliographic model: **Book Title (`dausach`) -> Book Edition (`sach`) -> Physical Copy (`cuonsach`)**.
- **Form BM4 ("Thông Tin Sách") Fields:** `"Tên sách"`, `"Thể loại"`, `"Tác giả"`, `"Năm xuất bản"`, `"Nhà xuất bản"`, `"Ngày nhập"`, `"Trị giá"`, extended with `"Số lượng nhập"` per line item on receipt slips.
- **Regulation "QĐ4":** Default 3 genres (`"A"`, `"B"`, `"C"`), 100 authors, publication year within 8 years of intake year.
- **Sub-flow 4A — Add Book Title (MH11):**
  - Inputs: `TenDauSach` (normalized, non-empty, <= 200 chars), `MaTheLoai` (must exist in `theloai`), `MaTacGia[]` (>= 1 author, no duplicates, all must exist in `tacgia`).
  - Duplicate rule: reject (HTTP `409`) if an existing `dausach` matches normalized case-insensitive `TenDauSach` AND same `MaTheLoai` AND exact same set of `MaTacGia` IDs.
  - Insert `dausach` + `cttacgia` rows in one transaction.
- **Sub-flow 4B — Create Book Receipt (MH12):**
  - Inputs: `NgayNhap` (`<= today`), non-empty list of line items `(MaDauSach, NhaXuatBan, NamXuatBan, TriGia, SoLuongNhap)`.
  - Per-line validation:
    - `MaDauSach` exists in `dausach`.
    - Normalized `NhaXuatBan` non-empty, <= 100 chars.
    - `NamXuatBan > 0`, `NamXuatBan <= NgayNhap.year`, and **(2.3)** `NgayNhap.year - NamXuatBan <= KhoangCachNamXuatBanToiDa`.
    - `TriGia > 0` (`NUMERIC(12,0)`), `SoLuongNhap > 0` (integer).
    - No duplicate edition tuple `(MaDauSach, LOWER(normalized NhaXuatBan), NamXuatBan, TriGia)` within the same receipt slip (case-insensitive on `NhaXuatBan`).
  - Transaction algorithm:
    1. Insert `phieunhap(NgayNhap)` -> `MaPhieuNhap`.
    2. For each line item, resolve or create edition safely under concurrency using the case-insensitive functional unique index `uq_sach_edition_lower`:
       `INSERT INTO sach (MaDauSach, NhaXuatBan, NamXuatBan, TriGia) VALUES (...) ON CONFLICT (MaDauSach, LOWER(NhaXuatBan), NamXuatBan, TriGia) DO NOTHING`, then `SELECT MaSach FROM sach WHERE MaDauSach = :tid AND LOWER(NhaXuatBan) = LOWER(:pub) AND NamXuatBan = :yr AND TriGia = :price`.
    3. Insert `ctphieunhap(MaPhieuNhap, MaSach, SoLuongNhap)`.
    4. Generate `SoLuongNhap` rows in `cuonsach(MaSach, MaPhieuNhap, TinhTrang)` with status `"Có thể mượn"` using chunked batch inserts (1,000 rows per chunk) to stay safely under PostgreSQL parameter limits.
    5. Return `MaPhieuNhap`, resolved `MaSach`, and all generated `MaCuonSach` IDs. Support printing BM4 receipt.

### YC5: Search Books — "Tra cứu sách" (BM5, MH09)
- **Form BM5 ("Danh Sách Sách") Columns:** `"STT"`, `"Mã Cuốn Sách"`, `"Tên Sách"`, `"Thể Loại"`, `"Tác Giả"` (all authors of the title joined, e.g., comma-separated), `"Tình Trạng"`.
- **Search Filters (AND logic; empty = return all):**
  1. `MaCuonSach` (exact positive 32-bit integer)
  2. `TenDauSach` (case-insensitive substring match)
  3. `MaTheLoai` (exact FK match or `"Tất cả"`)
  4. `MaTacGia` (matched via `EXISTS` on `cttacgia` so results never duplicate rows and still display all co-authors of the title)
  5. `TinhTrang`: `"Tất cả"`, `"Có thể mượn"`, `"Đang được mượn"`, `"Ngừng lưu hành"`
- Empty result message: `"Không tìm thấy sách phù hợp"`. Support printing BM5 (6 columns, excluding Action column).

### YC6: Borrow Books — "Cho mượn sách" (BM6, "QĐ6", MH13)
- **Form BM6 ("Phiếu Mượn Sách"):** Header `"Họ tên độc giả"`, `"Ngày mượn"`, plus `"Hạn trả"` on printed slip; Table `"STT"`, `"Mã Cuốn Sách"`, `"Tên Sách"`, `"Thể Loại"`, `"Tác Giả"`.
- **Regulation "QĐ6":** Card must be valid, reader has no overdue books, copy is available, max 5 books for 4 days (configurable via `thamso`).
- **All 4 Conditions (checked pre-save and atomically inside transaction):**
  1. **Valid date & active card:** `NgayMuon <= today`, `docgia.NgayLapThe <= NgayMuon <= docgia.NgayHetHan`; and for every requested copy: `NgayMuon >= phieunhap.NgayNhap` (intake date of that copy) AND `NgayMuon >= MAX(phieutra.NgayTra)` (latest return date of that copy, if previously borrowed).
  2. **No overdue books at `NgayMuon`:** Zero open `ctmuon` rows (`MaPhieuTra IS NULL`) for this reader where `phieumuon.HanTra < NgayMuon`.
  3. **Copies available & unique:** Non-empty list, no duplicate `MaCuonSach`, every copy exists with `TinhTrang == "Có thể mượn"`.
  4. **Quota respected:** `currently_open_count + len(requested_copies) <= SoSachMuonToiDa`.
- **Concurrency Transaction Algorithm (Deadlock-Free):**
  1. Lock reader row: `SELECT ... FROM docgia WHERE MaDocGia = :id FOR UPDATE`.
  2. Re-verify card validity, overdue check, and open-loan quota (`COUNT(*) FROM ctmuon JOIN phieumuon ... WHERE MaDocGia = :id AND MaPhieuTra IS NULL`).
  3. Sort `MaCuonSach` list in **ascending order** (prevents deadlocks across overlapping concurrent borrow/return transactions).
  4. Re-verify `NgayMuon >= NgayNhap` and `NgayMuon >= latest_NgayTra` per copy.
  5. Compute `HanTra` via **(2.4)** and insert `phieumuon(MaDocGia, NgayMuon, HanTra)`.
  6. For each `MaCuonSach` in ascending order:
     - Conditional update: `UPDATE cuonsach SET TinhTrang = :borrowed WHERE MaCuonSach = :cid AND TinhTrang = :available` (`"Có thể mượn"` -> `"Đang được mượn"`).
     - If `rowcount != 1`, rollback entire transaction and return HTTP `409` identifying the conflicting copy.
     - Insert `ctmuon(MaPhieuMuon, MaCuonSach, MaPhieuTra=NULL, TienPhat=0)`.
  7. Support printing BM6.

### YC7 & YC9: Return Books & Handle Lost/Damaged Books — "Nhận trả sách" & "Xử lý sách mất, hư hỏng" (BM7, BM9, "QĐ7", "QĐ9", MH14/MH15/MH10)
- **Form BM7 ("Phiếu Trả Sách"):** Header `"Họ tên độc giả"`, `"Ngày trả"`, `"Tiền phạt kỳ này"`, `"Tổng nợ"`; Table `"STT"`, `"Mã Cuốn Sách"`, `"Ngày Mượn"`, `"Số Ngày Mượn"`, `"Tình Trạng"`, `"Tiền Phạt"`, `"Tiền Bồi Thường"`.
- **Form BM9 ("Phiếu Ghi Nhận Sách Mất, Hư Hỏng") — Exact 9 Fields:**
  `"Mã cuốn sách"`, `"Tên sách"`, `"Ngày trả"`, `"Tình trạng sách"` (`"Mất"` / `"Hư hỏng"`), `"Họ tên độc giả"`, `"Trị giá"`, `"Tỉ lệ bồi thường"`, `"Tiền bồi thường"`, `"Tổng nợ mới"` (reader's new total debt after completing the entire BM7 return slip).
- **Regulation "QĐ7":** Default `1.000` "đồng/ngày" per late day.
- **Regulation "QĐ9":**
  - **Path A (Lost/damaged while borrowed — MH14 + MH15):** Recorded during return slip creation (`TinhTrangTra` in `{"Mất", "Hư hỏng"}`, requires **both YC7 and YC9** permissions). Copy moves to `"Ngừng lưu hành"`, loan closes at `NgayTra` (no longer counted as borrowed or appearing in BM10.2 from `NgayTra` onward), compensation fee computed via **(2.11)**, late fine (if any) computed via **(2.6)–(2.7)** up to `NgayTra`, both added into `TienPhatKyNay` **(2.8)** and reader `TongNo` **(2.9)**. Creates one `phieuxuly` per lost/damaged copy.
  - **Path B (Damaged in storage without reader — MH10):** Requires **YC9**. Directly updates `cuonsach.TinhTrang` conditionally (`WHERE TinhTrang = :available`, i.e., `"Có thể mượn"`) to `"Ngừng lưu hành"`. **Does NOT create a `phieuxuly` row.** Copies in `"Đang được mượn"` are rejected here and must be handled via MH14.
- **Return Transaction Algorithm (MH14 — Deadlock-Free):**
  1. Validate `MaDocGia` exists, non-empty unique `MaCuonSach` list, every item's `TinhTrangTra` in `{"Bình thường", "Mất", "Hư hỏng"}` (and enforce YC9 if any item is `"Mất"` or `"Hư hỏng"`).
  2. Validate `NgayTra <= today`.
  3. Lock reader row: `SELECT ... FROM docgia WHERE MaDocGia = :id FOR UPDATE`.
  4. Load reader's open `ctmuon` rows matching requested `MaCuonSach` (joined with `phieumuon`, `cuonsach`, `sach`). Verify all requested copies belong to this reader's open loans and `NgayTra >= phieumuon.NgayMuon` for every copy.
  5. Read current `MucPhatMoiNgay` and `TiLeBoiThuong` from `thamso`.
  6. Compute per-copy `SoNgayMuon` **(2.5)**, `SoNgayTraTre` **(2.6)**, `TienPhat` **(2.7)**, `TienBoiThuong` **(2.11)** (if `"Mất"`/`"Hư hỏng"`, else `0`), and `TienPhatKyNay` **(2.8)**.
  7. Atomically update reader debt: `UPDATE docgia SET TongNo = TongNo + :tien_phat_ky_nay WHERE MaDocGia = :id RETURNING TongNo` -> `TongNoMoi`.
  8. Insert `phieutra(MaDocGia, NgayTra, MucPhatApDung, TienPhatKyNay, TongNoMoi)` -> `MaPhieuTra`.
  9. Process copies sorted by **`MaCuonSach ASC`** (same lock order as YC6):
     - Conditional update `ctmuon`: `UPDATE ctmuon SET MaPhieuTra = :pt, TienPhat = :tp WHERE MaCTMuon = :ctid AND MaPhieuTra IS NULL`. If `rowcount != 1`, rollback (HTTP `409` duplicate return).
     - Target copy status: `"Có thể mượn"` if `"Bình thường"`, else `"Ngừng lưu hành"`.
     - Conditional update `cuonsach`: `UPDATE cuonsach SET TinhTrang = :target WHERE MaCuonSach = :cid AND TinhTrang = :borrowed` (`:borrowed = "Đang được mượn"`). If `rowcount != 1`, rollback (HTTP `409`).
     - If `"Mất"` or `"Hư hỏng"`, insert `phieuxuly(MaCTMuon, TinhTrangSach, TriGiaApDung=sach.TriGia, TiLeBoiThuongApDung=TiLeBoiThuong, TienBoiThuong)`.
  10. Return `phieutra`, updated lines, and created `MaPhieuXuLy` IDs (enabling BM7 print on MH14 and BM9 print on MH15).

### YC8: Collect Fine — "Lập phiếu thu tiền phạt" (BM8, "QĐ8", MH16)
- **Form BM8 ("Phiếu Thu Tiền Phạt") Fields:** `"Họ tên độc giả"`, `"Tổng nợ"` (`TongNoTruocThu`), `"Số tiền thu"` (`SoTienThu`), `"Còn lại"` (`ConLai`). System also stores `NgayThu = today`.
- **Regulation "QĐ8":** `0 < SoTienThu <= TongNo` (integer VND).
- **Concurrency Transaction Algorithm:**
  1. Validate `MaDocGia` exists and `SoTienThu > 0` integer.
  2. Atomic conditional deduction:
     `UPDATE docgia SET TongNo = TongNo - :amount WHERE MaDocGia = :id AND TongNo >= :amount RETURNING TongNo`.
  3. If 0 rows returned: fetch latest `docgia.TongNo` (or 404 if deleted) and return HTTP `409` with `current_debt` so the UI immediately refreshes `lblTongNo` and validation state.
  4. Otherwise: `ConLai = returned_TongNo`, `TongNoTruocThu = ConLai + SoTienThu`, insert `phieuthu(MaDocGia, NgayThu=today, TongNoTruocThu, SoTienThu, ConLai)`. Support printing BM8.

### YC10: Generate Statistical Reports — "Lập báo cáo" (BM10.1, BM10.2, MH17/MH18)
Read-only queries (`D4` is empty — no report tables persisted). Both reports support browser print (`D5`) and `.xlsx` Unicode export.

- **BM10.1 — "Báo Cáo Thống Kê Tình Hình Mượn Sách Theo Thể Loại" (MH17):**
  - Inputs: `Thang` (`1..12`), `Nam` (`1900..2100`).
  - Columns: `"STT"`, `"Tên Thể Loại"`, `"Số Lượt Mượn"`, `"Tỉ Lệ"`; Footer: `"Tổng số lượt mượn"`.
  - Logic: `LEFT JOIN` all rows of `theloai` to `dausach -> sach -> cuonsach -> ctmuon -> phieumuon` filtered by `EXTRACT(MONTH FROM phieumuon.NgayMuon) = Thang AND EXTRACT(YEAR FROM phieumuon.NgayMuon) = Nam`. Each `ctmuon` row counts as 1 borrow turn. Genres with 0 turns MUST still be listed with `0` and `0,00%`. Compute `TiLe` via **(2.12)**.

- **BM10.2 — "Báo Cáo Thống Kê Sách Trả Trễ" (MH18):**
  - Input: `NgayBaoCao` (valid calendar date).
  - Columns: `"STT"`, `"Tên Sách"`, `"Ngày Mượn"`, `"Số Ngày Trả Trễ"`.
  - Logic: Join `ctmuon -> phieumuon`, `LEFT JOIN phieutra`, join `cuonsach -> sach -> dausach`. Filter where:
    - `phieumuon.NgayMuon <= NgayBaoCao`
    - AND `(ctmuon.MaPhieuTra IS NULL OR phieutra.NgayTra > NgayBaoCao)` (unreturned as of `NgayBaoCao`)
    - AND `(NgayBaoCao - phieumuon.HanTra) > 0` **(2.13)**.
  - Note: Books marked lost/damaged on `NgayTra` have `MaPhieuTra IS NOT NULL`, so they stop appearing in BM10.2 for any `NgayBaoCao >= NgayTra`.

### YC11: Change Regulations & Master Catalogs — "Thay đổi qui định" ("QĐ11", MH19–MH28)
Restricted to groups with YC11 permission (Admin by default).
- **8 Tunable Parameters (`thamso` — MH19):** Only `GiaTri` may be edited; no rows may be inserted or deleted.
  1. `TuoiToiThieu`: integer `>= 0` and `< TuoiToiDa` (default `18`)
  2. `TuoiToiDa`: integer `> TuoiToiThieu` (default `55`)
  3. `ThoiHanThe`: integer `> 0` months (default `6`)
  4. `KhoangCachNamXuatBanToiDa`: integer `>= 0` years (default `8`)
  5. `SoSachMuonToiDa`: integer `> 0` books (default `5`)
  6. `SoNgayMuonToiDa`: integer `> 0` days (default `4`)
  7. `MucPhatMoiNgay`: integer in `[0, 9999999999]` VND/day (default `1000`, compatible with `THAMSO.GiaTri NUMERIC(12,2)`)
  8. `TiLeBoiThuong`: decimal in `[0, 999.99]`, max 2 decimal places (`1` = 100%, default `1`)
  - If all submitted values match current DB values: return `changed: false` and message `"Không có thay đổi"`.
- **Master Catalog CRUD (`loaidocgia` MH20–MH22, `theloai` MH23–MH25, `tacgia` MH26–MH28):**
  - Add/Update: trimmed non-empty name within column length (`VARCHAR(50)` for reader type/genre, `VARCHAR(100)` for author), unique across table (HTTP `409` on duplicate; case-insensitive trimmed uniqueness recommended and enforced via functional unique index).
  - Delete: hard delete only when reference count is 0 (`docgia` for reader type, `dausach` for genre, `cttacgia` for author); otherwise HTTP `409` via `ON DELETE RESTRICT`.

### YC12: Account & Permission Management — "Quản lý tài khoản và phân quyền" (BM12, "QĐ12", MH01/MH03/MH29–MH36)
- **Form BM12 ("Thông Tin Tài Khoản"):** `"Họ và tên"`, `"Nhóm người dùng"`, `"Tên đăng nhập"`, `"Mật khẩu"`.
- **Authentication (MH01, MH03 — all users):**
  - Passwords hashed with salted one-way algorithm (Argon2id via `pwdlib`); `6..128` characters, byte-exact (untrimmed), not all whitespace, and no `\x00`.
  - Login failure returns generic `"Tên đăng nhập hoặc mật khẩu không đúng"` without revealing whether username or password failed.
  - Users can freely change their own password at MH03 after verifying `MatKhauCu`.
- **Account Management (MH29–MH32 — requires YC12):**
  - `TenDangNhap` is the natural primary key (`VARCHAR(50)`), **case-sensitive**, unique, immutable after creation, forbidden from being `"."` or `".."`, with no whitespace and no forbidden/URL-reserved chars (`/`, `?`, `#`, `%`, `"\\"`).
  - No FK points from slip tables to `taikhoan`, so unused accounts can be hard-deleted freely.
  - **Self-protection & Last-Admin Invariant:**
    - Cannot delete currently logged-in account (MH29/MH32).
    - When editing own account (MH31): cannot change own `MaNhom` and cannot use admin password reset (must use MH03); updating own `HoTen` immediately syncs session header.
    - **Last Admin Guard:** Always maintain at least 1 account in `"Quản trị viên"` (or having YC12 via the Admin group). Before deleting or changing the group of an Admin account, lock Admin rows in `taikhoan` (`SELECT TenDangNhap FROM taikhoan WHERE MaNhom = :admin_group_id FOR UPDATE`) inside the transaction and reject (HTTP `409`) if `count <= 1`.
- **User Group & RBAC Management (MH33–MH36 — requires YC12):**
  - Default groups: `"Quản trị viên"` (YC1–YC12) and `"Thủ thư"` (YC1–YC10).
  - Add group (MH34): unique `TenNhom` (case-insensitive, `<= 50` chars) with optional initial `permission_ids` (defaulting to `[]` / 0 permissions when omitted). When initial permissions are supplied, all IDs are validated against `chucnang`, deduplicated, and inserted into `phanquyen` atomically inside the same transaction as `nhomnguoidung` (any validation or duplicate-name conflict rolls back cleanly). Permissions can always be adjusted later on MH35.
  - Assign permissions (MH35): replaces all `phanquyen` rows for `MaNhom` inside a transaction locking `nhomnguoidung` (`FOR UPDATE`). Empty list `[]` is allowed for non-Admin/non-self groups (accounts in that group can only log in and change password).
    - **Mandatory YC12 Lock:** `"Quản trị viên"` group AND the currently logged-in user's own group MUST retain YC12 (`MaChucNang = 12`). Editing one's own group immediately refreshes active session permissions in the UI.
  - Delete group (MH36): hard delete blocked for `"Quản trị viên"` and any group with assigned accounts (`ON DELETE RESTRICT` on `taikhoan`). Deleting an empty group automatically deletes its `phanquyen` entries (`ON DELETE CASCADE`).
