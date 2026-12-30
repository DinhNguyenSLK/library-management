# Reader & Book Screens Specification (MH04–MH12)

Covers **Module 1: Reader Management (MH04–MH08)** and **Module 2: Book Management (MH09–MH12)** from Chapter 5 (Sections 5.3.4–5.3.12). Global `401`/`403`/`5xx` behavior from `DESIGN_SYSTEM.md` applies to every screen.

---

## Module 1: Reader Management ("Quản lý độc giả")

### MH04 — Search Readers ("Màn hình Tra cứu độc giả")
- **Route:** `/readers` | **Permission:** YC3 | **Form:** BM3 | **APIs:** `GET /catalogs/reader-types`, `GET /readers`
- **Controls (Table 5.8):**
  - `txtMaDocGia` (Textbox): Optional; trimmed positive 32-bit integer (`1..2147483647`) or optional case-insensitive `DG` prefix (e.g., `DG001`).
  - `txtHoTen` (Textbox): Optional; max 100 chars (case-insensitive substring).
  - `cboLoaiDocGia` (Combobox): Default `"Tất cả"` + dynamic `loaidocgia` items.
  - `cboTinhTrangThe` (Combobox): `"Tất cả"` (default), `"Còn hạn"`, `"Hết hạn"`.
  - `cboTinhTrangNo` (Combobox): `"Tất cả"` (default), `"Có nợ"`, `"Không nợ"`.
  - `butTimKiem` (Button, disables in-flight), `butLamMoi` (Button), `butLapTheMoi` (Button, visible only if YC1 -> MH05), `butInDanhSach` (Button, enabled only when result count >= 1, prints 6 BM3 columns), `butQuayLai` (Button -> MH02).
  - `tblDanhSachDocGia` (Table): 6 BM3 columns (`"STT"`, `"Mã Độc Giả"`, `"Họ Và Tên"`, `"Loại Độc Giả"`, `"Ngày Hết Hạn"`, `"Tổng Nợ"`) + `"Thao tác"` column containing:
    - `butSua` (-> MH06 `/readers/:id/edit`)
    - `butXoa` (-> MH07 `/readers/:id/delete`)
    - `butGiaHan` (visible only if YC2 -> MH08 `/readers/renew?readerId=:id`)
    - `butThuPhat` (visible only if YC8; enabled when `TongNo > 0`, disabled when `TongNo == 0` -> MH16 `/circulation/fines/new?readerId=:id`)
  - `lblThongBao` (Label): Neutral count, green flash from MH06/MH07, or `"Không tìm thấy độc giả phù hợp"`.
- **Events (Table 5.9):**
  - **onLoad:** Check YC3; gate `butLapTheMoi` (YC1), `butGiaHan` (YC2), `butThuPhat` (YC8); load `loaidocgia`; fetch full reader list; display flash from MH06/MH07 if present.
  - **onChange / Enter (`txtMaDocGia`, `txtHoTen`):** Clear old error, validate positive int (with optional `DG` prefix) if entered, `Enter` triggers `butTimKiem`.
  - **onClick (`butTimKiem`):** Validate `txtMaDocGia` & `txtHoTen <= 100`; call `GET /readers`; populate table (`STT` from 1); toggle `butInDanhSach`; show `"Không tìm thấy độc giả phù hợp"` when empty.
  - **onClick (`butLamMoi`):** Reset all 5 filters to default and reload full list.
  - **onClick (`butInDanhSach`):** Print 6 BM3 columns (excluding `"Thao tác"`).

---

