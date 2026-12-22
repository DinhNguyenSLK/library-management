# Navigation Map & Auth/Shell Screens (MH01–MH03)

## 1. Master 36-Screen Route Index (Table 5.1)

Every screen in Chapter 5 has its own dedicated React Router route matching Figure 5.1 1-to-1.

| ID | Route | Report Screen Title | Permission | Module | Spec File |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **MH01** | `/login` | "Màn hình Đăng nhập" | Public | Auth | This file |
| **MH02** | `/` | "Màn hình Chính" | Logged-in | Shell | This file |
| **MH03** | `/change-password` | "Màn hình Đổi mật khẩu" | Logged-in | Auth | This file |
| **MH04** | `/readers` | "Màn hình Tra cứu độc giả" | YC3 | Readers | [screens-readers-books.md](screens-readers-books.md) |
| **MH05** | `/readers/new` | "Màn hình Lập thẻ độc giả" | YC1 | Readers | [screens-readers-books.md](screens-readers-books.md) |
| **MH06** | `/readers/:id/edit` | "Màn hình Sửa thông tin độc giả" | YC3 | Readers | [screens-readers-books.md](screens-readers-books.md) |
| **MH07** | `/readers/:id/delete` | "Màn hình Xóa độc giả" | YC3 | Readers | [screens-readers-books.md](screens-readers-books.md) |
| **MH08** | `/readers/renew` | "Màn hình Gia hạn thẻ độc giả" | YC2 | Readers | [screens-readers-books.md](screens-readers-books.md) |
| **MH09** | `/books` | "Màn hình Tra cứu sách" | YC5 | Books | [screens-readers-books.md](screens-readers-books.md) |
| **MH10** | `/books/:copyId/retire` | "Màn hình Ghi nhận sách ngừng lưu hành trong kho" | YC9 | Books | [screens-readers-books.md](screens-readers-books.md) |
| **MH11** | `/books/titles/new` | "Màn hình Thêm mới đầu sách" | YC4 | Books | [screens-readers-books.md](screens-readers-books.md) |
| **MH12** | `/books/receipts/new` | "Màn hình Lập phiếu nhập sách" | YC4 | Books | [screens-readers-books.md](screens-readers-books.md) |
| **MH13** | `/circulation/borrows/new` | "Màn hình Lập phiếu mượn sách" | YC6 | Circulation | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH14** | `/circulation/returns/new` | "Màn hình Lập phiếu trả sách" | YC7 (+YC9) | Circulation | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH15** | `/circulation/returns/loss-form` & `/circulation/loss-records/:recordId` | "Màn hình Phiếu ghi nhận sách mất, hư hỏng" | YC7 & YC9 | Circulation | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH16** | `/circulation/fines/new` | "Màn hình Lập phiếu thu tiền phạt" | YC8 | Circulation | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH17** | `/reports/borrows-by-genre` | "Màn hình Báo cáo thống kê tình hình mượn sách theo thể loại" | YC10 | Reports | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH18** | `/reports/overdue-books` | "Màn hình Báo cáo thống kê sách trả trễ" | YC10 | Reports | [screens-circulation-reports.md](screens-circulation-reports.md) |
| **MH19** | `/settings/parameters` | "Màn hình Thay đổi tham số qui định" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH20** | `/settings/reader-types` | "Màn hình Quản lý loại độc giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH21** | `/settings/reader-types/:id/edit` | "Màn hình Sửa loại độc giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH22** | `/settings/reader-types/:id/delete` | "Màn hình Xóa loại độc giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH23** | `/settings/genres` | "Màn hình Quản lý thể loại" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH24** | `/settings/genres/:id/edit` | "Màn hình Sửa thể loại" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH25** | `/settings/genres/:id/delete` | "Màn hình Xóa thể loại" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH26** | `/settings/authors` | "Màn hình Quản lý tác giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH27** | `/settings/authors/:id/edit` | "Màn hình Sửa tác giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH28** | `/settings/authors/:id/delete` | "Màn hình Xóa tác giả" | YC11 | Settings | [screens-admin.md](screens-admin.md) |
| **MH29** | `/admin/accounts` | "Màn hình Quản lý tài khoản" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH30** | `/admin/accounts/new` | "Màn hình Thêm mới tài khoản" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH31** | `/admin/accounts/:username/edit` | "Màn hình Sửa thông tin tài khoản" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH32** | `/admin/accounts/:username/delete` | "Màn hình Xóa tài khoản" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH33** | `/admin/groups` | "Màn hình Quản lý nhóm người dùng" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH34** | `/admin/groups/new` | "Màn hình Thêm mới nhóm người dùng" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH35** | `/admin/groups/:id/permissions` | "Màn hình Phân quyền nhóm người dùng" | YC12 | Admin | [screens-admin.md](screens-admin.md) |
| **MH36** | `/admin/groups/:id/delete` | "Màn hình Xóa nhóm người dùng" | YC12 | Admin | [screens-admin.md](screens-admin.md) |

