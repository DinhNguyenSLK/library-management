# Circulation & Report Screens Specification (MH13–MH18)

Covers **Module 3: Borrow, Return, Loss & Fine (MH13–MH16)** and **Module 4: Statistical Reports (MH17–MH18)** from Chapter 5 (Sections 5.3.13–5.3.18).

---

## Module 3: Borrow, Return & Fine Collection ("Mượn - Trả - Thu phạt")

### MH13 — Create Borrow Slip ("Màn hình Lập phiếu mượn sách")
- **Route:** `/circulation/borrows/new` | **Permission:** YC6 | **Form/Rule:** BM6, "QĐ6", Formula (2.4) | **APIs:** `GET /settings`, `GET /readers/lookup`, `GET /readers/:id/borrow-context`, `GET /books/copies/:copyId`, `POST /borrows`
- **Controls (Table 5.26):**
  - `lblMaPhieuMuon` (Label): Default `"(Tự động cấp sau khi lưu)"`.
  - `cboTimDocGia` (Searchable Autocomplete; accepts raw ID, case-insensitive `DG` prefix, or `HoTen`) + `butTimDocGia` (Button) — locked after save.
  - Read-only reader info: `lblMaDocGia`, `lblHoTenDocGia`, `lblTinhTrangDocGia` (card expiry, `(active_loans + slip_rows) / SoSachMuonToiDa`, and warning badge if expired or overdue).
  - `dtpNgayMuon` (DatePicker): Required, defaults to today, `<= today`, `NgayLapThe <= NgayMuon <= NgayHetHan`, `>= NgayNhap` & `>= last_return_date` of each copy; locked after save.
  - `lblHanTra` (Label): Computed via **(2.4)** (`NgayMuon + SoNgayMuonToiDa`).
  - `txtMaCuonSach` (Textbox, positive 32-bit int or optional case-insensitive `CS`/`MS` prefix, e.g., `CS076`, `MS076`) + `butThemSach` (Button): Enabled ONLY when reader is eligible under "QĐ6" AND `(active + slip) < SoSachMuonToiDa`; disabled once quota is reached or after save.
  - `tblSachMuon` (Table): `>= 1` copy, unique `MaCuonSach`; BM6 columns `"STT"`, `"Mã Cuốn Sách"`, `"Tên Sách"`, `"Thể Loại"`, `"Tác Giả"` + row button `butXoaSachMuon` (locked after save).
  - `butLapPhieuMuon` (Button): Enabled when eligible reader + valid `dtpNgayMuon` + `>= 1` copy + 0 violating rows; disabled in-flight & after save.
  - `butInPhieuMuon` (Button): Enabled after save; prints BM6 (reader, borrow date, due date, book table).
  - `butLamMoi`, `butQuayLai` (-> MH02), `lblThongBao`.
- **Events (Table 5.27):**
  - **onSelectReader:** Load `GET /readers/:id/borrow-context` (if switching reader, clear `tblSachMuon`). Check "QĐ6" at `dtpNgayMuon` (date in `[NgayLapThe, NgayHetHan]`, no overdue open loan `HanTra < NgayMuon`, `active_loans < SoSachMuonToiDa`). If ineligible -> show exact red reason, disable `txtMaCuonSach`/`butThemSach`/`butLapPhieuMuon`; else enable copy entry and focus `txtMaCuonSach`.
  - **onChange (`dtpNgayMuon`):** Validate `<= today`, recompute `lblHanTra` **(2.4)**; if reader selected, re-evaluate card window, overdue loans, AND every row in `tblSachMuon` against `NgayMuon >= NgayNhap` & `NgayMuon >= last_return_date`, marking violating rows and gating buttons accordingly.
  - **onClick (`butThemSach` / Enter in `txtMaCuonSach`):** Validate positive int (accepting optional `CS`/`MS` prefix), not already in `tblSachMuon`, quota not exceeded -> call `GET /books/copies/:copyId` -> verify `status == "Có thể mượn"`, `NgayMuon >= receipt_date`, `NgayMuon >= last_return_date` (if any) -> append row, update quota indicator, clear `txtMaCuonSach`; disable copy inputs if quota reached.
  - **onClick (`butXoaSachMuon`):** Remove row, renumber `STT`, re-enable copy inputs if below quota, disable `butLapPhieuMuon` if empty.
  - **onClick (`butLapPhieuMuon`):** Call `POST /borrows` -> on `201`, populate `lblMaPhieuMuon`/`lblHanTra`, lock inputs & disable mutation buttons, enable `butInPhieuMuon`, show green `"Lập phiếu mượn sách thành công"`.