### MH05 — Create Reader Card ("Màn hình Lập thẻ độc giả")
- **Route:** `/readers/new` | **Permission:** YC1 | **Form/Rule:** BM1, "QĐ1" | **APIs:** `GET /catalogs/reader-types`, `GET /settings`, `POST /readers`
- **Controls (Table 5.10):**
  - `lblMaDocGia` (Label): Default `"(Tự động cấp sau khi lưu)"`, filled with generated ID after save.
  - `txtHoTen` (Textbox): Required, `<= 100` chars, non-blank; locked after save.
  - `cboLoaiDocGia` (Combobox): Required, unselected by default; locked after save.
  - `dtpNgaySinh` (DatePicker): Required, `dd/MM/yyyy`, `NgaySinh <= NgayLapThe`, age at `NgayLapThe` in `[TuoiToiThieu, TuoiToiDa]`; locked after save.
  - `txtDiaChi` (Textbox): Required, `<= 200` chars, non-blank; locked after save.
  - `txtEmail` (Textbox): Required, `<= 100` chars, valid email; locked after save.
  - `dtpNgayLapThe` (DatePicker): Required, `dd/MM/yyyy`, defaults to today, allows past dates, `<= today`; locked after save.
  - `lblNgayHetHan` (Label): Auto-computed via **(2.1)** (`NgayLapThe + ThoiHanThe`); `"—"` if `dtpNgayLapThe` invalid.
  - `lblTongNo` (Label): Fixed `"0 đồng"`.
  - `butLapThe` (Button): Disabled in-flight and stays disabled after successful save until `butLamMoi`.
  - `butInThe` (Button): Disabled until save succeeds; prints BM1 with `MaDocGia` & `NgayHetHan`.
  - `butLamMoi` (Button): Unlocks and clears all 6 fields, resets `dtpNgayLapThe = today`, recomputes `lblNgayHetHan`, disables `butInThe`, re-enables `butLapThe`, focuses `txtHoTen`.
  - `butQuayLai` (Button): Returns to MH04 if YC3, else MH02.
  - `lblThongBao` (Label): Green success with `MaDocGia` & `NgayHetHan`, or red error.
- **Events (Table 5.11):**
  - **onLoad:** Check YC1; load `loaidocgia` + `thamso` (`TuoiToiThieu`, `TuoiToiDa`, `ThoiHanThe`); set defaults; if load fails, show red error and disable `butLapThe`.
  - **onChange (`txtEmail`, `dtpNgaySinh`, `dtpNgayLapThe`):** Live preview of email format, age check, and `lblNgayHetHan` via **(2.1)**.
  - **onClick (`butLapThe`):** Preliminary validation -> `POST /readers` -> on `201`, populate `lblMaDocGia` & `lblNgayHetHan`, lock all 6 inputs, keep `butLapThe` disabled, enable `butInThe`, display green `"Lập thẻ độc giả thành công"` with ID & expiry.

---

### MH06 — Edit Reader Info ("Màn hình Sửa thông tin độc giả")
- **Route:** `/readers/:id/edit` | **Permission:** YC3 | **Rule:** "QĐ1", Formula (2.1) | **APIs:** `GET /catalogs/reader-types`, `GET /settings`, `GET /readers/:id`, `PUT /readers/:id`
- **Controls (Table 5.12):**
  - Summary read-only labels: `lblMaDocGia`, `lblNgayLapThe` (live-reflects `dtpNgayLapThe` when editable), `lblNgayHetHan` (preserves stored expiry when `NgayLapThe` is unchanged; live-previews recalculated `NgayLapThe + ThoiHanThe` via **(2.1)** when `NgayLapThe` changes), `lblTongNo`, plus computed age badge `lblTuoiTinhDuoc`.
  - Editable: `txtHoTen` (`<= 100`), `cboLoaiDocGia`, `dtpNgaySinh` (unchanged `NgaySinh` + `NgayLapThe` skips current `[TuoiToiThieu, TuoiToiDa]` re-validation per "QĐ11"; modified `NgaySinh` validates completed-year age at `NgayLapThe` and all existing `phieugiahan.NgayGiaHan` renewal dates), `dtpNgayLapThe` (editable `DatePickerVN` ONLY when `can_delete == true` with `<= today` check, live Formula **(2.1)** expiry recalculation preview, and "QĐ1" age validation; disabled read-only input with lock hint `lblGoiYNgayLapThe` when `can_delete == false`), `txtDiaChi` (`<= 200`), `txtEmail` (`<= 100`, valid email).
  - Buttons: `butLuuCapNhat`, `butHuy` (-> MH04); Banner: `lblThongBao`.