---

## 2. Screen Navigation Graph (Figure 5.1)

```mermaid
flowchart TD
  MH01["MH01: Login"] <-->|"Auth / Logout & 401"| MH02["MH02: Main Dashboard & Fixed Nav"]
  MH02 <--> MH03["MH03: Change Password"]

  MH02 --> MH04["MH04: Search Readers"]
  MH02 --> MH05["MH05: Create Reader"]
  MH02 --> MH08["MH08: Renew Card"]
  MH04 --> MH05
  MH04 --> MH06["MH06: Edit Reader"]
  MH04 --> MH07["MH07: Delete Reader"]
  MH04 --> MH08
  MH04 -->|"Has Debt + YC8"| MH16["MH16: Fine Receipt"]

  MH02 --> MH09["MH09: Search Books"]
  MH02 --> MH11["MH11: Add Book Title"]
  MH02 --> MH12["MH12: Book Receipt"]
  MH09 -->|"Stock Damaged + YC9"| MH10["MH10: Retire Copy"]
  MH09 --> MH11
  MH09 --> MH12
  MH11 <-->|"Pass MaDauSach / Quick Add"| MH12

  MH02 --> MH13["MH13: Borrow Slip"]
  MH02 --> MH14["MH14: Return Slip"]
  MH02 --> MH16
  MH14 <-->|"Lost/Damaged BM9"| MH15["MH15: Loss/Damage Form"]
  MH14 -->|"TongNoMoi > 0 + YC8"| MH16

  MH02 --> MH17["MH17: Report BM10.1"]
  MH02 --> MH18["MH18: Report BM10.2"]

  MH02 --> MH19["MH19: Parameters"]
  MH02 --> MH20["MH20: Reader Types"] --> MH21["MH21: Edit"] & MH22["MH22: Delete"]
  MH02 --> MH23["MH23: Genres"] --> MH24["MH24: Edit"] & MH25["MH25: Delete"]
  MH02 --> MH26["MH26: Authors"] --> MH27["MH27: Edit"] & MH28["MH28: Delete"]

  MH02 --> MH29["MH29: Accounts"] --> MH30["MH30: Add"] & MH31["MH31: Edit"] & MH32["MH32: Delete"]
  MH02 --> MH33["MH33: User Groups"] --> MH34["MH34: Add"] & MH35["MH35: Permissions"] & MH36["MH36: Delete"]
```

---

## 3. MH01 — Login ("Màn hình Đăng nhập")
- **Route:** `/login` | **Form/Rule:** BM12, "QĐ12" | **API:** `GET /auth/me`, `POST /auth/login`
- **Controls (Table 5.2):**
  - `lblTieuDe` (Label): Fixed title `"QUẢN LÝ THƯ VIỆN"` and subtitle `"Đăng nhập hệ thống"`.
  - `txtTenDangNhap` (Textbox): Required, `VARCHAR(50)`, trims leading/trailing spaces.
  - `txtMatKhau` (Password): Required, masked by default, **no trimming**.
  - `butHienAnMatKhau` (Icon Button): Toggles password visibility.
  - `butDangNhap` (Button): Disabled while submitting.
  - `lblThongBaoLoi` (Label): Hidden by default; red error text.