---

### MH14 — Create Return Slip ("Màn hình Lập phiếu trả sách")
- **Route:** `/circulation/returns/new` | **Permission:** YC7 (+ YC9 for `"Mất"`/`"Hư hỏng"`) | **Form/Rule:** BM7, "QĐ7", "QĐ9", Formulas (2.5)–(2.9) & (2.11) | **APIs:** `GET /settings`, `GET /readers/lookup`, `GET /readers/:id/return-context`, `POST /returns`
- **Controls (Table 5.28):**
  - `lblMaPhieuTra` (Label): Default `"(Tự động cấp sau khi lưu)"`.
  - `cboTimDocGia` (Searchable Autocomplete) + `butTimDocGia` — locked after save.
  - Read-only summary: `lblMaDocGia`, `lblHoTenDocGia`, `lblTongNoHienTai`, `lblTienPhatKyNay` **(2.8)**, `lblTongNoMoi` **(2.9)**.
  - `dtpNgayTra` (DatePicker): Required, defaults to today, `<= today`, `>= NgayMuon` of every checked copy; locked after save.
  - `tblSachDangMuon` (Table): Lists all open loans of the reader (`MaPhieuTra IS NULL`). Columns:
    - `chkChonTra` (Checkbox, default unchecked, locked after save)
    - `"STT"`, `"Mã Cuốn Sách"`, `"Tên Sách"`, `"Ngày Mượn"`, `"Hạn Trả"`, `"Số Ngày Mượn"` **(2.5)**
    - `cboTinhTrangTra` (Combobox: `"Bình thường"` default, `"Mất"`, `"Hư hỏng"`; enabled only when `chkChonTra` checked; `"Mất"`/`"Hư hỏng"` disabled/locked if user lacks YC9; locked after save)
    - `"Tiền Phạt"` **(2.6)–(2.7)**, `"Tiền Bồi Thường"` **(2.11)**
    - `butChiTietBM9` (Button: visible ONLY when `"Mất"` or `"Hư hỏng"` is selected; **remains clickable after save** to open MH15 and print BM9!)
  - `butLapPhieuTra` (Button): Enabled when `>= 1` checked row and valid `dtpNgayTra`; locked after save.
  - `butInPhieuTra` (Button): Enabled after save; prints BM7 (checked rows only).
  - `butChuyenThuPhat` (Button): Enabled ONLY after save when `TongNoMoi > 0` AND user has YC8 -> navigates to MH16 (`/circulation/fines/new?readerId=:id`).
  - `butLamMoi`, `butQuayLai` (-> MH02), `lblThongBao`.
- **Events (Table 5.29):**
  - **onLoad:** Check YC7 (plus note YC8 & YC9 flags); load `MucPhatMoiNgay` & `TiLeBoiThuong`; if returning from MH15, restore in-progress (or saved) return slip context from client store.
  - **onSelectReader:** Call `GET /readers/:id/return-context`. Populate reader info, `lblTongNoHienTai`, `lblTienPhatKyNay = "0 đồng"`, `lblTongNoMoi = lblTongNoHienTai`, and `tblSachDangMuon`. If no open loans -> display info message on `lblThongBao`.
  - **onChange (`dtpNgayTra`, `chkChonTra`, `cboTinhTrangTra`):**
    1. Unchecking `chkChonTra` resets `cboTinhTrangTra = "Bình thường"`, disables it, hides `butChiTietBM9`, zeros row fine/compensation.
    2. Validate `dtpNgayTra <= today` and `>= NgayMuon` of every checked row (if invalid -> red error, no negative day calculations, disable `butChiTietBM9` & `butLapPhieuTra`).
    3. Recompute checked rows via **(2.5)–(2.9)** & **(2.11)**; show `butChiTietBM9` on `"Mất"`/`"Hư hỏng"` rows; toggle `butLapPhieuTra`.
  - **onClick (`butChiTietBM9`):** Persist return slip draft/saved state in client context and navigate to MH15 (pre-save `/circulation/returns/loss-form` or post-save `/circulation/loss-records/:recordId`).
  - **onClick (`butLapPhieuTra`):** Call `POST /returns` -> on `201`, set authoritative `lblMaPhieuTra`, `lblTienPhatKyNay`, `lblTongNoMoi`, attach returned `loss_record_id` to `"Mất"`/`"Hư hỏng"` rows, lock form controls while keeping `butChiTietBM9` clickable, enable `butInPhieuTra` (and `butChuyenThuPhat` if `TongNoMoi > 0` & YC8), show green success banner.
  - **onClick (`butLamMoi`):** Clear MH14/MH15 draft context and unlock form.