- **Events (Table 5.13):**
  - **onLoad:** Validate positive integer `:id` (invalid -> redirect MH04 with error); fetch catalogs, `thamso`, and `GET /readers/:id` (`404` -> redirect MH04 with `"Không tìm thấy độc giả"`); save original 6-field snapshot (`HoTen`, `MaLoaiDocGia`, `NgaySinh`, `NgayLapThe`, `DiaChi`, `Email`); focus `txtHoTen`.
  - **onChange (`dtpNgaySinh`, `dtpNgayLapThe`, `txtEmail`):** Decoupled per-field live validation (email checks email syntax only; date inputs validate format, `NgayLapThe <= today`, `NgaySinh <= NgayLapThe`, live `lblNgayHetHan` recalculation when `NgayLapThe` changes, and skip current age-bound check only while both `NgaySinh` and `NgayLapThe` equal the original snapshot).
  - **onClick (`butLuuCapNhat`):** Trim text fields; if all normalized fields equal original snapshot -> show `"Không có thay đổi nào để lưu"` and do NOT send `PUT`. Validate constraints -> `PUT /readers/:id` (sending `card_created_date` only when modified while `can_delete == true`) -> on `409 READER_CARD_CREATED_DATE_LOCKED`, lock & revert `dtpNgayLapThe` to original date and display error on `lblThongBao`; on `200`, navigate to MH04 with flash `"Cập nhật thông tin độc giả thành công"`.

---

### MH07 — Delete Reader ("Màn hình Xóa độc giả")
- **Route:** `/readers/:id/delete` | **Permission:** YC3 | **APIs:** `GET /readers/:id`, `DELETE /readers/:id`
- **Controls (Table 5.14):**
  - Read-only summary: `lblMaDocGia`, `lblHoTen`, `lblLoaiDocGia`, `lblNgayHetHan`, `lblTongNo`.
  - `lblCanhBaoXoa` (Alert): Prominent red/amber warning — permanent delete warning if `can_delete == true`, or blocked notice listing transaction history (`phieugiahan`, `phieumuon`, `phieutra`, `phieuthu`) if `can_delete == false`.
  - `butXacNhanXoa` (Button): Enabled ONLY when `can_delete == true`.
  - `butHuy` (Button -> MH04), `lblThongBao`.
- **Events (Table 5.15):**
  - **onLoad:** Validate `:id`, fetch `GET /readers/:id` (`404` -> MH04 `"Không tìm thấy độc giả"`); toggle `butXacNhanXoa` based on `can_delete`.
  - **onClick (`butXacNhanXoa`):** Call `DELETE /readers/:id`. On `404` -> MH04 `"Độc giả không còn tồn tại"`. On `409` -> update `lblCanhBaoXoa`, show `"Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống"` on `lblThongBao`, keep `butXacNhanXoa` disabled. On `200` -> MH04 with flash `"Xóa độc giả thành công"`.

---

