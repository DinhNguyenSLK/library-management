# Design System & Global UI Standards

Shared visual design, interaction patterns, formatting conventions, and global error handling applied consistently across all 36 screens (`MH01`–`MH36`).

## 1. Visual Direction & Layout Shell (Clean Minimalism / Flat 2.0)
- **Aesthetic:** Clean Minimalism / Flat 2.0 workspace built for 8-hour/day counter ergonomics (`1366 x 768` minimum desktop viewport, optimized for `1440 x 900`, responsive down to tablet/mobile). Subtle `1px` borders, soft corner rounding (`rounded-xl` cards, `rounded-lg` inputs/buttons), ultra-soft ambient elevation shadows, generous whitespace, and crisp text contrast eliminate glare and eye fatigue across dense data tables and transaction forms.
- **Typography:** Vietnamese-complete sans-serif font (`Be Vietnam Pro` with full Latin Extended / Vietnamese glyphs) for crisp diacritics; tabular numerals (`font-variant-numeric: tabular-nums`) on all IDs, dates, counts, percentages, and VND currency columns.
- **Color Palette (Single Primary Accent + Semantic Tokens):**
  - **Primary / Brand (Single Accent):** Deep Forest Emerald (`#2D7A62`, hover `#23614E`, deep `#1B4D3E`, soft tint `#ECF6F2`, border tint `#BFE0D4`) reserved exclusively for the vertical sidebar identity, active navigation indicators, primary CTA submit buttons, focus rings, and positive highlighted values.
  - **Surface / Canvas:** Ultra-light cool gray canvas (`#F8FAFC`) hosting crisp pure-white (`#FFFFFF`) card containers with thin `1px` borders (`border-slate-200/90`) and soft ambient card shadows (`--shadow-flat-card`).
  - **Feedback Banner (`lblThongBao` / `lblThongBaoLoi` / `lblCanhBaoXoa` / `lblCanhBaoNgung`):**
    - Neutral info / Policy notice: Soft emerald-tinted callout (`bg-[#F2F9F6] border-[#C7E3D8] text-slate-700`) with info icon; list result counts sit inline inside table card headers to prevent redundant card stacking.
    - Success (created/updated/deleted/exported): Soft emerald (`bg-emerald-50/85 border-emerald-200/90 text-emerald-800`)
    - Warning / No-change / Confirmation: Warm amber (`bg-amber-50/85 border-amber-200/90 text-amber-900`)
    - Error / Blocked deletion / Validation failure: Soft red (`bg-red-50/85 border-red-200/90 text-red-700`)
  - **Semantic Status & Context Cues:**
    - Book Copy Status Badges (`CUONSACH.TinhTrang`): `"Có thể mượn"` (Emerald), `"Đang được mượn"` (Sky Blue), `"Ngừng lưu hành"` (Neutral Slate).
    - Page Header Icon Tones: Soft emerald (`default`) for standard workflows, soft red (`danger`) on permanent deletion screens (`MH07`, `MH22`, `MH25`, `MH28`, `MH32`, `MH36`), and soft amber (`warning`) on copy retirement (`MH10`).
    - Financial / Debt Emphasis: Positive debt or remaining balance > 0 uses neutral/red semantic cues (`text-red-700`); emerald highlight is reserved for settled `0 đồng` balances or extended card validity.
- **Persistent Vertical Sidebar Application Shell (`MH02`–`MH36`):**
  - Left vertical Forest Emerald sidebar (`w-[276px]` expanded, collapsible to `w-[74px]` icon rail with flyout `<DropdownMenu>` submenus, plus mobile slide-over drawer `< lg`) stays fixed across all authenticated screens (`MH02`–`MH36`). Hidden on `MH01` (Login) and hidden during `@media print` (`print:hidden`).
  - Collapsible permission-driven accordion groups automatically expand the active module, displaying crisp white active sub-item pills with an emerald dot indicator; sticky bottom footer houses `"Đổi mật khẩu"` (`butDoiMatKhau`) and a calm translucent pill `"Đăng xuất"` (`butDangXuat`).
  - Minimal sticky top utility bar (`h-16 bg-white/95 border-b border-slate-200/85`) displays a 2- or 3-level breadcrumb trail on the left and a compact user identity pill (`lblNguoiDung`) with initials avatar and role label on the right.
  - Main workspace container (`max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-7`) with unified `<PageHeader>` (semantic icon tile, Vietnamese title, inline screen/form badge, and right-aligned action buttons) and flush-table cards (`table-flush`) to avoid double borders.

## 2. Control Naming & shadcn/ui Component Mapping (Section 5.3)

Preserve report control IDs as `id` / `data-testid` attributes for traceability and E2E testing:

| Prefix | Report Control Type | shadcn/ui / React Implementation |
| :--- | :--- | :--- |
| `but*` | Button / Icon Button | `<Button>` (single Forest Emerald primary CTA `default`, flat `outline`, `secondary`, `destructive`, `ghost`, `icon` variants; hairline `border-t` card footers) |
| `txt*` | Textbox / Password | `<Input type="text" \| "password">` with `rounded-lg`, thin border, crisp `#2D7A62` focus ring, and visibility toggle button for passwords |
| `cbo*` | Combobox / Searchable Autocomplete | `<Select>` (custom `appearance-none` with Lucide `ChevronDown` matching `<Input>`) for catalog/status lists; `<SearchableCombobox>` for searchable reader/author/title lookups |
| `dtp*` | DatePicker (`dd/MM/yyyy`) | Controlled `dd/MM/yyyy` masked input + Flat 2.0 calendar popover (converts cleanly to/from ISO `YYYY-MM-DD`) |
| `num*` | NumericInput | Controlled numeric input with `tabular-nums`, optional dot thousands formatting for VND, and `step` validation |
| `chk*` | Checkbox / CheckboxList | `<Checkbox>` with `#2D7A62` accent (and selectable Flat 2.0 cards with fixed-width `YC` badges on `MH35`) |
| `tbl*` | Table / DataGrid | `<Table>` with `table-flush` card integration, right-aligned numeric/currency columns, muted sequential `"STT"` starting at `1`, and compact single-line row actions |
| `lbl*` | Label / Read-only Panel | Read-only `<dl>` summary strips (`rounded-xl bg-slate-50/80`) / muted italic auto-assigned ID boxes / semantic `<Alert>` banners |
| `mnu*` | Menu / Sidebar Group | Collapsible vertical sidebar accordion groups (and right-side `<DropdownMenu>` flyouts when collapsed to icon rail) |
| `dlg*` | Dialog / Modal | `<AlertDialog>` / `<Dialog>` (`rounded-2xl` Flat 2.0 modal with soft backdrop blur) |

## 3. Vietnamese Formatting Standards (Table 2.21)
- **Dates:** Always display and accept `dd/MM/yyyy` (e.g., `22/10/2004`). Placeholder: `"dd/MM/yyyy"`. Invalid or empty computed dates display `"—"`.
- **Currency (VND):** Whole numbers formatted with dot thousands separator (`Intl.NumberFormat("vi-VN")`) + `" đồng"` suffix where shown as label text (e.g., `"30.000 đồng"`, `"0 đồng"`).
- **Percentages (BM10.1):** Two decimal places with comma decimal separator (`"0,00%"`, `"42,86%"`).
- **UI Copy Centralization:** Store all Vietnamese UI labels, buttons, statuses, and error strings in `frontend/src/constants/ui-strings.ts` (never scatter untranslated English UI labels in user-visible pages).

## 4. Global UX & Interaction Conventions
1. **Two-Layer Validation:** React performs fast preliminary validation (required fields, lengths, email format, `dd/MM/yyyy`, date bounds, parameter previews from `GET /settings`); FastAPI performs full authoritative validation and DB checks.
2. **In-Flight & Post-Save Locking:**
   - Every mutating button (`butDangNhap`, `butLapThe`, `butLuuCapNhat`, `butXacNhanXoa`, `butGiaHan`, `butLuuDauSach`, `butLuuPhieuNhap`, `butLapPhieuMuon`, `butLapPhieuTra`, `butLapPhieuThu`, etc.) MUST disable while the request is in flight (`isPending`).
   - Slip creation screens (`MH05`, `MH08`, `MH12`, `MH13`, `MH14`, `MH16`) lock inputs and disable the Submit button **after successful creation** to prevent duplicate slips and preserve print data; clicking `butLamMoi` unlocks and resets for the next transaction.
3. **Keyboard Efficiency:** Pressing `Enter` inside login, search, password, parameter, and single-field catalog add inputs submits the primary action when enabled.
4. **Flash Messages Across Navigation:** Dedicated Edit/Delete/Add screens (`MH06`, `MH07`, `MH10`, `MH21`, `MH22`, `MH24`, `MH25`, `MH27`, `MH28`, `MH30`–`MH32`, `MH34`–`MH36`) pass status messages back to their parent list screen via React Router navigation `state` (`{ flash: { type, message } }`), which renders on `lblThongBao` and clears on mount so browser refresh does not replay it.
5. **Global HTTP Error Handling (Section 5.3):**
   - `HTTP 401`: Clear local auth context + TanStack Query cache, redirect to `/login` (MH01) with `"Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"`.
   - `HTTP 403`: Redirect to `/` (MH02) with red alert `"Bạn không có quyền thực hiện chức năng này"` and trigger `GET /auth/me` to resync the navigation menu.
   - `HTTP 5xx` / Network Error: Show clear red error on `lblThongBao` (or `lblThongBaoLoi`) and ALWAYS re-enable temporarily disabled buttons.

## 5. Browser Print Layout Standards (`@media print` — Stream D5)
All 11 printable forms (`BM1`, `BM2`, `BM3`, `BM4`, `BM5`, `BM6`, `BM7`, `BM8`, `BM9`, `BM10.1`, `BM10.2`) use a shared `<PrintSheet>` wrapper:
- Hidden on screen (`hidden print:block`); vertical sidebar, top utility header, filters, buttons, banners, and table `"Thao tác"` columns carry `print:hidden`.
- Clean black-on-white serif/sans table typography with library header (`"THƯ VIỆN — QUẢN LÝ THƯ VIỆN"`), form code (`BM1`..`BM10.2`), form title, exact report columns/fields, and signature footer where appropriate.
- `@page { size: A4; margin: 15mm; }` to guarantee clean printing across Chrome and Firefox.
