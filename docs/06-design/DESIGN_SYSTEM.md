# Design System & Global UI Standards

Shared visual design, interaction patterns, formatting conventions, and global error handling applied consistently across all 36 screens (`MH01`–`MH36`).

## 1. Visual Direction & Layout Shell
- **Aesthetic:** Clean, calm, high-contrast library desk workspace designed for fast keyboard-first counter workflows (`1366 x 768` minimum desktop viewport, responsive down to tablet).
- **Typography:** Vietnamese-complete sans-serif font (`Be Vietnam Pro` or `Inter` with full Latin Extended / Vietnamese glyphs) for crisp diacritics; tabular numerals (`font-variant-numeric: tabular-nums`) on all IDs, dates, counts, and VND currency columns.
- **Color Palette (Semantic Tokens):**
  - **Primary / Brand:** Deep Library Navy (`#1E3A5F` / Tailwind `slate-800`–`blue-900`) for active navigation, primary submit buttons, and form headers.
  - **Surface / Canvas:** Soft warm neutral (`#F8FAFC`) page canvas with crisp white (`#FFFFFF`) card containers and `1px` `slate-200` borders.
  - **Feedback Banner (`lblThongBao` / `lblThongBaoLoi` / `lblCanhBaoXoa` / `lblCanhBaoNgung`):**
    - Neutral info (result counts): Slate (`bg-slate-50 border-slate-200 text-slate-700`)
    - Success (created/updated/deleted/exported): Emerald green (`bg-emerald-50 border-emerald-200 text-emerald-800`)
    - Warning / No-change / Confirmation: Amber-orange (`bg-amber-50 border-amber-300 text-amber-900`)
    - Error / Blocked deletion / Validation failure: Red (`bg-red-50 border-red-200 text-red-700`)
  - **Book Copy Status Badges (`CUONSACH.TinhTrang`):**
    - `"Có thể mượn"`: Emerald badge
    - `"Đang được mượn"`: Blue/Indigo badge
    - `"Ngừng lưu hành"`: Slate/Muted badge
- **Persistent Application Shell (MH02–MH36):**
  - Fixed top navigation bar (from MH02) stays visible across all authenticated screens (`MH02`–`MH36`), highlighting the active module/screen. Hidden on `MH01` (Login) and hidden during `@media print`.
  - Centered workspace container (`max-w-7xl mx-auto px-6 py-6`) with clear page header (screen title + form code badge when applicable, e.g., `BM1`, `BM6`, `BM10.1`) and clean card layout mirroring the report's form structures.

## 2. Control Naming & shadcn/ui Component Mapping (Section 5.3)

Preserve report control IDs as `id` / `data-testid` attributes for traceability and E2E testing:

| Prefix | Report Control Type | shadcn/ui / React Implementation |
| :--- | :--- | :--- |
| `but*` | Button / Icon Button | `<Button>` (primary, secondary, destructive, outline, icon variants) |
| `txt*` | Textbox / Password | `<Input type="text" \| "password">` (with visibility toggle icon button for passwords) |
| `cbo*` | Combobox / Searchable Autocomplete | `<Select>` for small static/catalog lists; `<Popover>` + `<Command>` combobox for searchable reader/author/title lookups |
| `dtp*` | DatePicker (`dd/MM/yyyy`) | Controlled `dd/MM/yyyy` masked input + calendar popover (converts cleanly to/from ISO `YYYY-MM-DD`) |
| `num*` | NumericInput | Controlled numeric input with optional dot thousands formatting for VND and `step` validation |
| `chk*` | Checkbox / CheckboxList | `<Checkbox>` |
| `tbl*` | Table / DataGrid | `<Table>` with sticky header, right-aligned numeric/currency columns, sequential `"STT"` starting at `1` |
| `lbl*` | Label / Read-only Panel | Read-only `<dl>` / summary card / alert banner |
| `mnu*` | Menu / Dropdown Menu | `<DropdownMenu>` or navigation group inside top bar |
| `dlg*` | Dialog / Modal | `<AlertDialog>` / `<Dialog>` |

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
- Hidden on screen (`hidden print:block`); app shell, filters, buttons, banners, and table `"Thao tác"` columns carry `print:hidden`.
- Clean black-on-white serif/sans table typography with library header (`"THƯ VIỆN — QUẢN LÝ THƯ VIỆN"`), form code (`BM1`..`BM10.2`), form title, exact report columns/fields, and signature footer where appropriate.
- `@page { size: A4; margin: 15mm; }` to guarantee clean printing across Chrome and Firefox.