- **Events (Table 5.3):**
  1. **onLoad:** Check active session via `GET /auth/me`; if valid -> redirect to MH02 (`/`). Otherwise clear inputs, mask password, focus `txtTenDangNhap`; if redirected from HTTP `401`, display `"Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"`.
  2. **onChange (`txtTenDangNhap` / `txtMatKhau`):** Clear `lblThongBaoLoi`. `Enter` triggers `butDangNhap` if enabled.
  3. **onClick (`butHienAnMatKhau`):** Toggle `password`/`text` type and eye icon.
  4. **onClick (`butDangNhap`):** Validate trimmed `txtTenDangNhap` (1..50 chars) and non-empty `txtMatKhau`. Call `POST /auth/login`. On `401`, show generic `"Tên đăng nhập hoặc mật khẩu không đúng"`, clear & re-mask `txtMatKhau`, focus `txtMatKhau`, re-enable button. On `5xx`, show error and re-enable. On `200`, store auth user + permissions in context and navigate to MH02 (`/`).

---

## 4. MH02 — Main Dashboard & Vertical Sidebar Navigation ("Màn hình Chính")
- **Route:** `/` | **Rule:** Table 2.20, "QĐ12" | **API:** `GET /auth/me`, `GET /dashboard/summary`, `POST /auth/logout`
- **Layout Architecture:** Fixed left Forest Emerald (`#2D7A62`) vertical sidebar (`w-[276px]` expanded, collapsible to `w-[74px]` icon rail with flyout submenus, mobile slide-over drawer `< lg`) paired with a minimal white sticky top utility bar (breadcrumb trail + right-side user identity pill).
- **Controls (Table 5.4):**
  - `lblNguoiDung` (Label/Trigger): Compact top-bar user identity pill with initials avatar, `HoTen`, `TenNhom`, and quick account menu.
  - `mnuTrangChu` (Sidebar Item): Visible to all logged-in users -> `/`, displaying active translucent pill and white dot indicator.
  - `mnuQuanLyDocGia` (Accordion / Rail Flyout): Shown if user has ANY of YC1, YC2, YC3; sub-items gated individually: `"Tra cứu độc giả"` (MH04, YC3), `"Lập thẻ độc giả"` (MH05, YC1), `"Gia hạn thẻ độc giả"` (MH08, YC2).
  - `mnuQuanLySach` (Accordion / Rail Flyout): Shown if ANY of YC4, YC5; sub-items: `"Tra cứu sách"` (MH09, YC5), `"Thêm mới đầu sách"` (MH11, YC4), `"Lập phiếu nhập sách"` (MH12, YC4).
  - `mnuMuonTraThuPhat` (Accordion / Rail Flyout): Shown if ANY of YC6, YC7, YC8; sub-items: `"Lập phiếu mượn sách"` (MH13, YC6), `"Lập phiếu trả sách"` (MH14, YC7), `"Lập phiếu thu tiền phạt"` (MH16, YC8). *(YC9 is accessed via MH14/MH15 when YC7+YC9, and MH09/MH10 when YC5+YC9.)*
  - `mnuBaoCao` (Accordion / Rail Flyout): Shown if YC10; sub-items: `"Báo cáo mượn sách theo thể loại"` (MH17), `"Báo cáo sách trả trễ"` (MH18).
  - `mnuQuiDinh` (Accordion / Rail Flyout): Shown if YC11; sub-items: `"Thay đổi tham số qui định"` (MH19), `"Quản lý loại độc giả"` (MH20), `"Quản lý thể loại"` (MH23), `"Quản lý tác giả"` (MH26).
  - `mnuTaiKhoanPhanQuyen` (Accordion / Rail Flyout): Shown if YC12; sub-items: `"Quản lý tài khoản"` (MH29), `"Quản lý nhóm người dùng"` (MH33).
  - `butDoiMatKhau` (Sidebar Footer Button): Always visible -> MH03 (`/change-password`).
  - `butDangXuat` (Sidebar Footer Pill Button): Always visible; opens `dlgXacNhanDangXuat`.
  - `lblThongKeNhanh` (KPI Panel): 4 dot-formatted non-negative integer Flat 2.0 cards:
    1. Total readers (`COUNT(*) FROM docgia`)
    2. Circulating copies (`COUNT(*) FROM cuonsach WHERE TinhTrang <> :retired`, where `:retired = "Ngừng lưu hành"`)
    3. Currently borrowed copies (`COUNT(*) FROM cuonsach WHERE TinhTrang = :borrowed`, where `:borrowed = "Đang được mượn"`)
    4. Currently overdue copies (`COUNT(*) FROM ctmuon JOIN phieumuon WHERE MaPhieuTra IS NULL AND HanTra < today`)
  - **Pure-UI Circulation Overview Card (`"Tình trạng lưu thông kho sách"`):** Client-only SVG ring chart and horizontal breakdown bars derived strictly from the 4 `/dashboard/summary` counts (available vs. on-time borrowed vs. overdue share; zero extra API calls).
  - 4 Shortcut Buttons (permission-gated): `butLoiTatMuonSach` (YC6 -> MH13), `butLoiTatTraSach` (YC7 -> MH14), `butLoiTatTraCuuSach` (YC5 -> MH09), `butLoiTatTraCuuDocGia` (YC3 -> MH04).
  - `dlgXacNhanDangXuat` (Modal): `"Bạn có chắc chắn muốn đăng xuất?"` with `butXacNhanDangXuat` and `butHuyDangXuat`.
  - `lblThongBao` (Label): Hidden by default; red banner for `403` redirects or KPI load failures.