---

### MH15 — Lost / Damaged Book Record Form ("Màn hình Phiếu ghi nhận sách mất, hư hỏng")
- **Routes:**
  - Pre-save mode: `/circulation/returns/loss-form` (reads draft context from MH14)
  - Post-save mode: `/circulation/loss-records/:recordId` (fetches `GET /loss-records/:recordId`)
- **Permission:** YC7 AND YC9 | **Form/Rule:** BM9 (exact 9 fields), "QĐ9", Formula (2.11)
- **Controls (Table 5.30):**
  - `lblMaPhieuXuLy`: `"(Chờ lưu cùng phiếu trả)"` in pre-save mode; persisted `MaPhieuXuLy` in post-save mode.
  - Exact 9 BM9 fields:
    1. `lblMaCuonSach` (`"Mã cuốn sách"`)
    2. `lblTenSach` (`"Tên sách"`)
    3. `lblNgayTra` (`"Ngày trả"`, `dd/MM/yyyy`)
    4. `cboTinhTrangSach` (`"Tình trạng sách"`: `"Mất"` or `"Hư hỏng"`; editable in pre-save mode, read-only in post-save mode)
    5. `lblHoTenDocGia` (`"Họ tên độc giả"`)
    6. `lblTriGia` (`"Trị giá"`, dot-formatted VND)
    7. `lblTiLeBoiThuong` (`"Tỉ lệ bồi thường"`, e.g. `"100%"`)
    8. `lblTienBoiThuong` (`"Tiền bồi thường"`, **(2.11)**, excluding late fine)
    9. `lblTongNoMoi` (`"Tổng nợ mới"`, projected in pre-save mode; authoritative `PHIEUTRA.TongNoMoi` in post-save mode)
  - `butXacNhanBM9` (Button): Visible/enabled ONLY in pre-save mode; writes updated `"Mất"`/`"Hư hỏng"` back to MH14 row and navigates back to MH14.
  - `butInBM9` (Button): Disabled in pre-save mode; enabled in post-save mode; prints BM9 with `MaPhieuXuLy` and all 9 fields.
  - `butQuayLai` (Button): Returns to MH14 preserving MH14 state (discarding unconfirmed pre-save `cboTinhTrangSach` edit).
- **Events (Table 5.31):**
  - **onLoad:** Check YC7 & YC9. If pre-save context is missing (e.g., direct URL navigation) or `:recordId` returns `404` -> auto-redirect to MH14. Post-save mode displays exact historical snapshot from `phieuxuly` + `phieutra` without recalculating against newer `thamso`.

---

### MH16 — Create Fine Receipt ("Màn hình Lập phiếu thu tiền phạt")
- **Route:** `/circulation/fines/new` (optional `?readerId=:id`) | **Permission:** YC8 | **Form/Rule:** BM8, "QĐ8", Formula (2.10) | **APIs:** `GET /readers/lookup`, `GET /readers/:id/fine-context`, `POST /fines`
- **Controls (Table 5.32):**
  - `lblMaPhieuThu`: Default `"(Tự động cấp sau khi lưu)"`.
  - `cboTimDocGia` + `butTimDocGia` (locked after save).
  - Read-only: `lblMaDocGia`, `lblHoTenDocGia`, `lblNgayThu` (today, `dd/MM/yyyy`), `lblTongNo` (shows `TongNoTruocThu` after save), `lblConLai` **(2.10)**.
  - `numSoTienThu` (NumericInput): Required positive integer VND `0 < SoTienThu <= TongNo`; disabled when `TongNo == 0` or after save.
  - `butLapPhieuThu`: Enabled when `TongNo > 0` and valid `numSoTienThu`; locked after save.
  - `butInPhieuThu`: Enabled after save; prints BM8 (`HoTen`, `TongNoTruocThu`, `SoTienThu`, `ConLai`).
  - `butLamMoi`, `butQuayLai` (MH14 if opened from MH14, MH04 if opened from MH04 & YC3, else MH02), `lblThongBao`.
