# Settings, Catalog & Admin Screens Specification (MH19–MH36)

Covers **Module 5: Regulations & Catalogs (MH19–MH28, YC11)** and **Module 6: Accounts & RBAC (MH29–MH36, YC12)** from Chapter 5 (Sections 5.3.19–5.3.36).

---

## Module 5: Regulations & Master Catalogs ("Qui định & Danh mục" — YC11)

### MH19 — Edit Regulation Parameters ("Màn hình Thay đổi tham số qui định")
- **Route:** `/settings/parameters` | **Permission:** YC11 | **Rule:** "QĐ11", Table 2.16, Table 4.23 | **APIs:** `GET /settings`, `PUT /settings`
- **Controls (Table 5.38):**
  1. `numTuoiToiThieu` (int `>= 0` and `< numTuoiToiDa`; default `18`)
  2. `numTuoiToiDa` (int `> numTuoiToiThieu`; default `55`)
  3. `numThoiHanThe` (int `> 0` months; default `6`)
  4. `numKhoangCachNamXB` (int `>= 0` years; default `8`)
  5. `numSoSachMuonToiDa` (int `> 0` books; default `5`)
  6. `numSoNgayMuonToiDa` (int `> 0` days; default `4`)
  7. `numMucPhatMoiNgay` (int `[0, 9999999999]` VND/day; default `1000`, compatible with `THAMSO.GiaTri NUMERIC(12,2)`)
  8. `numTiLeBoiThuong` (decimal `[0, 999.99]`, max 2 decimals, hint `"1 = 100%"`; default `1`)
  - Buttons: `butLuuThamSo` (updates `GiaTri` only; no add/delete), `butHuyThayDoi` (restores original snapshot), `butQuayLai` (-> MH02); Banner: `lblThongBao` (green success, amber-orange `"Không có thay đổi"`, red error).
- **Events (Table 5.39):**
  - **onLoad:** Check YC11; load all 8 parameters and store original snapshot.
  - **onChange / Enter:** Clear error; `Enter` triggers `butLuuThamSo`.
  - **onClick (`butLuuThamSo`):** Validate all 8 bounds -> compare to snapshot (if identical -> show amber `"Không có thay đổi"` without calling API) -> `PUT /settings` -> if server reports `changed: false` (concurrent edit) -> sync snapshot & show amber `"Không có thay đổi"`; on `changed: true` -> update snapshot & show green `"Cập nhật qui định thành công"`.
  - **onClick (`butHuyThayDoi`):** Restore all 8 inputs from snapshot and hide `lblThongBao`.

---

### MH20–MH28 — Master Catalog Management (Reader Types, Genres, Authors)

All three master catalogs follow the exact same 3-screen CRUD pattern (List + Inline Add, Dedicated Edit, Dedicated Delete Confirmation with `ON DELETE RESTRICT` hard delete).

| Catalog | List + Add Screen | Edit Screen | Delete Screen | DB Table & Field | Max Len | FK Reference Table |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **Reader Types** | **MH20** `/settings/reader-types` | **MH21** `/settings/reader-types/:id/edit` | **MH22** `/settings/reader-types/:id/delete` | `LOAIDOCGIA.TenLoaiDocGia` | 50 | `DOCGIA` |
| **Genres** | **MH23** `/settings/genres` | **MH24** `/settings/genres/:id/edit` | **MH25** `/settings/genres/:id/delete` | `THELOAI.TenTheLoai` | 50 | `DAUSACH` |
| **Authors** | **MH26** `/settings/authors` | **MH27** `/settings/authors/:id/edit` | **MH28** `/settings/authors/:id/delete` | `TACGIA.TenTacGia` | 100 | `CTTACGIA` |

#### List + Add Screens (MH20 Tables 5.40–5.41, MH23 Tables 5.46–5.47, MH26 Tables 5.52–5.53)
- **Controls:**
  - Inline add input + button: `txtTenLoaiDocGiaMoi`/`butThemLoaiDocGia` (MH20), `txtTenTheLoaiMoi`/`butThemTheLoai` (MH23), `txtTenTacGiaMoi`/`butThemTacGia` (MH26).
  - **MH26 extra search filter:** `txtTimTacGia` (`<= 100` chars, real-time case-insensitive filter across >= 100 authors, resets to page 1, renumbers `STT` from 1, shows `"Không tìm thấy tác giả phù hợp"` when 0 matches). `tblTacGia` supports pagination or smooth virtual scrolling for >= 100 rows.
  - Data table (`tblLoaiDocGia`, `tblTheLoai`, `tblTacGia`): `"STT"`, ID column, Name column, `"Thao tác"` (`butSua`, `butXoa`).
  - `butQuayLai` (-> MH02), `lblThongBao` (displays flash from Edit/Delete and clears it after display).