- **Events (Table 5.5):**
  1. **onLoad:** Verify auth (`401` -> MH01); render `HoTen`/`TenNhom`; if redirected with `403` flash, display red alert and call `GET /auth/me` to resync menu; call `GET /dashboard/summary`.
  2. **onClick (`mnuTrangChu`):** Navigate to `/`, clear `lblThongBao`, refetch dashboard KPIs.
  3. **onClick (any menu item / shortcut):** Check permission & navigate; `401` -> MH01, `403` -> red banner + resync menu.
  4. **onClick (`butDoiMatKhau`):** Navigate to MH03.
  5. **onClick (`butDangXuat`):** Open `dlgXacNhanDangXuat`.
  6. **onClick (`butXacNhanDangXuat` / `butHuyDangXuat`):** Cancel closes modal; Confirm calls `POST /auth/logout`, clears client auth/query cache, navigates to MH01.

---

## 5. MH03 — Change Password ("Màn hình Đổi mật khẩu")
- **Route:** `/change-password` | **Form/Rule:** BM12, "QĐ12" (all logged-in users) | **API:** `PUT /auth/change-password`
- **Controls (Table 5.6):**
  - `lblTenDangNhap` (Label): Read-only current `TenDangNhap`.
  - `txtMatKhauCu` (Password) + `butHienAnMatKhauCu` (Icon): Required, untrimmed, masked.
  - `txtMatKhauMoi` (Password) + `butHienAnMatKhauMoi` (Icon): Required, `>= 6` chars, not all whitespace, untrimmed, masked.
  - `txtXacNhanMatKhauMoi` (Password) + `butHienAnXacNhan` (Icon): Required, exact match to `txtMatKhauMoi`, untrimmed, masked.
  - `butLuuMatKhau` (Button): Disabled while submitting.
  - `butHuy` (Button): Clears fields and returns to MH02.
  - `lblThongBao` (Label): Green on success, red on error.
- **Events (Table 5.7):**
  1. **onLoad:** Check auth (`401` -> MH01), fill `lblTenDangNhap`, clear & mask all 3 password boxes, focus `txtMatKhauCu`.
  2. **onChange:** Show inline warning on `lblThongBao` if `txtMatKhauMoi` is `< 6` chars / blank or `txtXacNhanMatKhauMoi` mismatches; `Enter` triggers `butLuuMatKhau`.
  3. **onClick (eye icons):** Toggle masking independently per field.
  4. **onClick (`butLuuMatKhau`):** Validate all 3 fields non-empty, `txtMatKhauMoi.length >= 6`, `txtMatKhauMoi.trim() !== ""`, confirmation exact match. Call `PUT /auth/change-password`. On wrong old password -> show `"Mật khẩu cũ không đúng"`, clear & focus `txtMatKhauCu`. On `200` -> show green `"Đổi mật khẩu thành công"`, clear & re-mask all 3 fields, reset eye icons.
  5. **onClick (`butHuy`):** Clear fields, navigate to MH02.