### MH08 — Renew Reader Card ("Màn hình Gia hạn thẻ độc giả")
- **Route:** `/readers/renew` (optional `?readerId=:id`) | **Permission:** YC2 | **Form/Rule:** BM2, "QĐ2" | **APIs:** `GET /readers/lookup`, `GET /readers/:id/renewal-context`, `POST /readers/:id/renewals`
- **Controls (Table 5.16):**
  - `cboTimDocGia` (Searchable Autocomplete: `MaDG - HoTen - NgaySinh - NgayHetHan`; accepts raw ID, case-insensitive `DG` prefix, or `HoTen`), `butTimDocGia` (Button) — locked after save.
  - Read-only: `lblMaDocGia`, `lblHoTenDocGia`, `lblNgaySinh`, `lblNgayHetHanCu` (preserves slip's old expiry after save for BM2 print).
  - `dtpNgayGiaHan` (DatePicker): Required, defaults to today, `<= today`, `>= NgayLapThe`, `>= last_renewal_date`; locked after save.
  - `lblNgayHetHanMoi` (Label): Computed via **(2.2)** (`NgayGiaHan + ThoiHanThe`).
  - `butGiaHan` (Button): Disabled until valid reader selected; stays disabled after save until `butLamMoi`.
  - `butInPhieu` (Button): Enabled only after save; prints BM2.
  - `butLamMoi` (Button), `butQuayLai` (MH04 if YC3, else MH02), `lblThongBao`.
  - `dlgCanhBaoConHan` (Modal): Shown when `NgayGiaHan <= NgayHetHanCu` and `NgayHetHanMoi > NgayHetHanCu`; displays `NgayHetHanCu`, `NgayGiaHan`, `NgayHetHanMoi`, and days forfeited; buttons `butXacNhanGiaHan` and `butHuyGiaHan`.
- **Events (Table 5.17):**
  - **onLoad:** Check YC2; load `thamso`; default `dtpNgayGiaHan = today`; if `?readerId` passed from MH04, auto-load renewal context.
  - **onSearch (`butTimDocGia` / select suggestion):** `0` results -> clear fields & show `"Không tìm thấy độc giả phù hợp"`; `> 1` results -> open dropdown to disambiguate; `1` exact selection -> load `GET /readers/:id/renewal-context` and enable `butGiaHan`.
  - **onChange (`dtpNgayGiaHan`):** Recompute `lblNgayHetHanMoi` via **(2.2)** and preview date, age, and `NgayHetHanMoi > NgayHetHanCu` checks.
  - **onClick (`butGiaHan`):** Validate date, age at `NgayGiaHan`, and `NgayHetHanMoi > NgayHetHanCu` (`400 RENEWAL_NOT_EXTENDING` guard). If `NgayGiaHan <= NgayHetHanCu`, open `dlgCanhBaoConHan` (full early-renewal warning flow, no 30-day cap); else send `POST /readers/:id/renewals` with `confirmed: false`.
  - **Modal Actions (`butHuyGiaHan` / `butXacNhanGiaHan`):** Cancel closes modal and displays amber `"Hủy gia hạn"`. Confirm sends `confirmed: true` with `expected_old_expiry_date: NgayHetHanCu` as a stale-confirmation race guard. If server returns `409 RENEWAL_CONFIRMATION_REQUIRED` (concurrent renewal changed `NgayHetHanCu`), update `lblNgayHetHanCu` to server's latest date and re-open `dlgCanhBaoConHan`. On `201`: display final `lblNgayHetHanCu` & `lblNgayHetHanMoi`, lock inputs, disable `butTimDocGia`/`butGiaHan`, enable `butInPhieu`, show green `"Gia hạn thẻ độc giả thành công"`.

---

## Module 2: Book Management ("Quản lý sách")

### MH09 — Search Books ("Màn hình Tra cứu sách")
- **Route:** `/books` | **Permission:** YC5 | **Form:** BM5 | **APIs:** `GET /catalogs/genres`, `GET /catalogs/authors`, `GET /books/copies`
- **Controls (Table 5.18):**
  - Filters: `txtMaCuonSach` (positive 32-bit int or optional case-insensitive `CS`/`MS` prefix, e.g., `CS076`, `MS076`), `txtTenSach` (`<= 200`), `cboTheLoai` (`"Tất cả"` + `theloai`), `cboTacGia` (searchable `"Tất cả"` + `tacgia`), `cboTinhTrang` (`"Tất cả"`, `"Có thể mượn"`, `"Đang được mượn"`, `"Ngừng lưu hành"`).
  - Actions: `butTimKiem`, `butLamMoi`, `butThemDauSach` (if YC4 -> MH11), `butLapPhieuNhap` (if YC4 -> MH12), `butInDanhSach` (enabled when `>= 1` row; prints 6 BM5 columns), `butQuayLai` (-> MH02).
  - `tblDanhSachSach` (Table): 6 BM5 columns (`"STT"`, `"Mã Cuốn Sách"`, `"Tên Sách"`, `"Thể Loại"`, `"Tác Giả"`, `"Tình Trạng"`) + `"Thao tác"` column (hidden entirely if user lacks YC9) containing `butNgungLuuHanh`:
    - Enabled when `"Có thể mượn"` (-> MH10 `/books/:copyId/retire`)
    - Disabled with tooltip pointing to MH14 when `"Đang được mượn"`
    - Hidden/disabled when `"Ngừng lưu hành"`
  - `lblThongBao`: Result count, `"Không tìm thấy sách phù hợp"`, or green flash from MH10.
- **Events (Table 5.19):** Same pattern as MH04; author filter uses backend `EXISTS` on `cttacgia` so all co-authors remain displayed without duplicate rows.

---

### MH10 — Retire Damaged Book in Stock ("Màn hình Ghi nhận sách ngừng lưu hành trong kho")
- **Route:** `/books/:copyId/retire` | **Permission:** YC9 | **Rule:** "QĐ9" (stock path, NO `phieuxuly`) | **APIs:** `GET /books/copies/:copyId`, `PATCH /books/copies/:copyId/retire`
- **Controls (Table 5.20):**
  - Read-only: `lblMaCuonSach`, `lblTenDauSach`, `lblTheLoaiTacGia`, `lblThongTinAnBan` (publisher, publish year, dot-formatted VND price, `dd/MM/yyyy` intake date), `lblTinhTrangHienTai`.
  - `lblCanhBaoNgung` (Alert): Explains direct transition to `"Ngừng lưu hành"` without creating `phieuxuly` (or blocked notice if status is not `"Có thể mượn"`).
  - `butXacNhanNgung` (Button): Enabled ONLY when `lblTinhTrangHienTai == "Có thể mượn"`.
  - `butHuy` (-> MH09), `lblThongBao`.
- **Events (Table 5.21):**
  - **onLoad:** Validate positive int `:copyId`, fetch copy (`404` -> MH09 `"Không tìm thấy cuốn sách"`); enable `butXacNhanNgung` only if `"Có thể mượn"`.
  - **onClick (`butXacNhanNgung`):** Call `PATCH /books/copies/:copyId/retire`. On `409` (concurrent borrow/retire) -> refresh `lblTinhTrangHienTai`, update `lblCanhBaoNgung`, keep button disabled, show red error. On `200` -> MH09 with green flash `"Đã chuyển cuốn sách sang trạng thái Ngừng lưu hành"`.

---

### MH11 — Add Book Title ("Màn hình Thêm mới đầu sách")
- **Route:** `/books/titles/new` | **Permission:** YC4 | **Form/Rule:** BM4 (title part), "QĐ4" | **APIs:** `GET /catalogs/genres`, `GET /catalogs/authors`, `GET /book-titles`, `POST /book-titles`
- **Controls (Table 5.22):**
  - `lblMaDauSach` (Label): Default `"(Tự động cấp sau khi lưu)"`.
  - `txtTenDauSach` (Textbox): Required, `<= 200` chars, normalized whitespace.
  - `cboTheLoai` (Combobox): Required, unselected by default.
  - `cboChonTacGia` (Searchable Combobox) + `butThemTacGiaVaoDS` (Button, enabled only when an author is selected).
  - `tblTacGiaDaChon` (Table): `>= 1` unique author before save; columns `"STT"`, `"Tên Tác Giả"`, row remove button `butXoaDongTG`.
  - `butLuuDauSach` (Button): Disabled while saving and after save until user clicks `butLamMoi` or edits any input.
  - `butLamMoi` (Button), `butChuyenLapPhieuNhap` (Button -> MH12, highlighted after save and passing newly created `MaDauSach`), `butQuayLai` (MH12 if opened from MH12, else MH09 if YC5, else MH02).
  - `tblDanhSachDauSach` (Reference Table): Read-only list of existing book titles (`STT`, `MaDauSach`, `TenDauSach`, `TenTheLoai`, `Authors`) to help prevent duplicates.
  - `lblThongBao` (Label).
- **Events (Table 5.23):**
  - **onClick (`butThemTacGiaVaoDS`):** If author already in `tblTacGiaDaChon` -> show red `"Tác giả đã tồn tại trong danh sách"`. Else append, renumber `STT`, reset combobox.
  - **Editing after save (`txtTenDauSach`, `cboTheLoai`, add/remove author):** Resets `lblMaDauSach` to `"(Tự động cấp sau khi lưu)"`, clears cached created `MaDauSach`, re-enables `butLuuDauSach`.
  - **onClick (`butLuuDauSach`):** Validate -> `POST /book-titles` -> on `201`, set `lblMaDauSach`, keep `butLuuDauSach` disabled, reload `tblDanhSachDauSach` (preserve success state even if reload fails), show green `"Thêm mới đầu sách thành công"`.

---

### MH12 — Create Book Receipt ("Màn hình Lập phiếu nhập sách")
- **Route:** `/books/receipts/new` (optional `?titleId=:id`) | **Permission:** YC4 | **Form/Rule:** BM4 (receipt part), "QĐ4", Formula (2.3) | **APIs:** `GET /book-titles`, `GET /settings`, `POST /book-receipts`
- **Controls (Table 5.24):**
  - `lblMaPhieuNhap` (Label): Default `"(Tự động cấp sau khi lưu)"`.
  - `dtpNgayNhap` (DatePicker): Required, defaults to today, `<= today`; locked after save.
  - Line-item entry controls (all locked after save):
    - `cboDauSach` (Searchable Combobox showing Title + Genre + Authors) + `butThemDauSachNhanh` (Button -> MH11, preserving draft receipt lines in `sessionStorage` or prompting confirmation).
    - `txtNhaXuatBan` (Textbox, required, `<= 100` chars, normalized whitespace).
    - `numNamXuatBan` (NumericInput, integer `> 0`, `<= Year(NgayNhap)`, `Year(NgayNhap) - NamXuatBan <= KhoangCachNamXuatBanToiDa`).
    - `numTriGia` (NumericInput, integer VND `> 0`).
    - `numSoLuongNhap` (NumericInput, integer `> 0`, default `1`).
    - `butThemDongNhap` (Button, disabled after save).
  - `tblChiTietNhap` (Table): `>= 1` line, no duplicate `(MaDauSach, LOWER(normalized NhaXuatBan), NamXuatBan, TriGia)` (case-insensitive publisher deduplication matching `uq_sach_edition_lower`); columns `"STT"`, `"Đầu Sách"`, `"Nhà Xuất Bản"`, `"Năm XB"`, `"Trị Giá"`, `"Số Lượng Nhập"`, `"Mã Sách / DS Mã Cuốn Sách"` (populated after save), row remove button `butXoaDongNhap` (locked after save).
  - `butLuuPhieuNhap` (Button): Enabled when `>= 1` line, valid `dtpNgayNhap`, and 0 violating lines; locked after save.
  - `butInPhieuNhap` (Button): Enabled after save; prints BM4 receipt with generated `MaSach` and `MaCuonSach` list.
  - `butLamMoi`, `butQuayLai` (MH09 if YC5, else MH02), `lblThongBao`.
- **Events (Table 5.25):**
  - **onLoad:** Check YC4; load `book-titles` + `KhoangCachNamXuatBanToiDa`; restore unsaved draft if returning from MH11; pre-select `?titleId` if present.
  - **onChange (`dtpNgayNhap`):** Validate `<= today`; re-validate ALL existing lines in `tblChiTietNhap` against both `NamXuatBan <= Year(NgayNhap)` and **(2.3)**, highlighting any newly violating rows and disabling `butLuuPhieuNhap` until fixed or removed.
  - **onClick (`butThemDongNhap`):** Validate line + check duplicate edition tuple in table -> append, reset line inputs (`numSoLuongNhap = 1`).
  - **onClick (`butLuuPhieuNhap`):** Call `POST /book-receipts` -> on `201`, populate `lblMaPhieuNhap`, fill `MaSach` & `copy_ids` per row, lock all inputs & disable `butThemDongNhap`/`butXoaDongNhap`/`butLuuPhieuNhap`, enable `butInPhieuNhap`, show green success summary with receipt ID & total copies created.