- **Add Flow:** Trim input, check non-empty and `<= maxLen` -> `POST /catalogs/...` -> on `409` show duplicate name error -> on `201` clear input, reload table (re-applying `txtTimTacGia` on MH26), show green `"Đã thêm loại độc giả mới"` / `"Đã thêm thể loại mới"` / `"Đã thêm tác giả mới"`.

#### Dedicated Edit Screens (MH21 Tables 5.42–5.43, MH24 Tables 5.48–5.49, MH27 Tables 5.54–5.55)
- **Controls:** Read-only ID (`lblMaLoaiDocGia` / `lblMaTheLoai` / `lblMaTacGia`), editable name (`txtTenLoaiDocGia` / `txtTenTheLoai` / `txtTenTacGia`), `butLuu`, `butHuy`, `lblThongBao`.
- **Flow:** Validate positive int `:id` -> load item (`404` -> redirect back to list with `"Không tìm thấy ..."`). Save snapshot. On `butLuu` (or `Enter`): trim & validate length; if unchanged from snapshot -> redirect to parent list with amber flash `"Không có thay đổi"`; else `PUT /catalogs/.../:id` (`409` duplicate -> stay with red error; `404` -> redirect list with `"... không còn tồn tại"`; `200` -> redirect list with green flash `"Cập nhật ... thành công"`).

#### Dedicated Delete Screens (MH22 Tables 5.44–5.45, MH25 Tables 5.50–5.51, MH28 Tables 5.56–5.57)
- **Controls:** Read-only ID & Name, reference count label (`lblSoDocGiaThamChieu` / `lblSoDauSachThamChieu`), warning banner `lblCanhBaoXoa`, `butXacNhanXoa` (enabled ONLY when `reference_count == 0`), `butHuy`, `lblThongBao`.
- **Flow:** Fetch item with `COUNT` of referencing rows -> if `reference_count > 0`, show blocked notice and disable `butXacNhanXoa`; else show permanent-delete warning and enable `butXacNhanXoa`. On `DELETE /catalogs/.../:id`:
  - `409` (concurrent reference added): refresh reference count & warning, show red `"Không thể xóa ... đang được ... tham chiếu"`, disable `butXacNhanXoa`.
  - `404`: redirect list with `"... không còn tồn tại"`.
  - `200`: redirect list with green `"Xóa ... thành công"`.

---

## Module 6: Account & Permission Management ("Tài khoản & Phân quyền" — YC12)