- **Events (Table 5.33):**
  - **onLoad:** Check YC8; set `lblNgayThu = today`; auto-load `?readerId` if provided.
  - **onSelectReader:** Fetch `GET /readers/:id/fine-context`. If `TongNo == 0` -> set `lblConLai = "0 đồng"`, disable `numSoTienThu`/`butLapPhieuThu`, show `"Độc giả hiện không có nợ tiền phạt"`. If `TongNo > 0` -> set `lblConLai = lblTongNo`, enable & focus `numSoTienThu`.
  - **onChange (`numSoTienThu`):** Live check `0 < SoTienThu <= TongNo`; if invalid -> `lblConLai = "—"`, red error, disable `butLapPhieuThu`; if valid -> compute `lblConLai` **(2.10)** and enable `butLapPhieuThu`.
  - **onClick (`butLapPhieuThu`):** Call `POST /fines`. On `409 FINE_DEBT_CHANGED` -> update `lblTongNo` with `details.current_debt`, re-evaluate `numSoTienThu` (if new debt is `0`, clear & lock input and set `lblConLai = "0 đồng"`), show red error. On `201` -> display final receipt fields, lock inputs, enable `butInPhieuThu`, show green `"Lập phiếu thu tiền phạt thành công"`.

---

## Module 4: Statistical Reports ("Báo cáo thống kê")

### MH17 — Borrowing Statistics by Genre ("Màn hình Báo cáo thống kê tình hình mượn sách theo thể loại")
- **Route:** `/reports/borrows-by-genre` | **Permission:** YC10 | **Form:** BM10.1, Formula (2.12) | **APIs:** `GET /reports/borrows-by-genre`, `GET /reports/borrows-by-genre/export`
- **Controls (Table 5.34):**
  - `cboThang` (Combobox `1..12`, defaults to current month), `numNam` (NumericInput `1900..2100`, defaults to current year).
  - `butLapBaoCao`, `butInBaoCao` (enabled only when report matches selected month/year and `>= 1` genre row), `butXuatExcel` (same enablement, disables while downloading `.xlsx`), `butQuayLai` (-> MH02).
  - `lblKyBaoCao` (`"Tháng MM / yyyy"`), `tblBaoCaoTheLoai` (BM10.1: `"STT"`, `"Tên Thể Loại"`, `"Số Lượt Mượn"`, `"Tỉ Lệ"` as `"0,00%"`), `lblTongSoLuotMuon`, `lblThongBao`.
- **Events (Table 5.35):**
  - **onLoad:** Check YC10; set current month/year and auto-run `GET /reports/borrows-by-genre`.
  - **onChange (`cboThang` / `numNam`):** Immediately disable `butInBaoCao` and `butXuatExcel` so user cannot print/export stale data before clicking `butLapBaoCao`.
  - **onClick (`butLapBaoCao`):** Validate month/year -> fetch report -> render all genres (including 0-borrow genres) -> enable `butInBaoCao` & `butXuatExcel` if `>= 1` row.
  - **onClick (`butXuatExcel`):** Download `.xlsx` file (`BM10_1_MuonSachTheoTheLoai_MM_yyyy.xlsx`) with Vietnamese Unicode.

---

### MH18 — Overdue Books Report ("Màn hình Báo cáo thống kê sách trả trễ")
- **Route:** `/reports/overdue-books` | **Permission:** YC10 | **Form:** BM10.2, Formula (2.13) | **APIs:** `GET /reports/overdue-books`, `GET /reports/overdue-books/export`
- **Controls (Table 5.36):**
  - `dtpNgayBaoCao` (DatePicker `dd/MM/yyyy`, defaults to today), `butLapBaoCao`, `butInBaoCao` (enabled when report matches selected date and `>= 1` overdue book), `butXuatExcel` (same), `butQuayLai` (-> MH02).
  - `lblNgayBaoCao` (`dd/MM/yyyy`), `tblSachTraTre` (BM10.2: `"STT"`, `"Tên Sách"`, `"Ngày Mượn"`, `"Số Ngày Trả Trễ"` > 0), `lblThongBao`.
- **Events (Table 5.37):**
  - **onLoad:** Check YC10; set `dtpNgayBaoCao = today` and auto-run `GET /reports/overdue-books`.
  - **onChange (`dtpNgayBaoCao`):** Disable `butInBaoCao` and `butXuatExcel` until re-generated.
  - **onClick (`butLapBaoCao`):** Validate valid calendar date -> fetch report -> if empty, disable print/export and show `"Không có sách trả trễ tại ngày báo cáo"`; else enable print/export and show `"Tổng số sách trả trễ: N cuốn"`.
  - **onClick (`butXuatExcel`):** Download `.xlsx` file (`BM10_2_SachTraTre_dd_MM_yyyy.xlsx`) with Vietnamese Unicode.