### MH29 — Account Management ("Màn hình Quản lý tài khoản")
- **Route:** `/admin/accounts` | **Permission:** YC12 | **Form:** BM12 | **APIs:** `GET /groups`, `GET /accounts`
- **Controls (Table 5.58):**
  - `txtTimTaiKhoan` (`<= 100` chars, filters `TenDangNhap` or `HoTen` case-insensitively), `cboLocNhom` (`"Tất cả"` + `nhomnguoidung`).
  - `butThemTaiKhoan` (-> MH30), `butQuayLai` (-> MH02).
  - `tblDanhSachTaiKhoan`: `"STT"`, `"Tên Đăng Nhập"`, `"Họ Và Tên"`, `"Nhóm Người Dùng"`, `"Thao tác"` (`butSua` -> MH31, `butXoa` -> MH32; **`butXoa` is disabled on the currently logged-in user's row**). Pass `encodeURIComponent(username)` in URLs.
  - `lblThongBao`: Account count, `"Không tìm thấy tài khoản phù hợp"`, or flash from MH30/MH31/MH32.
- **Events (Table 5.59):** Load groups & accounts on mount; filter client-side or via query while keeping `STT` from 1 and preserving disabled `butXoa` on own row.

---

### MH30 — Add Account ("Màn hình Thêm mới tài khoản")
- **Route:** `/admin/accounts/new` | **Permission:** YC12 | **Form/Rule:** BM12, "QĐ12" | **APIs:** `GET /groups`, `POST /accounts`
- **Controls (Table 5.60):**
  - `txtHoTen` (required, trimmed, `<= 100` chars), `cboNhomNguoiDung` (required, unselected by default).
  - `txtTenDangNhap` (required, `<= 50` chars, case-sensitive, **not `"."` or `".."`, no whitespace, and no forbidden chars `/`, `?`, `#`, `%`, `"\\"`**).
  - `txtMatKhau` + `butHienAnMatKhau` (required, `6..128` chars, non-blank, untrimmed, no `\x00`, masked).
  - `txtXacNhanMatKhau` + `butHienAnXacNhan` (required, exact match to `txtMatKhau`, untrimmed, masked).
  - `butTaoTaiKhoan`, `butHuy` (-> MH29), `lblThongBao`.
- **Events (Table 5.61):** Validate all rules -> `POST /accounts` -> if `MaNhom` was deleted concurrently (`404`/`400`), reload `cboNhomNguoiDung` & show error; if `409` duplicate username -> show error; on `201` -> redirect to MH29 with green flash `"Thêm mới tài khoản thành công"`.

---

### MH31 — Edit Account ("Màn hình Sửa thông tin tài khoản")
- **Route:** `/admin/accounts/:username/edit` | **Permission:** YC12 | **APIs:** `GET /groups`, `GET /accounts/:username`, `PUT /accounts/:username`
- **Controls (Table 5.62):**
  - `lblTenDangNhap` (read-only natural PK).
  - `txtHoTen` (required, trimmed, `<= 100`).
  - `cboNhomNguoiDung` (locked read-only if `is_self == true` OR `is_last_admin == true`, with clear explanatory hint).
  - Optional admin password reset (for **other** accounts ONLY; **hidden/disabled when `is_self == true`** with hint to use MH03): `txtMatKhauMoi`, `butHienAnMatKhauMoi`, `txtXacNhanMatKhauMoi`, `butHienAnXacNhan`.
  - `butLuuCapNhat`, `butHuy` (-> MH29), `lblThongBao`.
- **Events (Table 5.63):**
  - **onLoad:** Decode `:username` (missing -> MH29); fetch groups & `GET /accounts/:username` (`404` -> MH29 `"Không tìm thấy tài khoản"`). Apply `is_self` and `is_last_admin` locks.
  - **onClick (`butLuuCapNhat`):** Validate `HoTen`, `MaNhom`, and optional `new_password` (if either reset box non-empty, require `6..128` non-blank untrimmed chars with no `\x00` & exact confirmation match). Call `PUT /accounts/:username`. On `409` (e.g., `"Không thể hạ quyền tài khoản Quản trị viên cuối cùng"`) -> show red error. On `200` -> if `is_self`, sync updated `HoTen` in auth header immediately, then navigate to MH29 with green flash `"Cập nhật tài khoản thành công"`.

---

### MH32 — Delete Account ("Màn hình Xóa tài khoản")
- **Route:** `/admin/accounts/:username/delete` | **Permission:** YC12 | **APIs:** `GET /accounts/:username`, `DELETE /accounts/:username`
- **Controls (Table 5.64):**
  - Read-only: `lblTenDangNhap`, `lblHoTen`, `lblNhomNguoiDung`.
  - `lblCanhBaoXoa` (Alert): Permanent delete warning (notes slip tables have no FK to `taikhoan`), OR blocked notice if `is_self == true` or `is_last_admin == true`.
  - `butXacNhanXoa` (Button): Enabled ONLY when `!is_self && !is_last_admin`.
  - `butHuy` (-> MH29), `lblThongBao`.
- **Events (Reconstructed for Table 5.65):**
  > *Report Note:* Table 5.65 body rows were omitted on report pages 203–204 (PDF pages 211–212). The event workflow below is reconstructed strictly from Table 5.64, Section 4.1.12, Section 4.4.21, and sibling confirmation screens (MH07/MH36).
  1. **onLoad:** Check auth (`-> MH01`), YC12 (`-> MH02`), and non-empty `:username` (missing `-> MH29`). Disable `butXacNhanXoa` while loading. Call `GET /accounts/:username` (`404` -> MH29 `"Không tìm thấy tài khoản"`; `5xx` -> red error, keep disabled). Populate labels. If `is_self` -> show blocked message (`"Không thể xóa tài khoản đang đăng nhập"`) on `lblCanhBaoXoa` and keep `butXacNhanXoa` disabled. Else if `is_last_admin` -> show blocked message (`"Không thể xóa tài khoản Quản trị viên cuối cùng"`) and keep `butXacNhanXoa` disabled. Else show permanent delete warning and enable `butXacNhanXoa`.
  2. **onClick (`butXacNhanXoa`):** Disable temporarily and call `DELETE /accounts/:username`. Backend checks YC12, rejects self-deletion, locks Admin accounts in `taikhoan` (`FOR UPDATE`) inside transaction to preserve at least 1 Admin, and hard-deletes row. On `404` -> MH29 `"Tài khoản không còn tồn tại"`. On `400`/`409` -> show red error on `lblThongBao`, update `lblCanhBaoXoa`, keep `butXacNhanXoa` disabled. On `5xx` -> show red error and re-enable. On `200` -> navigate to MH29 with green flash `"Xóa tài khoản thành công"`.
  3. **onClick (`butHuy`):** Navigate back to MH29.

---

### MH33 — User Group Management ("Màn hình Quản lý nhóm người dùng")
- **Route:** `/admin/groups` | **Permission:** YC12 | **API:** `GET /groups`
- **Controls (Table 5.66):** `butThemNhom` (-> MH34), `butQuayLai` (-> MH02), `tblDanhSachNhom` (`"STT"`, `"Mã Nhóm"`, `"Tên Nhóm"`, `"Số Tài Khoản"`, `"Thao tác"` with `butPhanQuyen` -> MH35 and `butXoaNhom` -> MH36 disabled for `"Quản trị viên"`), `lblThongBao`.
- **Events (Table 5.67):** Load groups ordered by `MaNhom ASC`, display flash from MH34/MH35/MH36 if present.

---

### MH34 — Add User Group ("Màn hình Thêm mới nhóm người dùng")
- **Route:** `/admin/groups/new` | **Permission:** YC12 | **APIs:** `GET /functions`, `POST /groups`
- **Controls (Table 5.68):** `txtTenNhom` (required, trimmed/collapsed, `<= 50` chars, case-insensitive unique), `lblGhiChuQuyen` (note explaining that permissions may be selected immediately or left empty at 0 permissions and edited later in MH35), optional initial permission selector (`chkChucNang` checkbox grid of all 12 `chucnang` entries defaulting to unchecked, plus `butChonTatCa`, `butBoChonTatCa`, and fallback retry `butThuTaiLaiChucNang` if `GET /functions` fails), `butTaoNhom`, `butHuy` (-> MH33), `lblThongBao`.
- **Events (Table 5.69):** Load all 12 functions from `GET /functions` on mount (if loading fails, show retry warning while still allowing 0-permission group creation). Validate non-empty `<= 50` (`Enter` submits) -> `POST /groups` with `{ name, permission_ids }` -> on `400`/`409` show error while preserving typed name and checked permissions; on `201` redirect to MH33 with green flash `"Đã thêm nhóm người dùng mới"`.

---

### MH35 — Assign Group Permissions ("Màn hình Phân quyền nhóm người dùng")
- **Route:** `/admin/groups/:id/permissions` | **Permission:** YC12 | **APIs:** `GET /functions`, `GET /groups/:id`, `PUT /groups/:id/permissions`
- **Controls (Table 5.70):**
  - Read-only: `lblMaNhom`, `lblTenNhom`.
  - `chkChucNang` (CheckboxList of all 12 functions from `chucnang`, Table 2.20). **Lock Rule:** For `"Quản trị viên"` OR caller's own group (`is_admin_group || is_current_user_group`), function `12` (`"Quản lý tài khoản và phân quyền"`) MUST remain checked and disabled (locked).
  - `butChonTatCa` (checks all 12), `butBoChonTatCa` (unchecks all unlocked items, preserving locked YC12 if applicable), `butLuuPhanQuyen`, `butHuy` (-> MH33), `lblThongBao`.
- **Events (Table 5.71):**
  - **onLoad:** Validate positive int `:id`; disable all action buttons until data loads (`404` -> MH33 `"Không tìm thấy nhóm người dùng"`). Populate `chkChucNang` and lock YC12 if `is_admin_group || is_current_user_group`.
  - **onClick (`butLuuPhanQuyen`):** Send `PUT /groups/:id/permissions` with deduplicated `permission_ids` (`[]` allowed for non-Admin/non-self groups). Backend locks group row (`FOR UPDATE`), replaces `phanquyen` atomically. On `200`: if `is_current_user_group`, immediately call `GET /auth/me` to resync MH02 menu; redirect to MH33 with green flash `"Cập nhật phân quyền nhóm người dùng thành công"`.

---

### MH36 — Delete User Group ("Màn hình Xóa nhóm người dùng")
- **Route:** `/admin/groups/:id/delete` | **Permission:** YC12 | **APIs:** `GET /groups/:id`, `DELETE /groups/:id`
- **Controls (Table 5.72):** Read-only `lblMaNhom`, `lblTenNhom`, `lblSoTaiKhoanThuocNhom`; `lblCanhBaoXoa` (warns of `ON DELETE CASCADE` on `phanquyen` if deletable, or blocked notice if `"Quản trị viên"` or `account_count > 0`); `butXacNhanXoa` (enabled ONLY when `!is_admin_group && account_count == 0`); `butHuy` (-> MH33); `lblThongBao`.
- **Events (Table 5.73):**
  - **onLoad:** Validate `:id`, fetch `GET /groups/:id` (`404` -> MH33 `"Không tìm thấy nhóm người dùng"`), gate `butXacNhanXoa`.
  - **onClick (`butXacNhanXoa`):** Call `DELETE /groups/:id`. On `400`/`409` -> refresh `lblSoTaiKhoanThuocNhom` & `lblCanhBaoXoa`, show red error, keep button disabled. On `404` -> MH33 `"Nhóm người dùng không còn tồn tại"`. On `200` -> MH33 with green flash `"Xóa nhóm người dùng thành công"`.
