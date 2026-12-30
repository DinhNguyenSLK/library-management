# REST API Specification (`/api/v1`)

All endpoints return JSON (`application/json`) unless explicitly marked as binary `.xlsx` download.
All dates in JSON use ISO-8601 `YYYY-MM-DD` (frontend formats/parses `dd/MM/yyyy` for Vietnamese display).
All currency values in JSON use integer VND (`int`) except `TiLeBoiThuong` (`Decimal` / numeric string or float rounded to 2 decimals).

## Global HTTP Status Codes & Auth Rules
- **Auth Mechanism:** HttpOnly cookie (`library_access_token`). Every protected route runs live DB verification of `taikhoan` + `phanquyen`.
- `401 Unauthorized`: Missing/invalid/expired cookie OR account was deleted -> frontend clears session and redirects to MH01.
- `403 Forbidden`: Authenticated user lacks required `MaChucNang` -> frontend redirects to MH02, shows red banner, and resyncs menu via `GET /auth/me`.
- `400 Bad Request` / `422 Unprocessable Entity`: Input format or business rule validation failure (`message` contains exact Vietnamese reason).
- `404 Not Found`: Target entity does not exist (or was deleted concurrently).
- `409 Conflict`: Uniqueness violation, FK `ON DELETE RESTRICT` violation, concurrency conflict, last-Admin protection, or early-renewal confirmation handshake.
- `500 Internal Server Error`: Unexpected server error.

---

## 1. Auth & Session (`/api/v1/auth`)

| Method & Path | Screen | Auth / Permission | Request Body / Query | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /auth/login` | MH01 | Public | `{ "username": str, "password": str }` | `200` + `Set-Cookie` + `{ "username", "full_name", "group_id", "group_name", "permissions": int[] }` | `401` `"Tên đăng nhập hoặc mật khẩu không đúng"` |
| `POST /auth/logout` | MH02 | Any logged-in | — | `200` + clears cookie `{ "message": "Đăng xuất thành công" }` | — |
| `GET /auth/me` | MH01/MH02 | Any logged-in | — | `200` `{ "username", "full_name", "group_id", "group_name", "permissions": int[] }` | `401` if expired or account deleted |
| `PUT /auth/change-password` | MH03 | Any logged-in | `{ "old_password": str, "new_password": str }` (`6..128` chars, untrimmed, non-blank, no `\x00`) | `200` `{ "message": "Đổi mật khẩu thành công" }` | `400` `"Mật khẩu cũ không đúng"`, `< 6` / `> 128` chars (`PASSWORD_TOO_LONG`), or blank |

---

## 2. Dashboard (`/api/v1/dashboard`)

| Method & Path | Screen | Permission | Response (`200`) |
| :--- | :--- | :--- | :--- |
| `GET /dashboard/summary` | MH02 | Any logged-in | `{ "total_readers": int, "circulating_copies": int, "borrowed_copies": int, "overdue_copies": int }` |

---

## 3. Readers (`/api/v1/readers`)

> **ID Prefix Parsing:** `reader_id` query/path parameters (`GET /readers`, `GET/PUT/DELETE /readers/{reader_id}`, and renewal/borrow/return/fine context paths) and `GET /readers/lookup` accept an optional case-insensitive `DG` prefix (e.g., `DG001`) alongside raw positive 32-bit integers (`1..2147483647`).

| Method & Path | Screen | Permission | Parameters / Body | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /readers` | MH04 | YC3 | Query: `reader_id?: int \| str` (optional `DG` prefix), `full_name?: str`, `reader_type_id?: int`, `card_status?: "valid"\|"expired"`, `debt_status?: "has_debt"\|"no_debt"` | `200` `{ "items": [{ "id", "full_name", "reader_type_id", "reader_type_name", "card_expiry_date", "total_debt" }], "total": int }` | `422` invalid integer range / prefix |
| `GET /readers/lookup` | MH08, MH13, MH14, MH16 | ANY(YC2, YC3, YC6, YC7, YC8) | Query: `q: str` (matches exact `MaDocGia` if numeric or `DG`-prefixed, OR case-insensitive `HoTen`) | `200` `{ "items": [{ "id", "full_name", "birth_date", "card_created_date", "card_expiry_date", "total_debt" }] }` | — |
| `POST /readers` | MH05 | YC1 | `{ "full_name", "reader_type_id", "birth_date", "address", "email", "card_created_date" }` | `201` full reader object incl. generated `id`, `card_expiry_date`, `total_debt: 0` | `400` invalid age ("QĐ1"), future date, unknown type |
| `GET /readers/{reader_id}` | MH04, MH06, MH07 | YC3 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` full reader object + `can_delete: bool`, `transaction_counts: { renewals, borrows, returns, fines }`, `active_loans: [{ "borrow_slip_id", "copy_id", "title", "borrow_date", "due_date", "overdue_days" }] \| null` (`active_loans` populated only when caller also holds YC5, YC6, or YC7) | `404` `"Không tìm thấy độc giả"` |
| `PUT /readers/{reader_id}` | MH06 | YC3 | `{ "full_name", "reader_type_id", "birth_date", "address", "email", "card_created_date"?: date }` (`extra="forbid"` rejects immutable `card_expiry_date`/`total_debt` and explicit `card_created_date: null` with `422`) | `200` updated reader object | `400` "QĐ1" violation or future/invalid `card_created_date` (age check skipped when both `birth_date` and `card_created_date` are unchanged; modified `card_created_date` requires `can_delete == true`, validates age at new date, and recalculates `card_expiry_date` via Formula (2.1) with live `ThoiHanThe`; modified `birth_date` also checks all historical `phieugiahan` renewal dates); `404` not found; `409` `READER_CARD_CREATED_DATE_LOCKED` if changing `card_created_date` when reader has transactions, or `DUPLICATE_READER_EMAIL`; `422` unknown/immutable fields |
| `DELETE /readers/{reader_id}` | MH07 | YC3 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` `{ "message": "Xóa độc giả thành công" }` | `404` not found; `409` `"Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống"` |
| `GET /readers/{reader_id}/renewal-context` | MH08 | YC2 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` `{ "reader": { "id", "full_name", "birth_date", "card_created_date", "card_expiry_date" }, "last_renewal_date": date\|null, "params": { "min_age", "max_age", "card_validity_months" } }` | `404` not found |
| `POST /readers/{reader_id}/renewals` | MH08 | YC2 | `{ "renewal_date": date, "confirmed": bool, "expected_old_expiry_date"?: date }` (`expected_old_expiry_date` guards stale confirmations against concurrent renewals) | `201` `{ "id", "reader_id", "full_name", "renewal_date", "old_expiry_date", "new_expiry_date" }` | `400` age/date invalid or `RENEWAL_NOT_EXTENDING` (`new_expiry_date <= old_expiry_date`); `409` `code: "RENEWAL_CONFIRMATION_REQUIRED"` with `details: { "old_expiry_date", "new_expiry_date", "days_lost" }` (full early-renewal warning modal flow, no 30-day cap) |

---

## 4. Books, Titles & Receipts (`/api/v1/books`, `/api/v1/book-titles`, `/api/v1/book-receipts`)

> **ID Prefix Parsing:** `copy_id` query/path parameters (`GET /books/copies`, `GET /books/copies/{copy_id}`, `PATCH /books/copies/{copy_id}/retire`) accept an optional case-insensitive `CS` or `MS` prefix (e.g., `CS076`, `MS076`) alongside raw positive 32-bit integers (`1..2147483647`).

| Method & Path | Screen | Permission | Parameters / Body | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /books/copies` | MH09 | YC5 | Query: `copy_id?: int \| str` (optional `CS`/`MS` prefix), `title?: str`, `genre_id?: int`, `author_id?: int`, `status?: "Có thể mượn"\|"Đang được mượn"\|"Ngừng lưu hành"` | `200` `{ "items": [{ "copy_id", "title", "genre_name", "authors": str[], "status" }], "total": int }` | `422` invalid integer / prefix |
| `GET /books/copies/{copy_id}` | MH09, MH10, MH13 | ANY(YC5, YC6, YC9) | Path: `copy_id: int \| str` (optional `CS`/`MS` prefix) | `200` `{ "copy_id", "edition_id", "title_id", "title", "genre_name", "authors": str[], "publisher", "publish_year", "price", "receipt_date", "last_return_date", "status", "current_loan": { "borrow_slip_id", "reader_id", "reader_full_name", "borrow_date", "due_date", "overdue_days" } \| null }` (`current_loan` populated only when borrowed and caller also holds YC3, YC6, or YC7) | `404` `"Không tìm thấy cuốn sách"` |
| `PATCH /books/copies/{copy_id}/retire` | MH10 | YC9 | Path: `copy_id: int \| str` (optional `CS`/`MS` prefix) | `200` `{ "copy_id", "status": "Ngừng lưu hành", "message": "Đã chuyển cuốn sách sang trạng thái Ngừng lưu hành" }` | `404` not found; `409` copy is no longer `"Có thể mượn"` (returns latest `status`) |
| `GET /book-titles` | MH11, MH12 | YC4 | Optional query `q?: str` | `200` `{ "items": [{ "id", "title", "genre_id", "genre_name", "authors": [{ "id", "name" }] }] }` | — |
| `POST /book-titles` | MH11 | YC4 | `{ "title": str, "genre_id": int, "author_ids": int[] }` | `201` created title object with `id` | `400` empty/duplicate author IDs or unknown genre/author; `409` duplicate `(title, genre, author_set)` |
| `POST /book-receipts` | MH12 | YC4 | `{ "receipt_date": date, "items": [{ "book_title_id": int, "publisher": str, "publish_year": int, "price": int, "quantity": int }] }` | `201` `{ "receipt_id", "receipt_date", "total_copies_created", "items": [{ "book_title_id", "title", "genre_name", "authors", "publisher", "publish_year", "price", "quantity", "edition_id", "copy_ids": int[] }] }` | `400` "QĐ4" publish-year gap / duplicate edition line / future date |

---

## 5. Circulation, Loss Records & Fines (`/api/v1/borrows`, `/api/v1/returns`, `/api/v1/loss-records`, `/api/v1/fines`)

| Method & Path | Screen | Permission | Parameters / Body | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /readers/{reader_id}/borrow-context` | MH13 | YC6 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` `{ "reader": { "id", "full_name", "card_created_date", "card_expiry_date" }, "active_loans": [{ "borrow_detail_id", "copy_id", "title", "borrow_date", "due_date" }], "params": { "max_borrow_books", "max_borrow_days" } }` | `404` not found |
| `POST /borrows` | MH13 | YC6 | `{ "reader_id": int, "borrow_date": date, "copy_ids": int[] }` | `201` `{ "borrow_slip_id", "reader_id", "full_name", "borrow_date", "due_date", "items": [{ "copy_id", "title", "genre_name", "authors": str[] }] }` | `400` expired card, overdue loans, quota exceeded, date < intake/return date; `409` copy unavailable (`details.conflicting_copy_ids`) |
| `GET /readers/{reader_id}/return-context` | MH14 | YC7 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` `{ "reader": { "id", "full_name", "total_debt" }, "active_loans": [{ "borrow_detail_id", "copy_id", "title", "borrow_date", "due_date", "price" }], "params": { "daily_fine_rate", "compensation_rate" } }` | `404` not found |
| `POST /returns` | MH14 | YC7 (+ YC9 if any `"Mất"`/`"Hư hỏng"`) | `{ "reader_id": int, "return_date": date, "items": [{ "copy_id": int, "return_condition": "Bình thường"\|"Mất"\|"Hư hỏng" }] }` | `201` `{ "return_slip_id", "reader_id", "full_name", "return_date", "applied_fine_rate", "period_fine_total", "new_total_debt", "items": [{ "borrow_detail_id", "copy_id", "title", "borrow_date", "due_date", "borrow_days", "late_days", "return_condition", "late_fine", "compensation_amount", "loss_record_id": int\|null }] }` | `403` missing YC9 for `"Mất"`/`"Hư hỏng"`; `400` `return_date < borrow_date` or `> today`, `FINE_AMOUNT_OVERFLOW` / `DEBT_AMOUNT_OVERFLOW` when computed amounts exceed `NUMERIC(12,0)`; `409` copy already returned |
| `GET /loss-records/{record_id}` | MH15 | YC7 AND YC9 | Path: `record_id: int` | `200` `{ "loss_record_id", "copy_id", "title", "return_date", "book_condition", "reader_full_name", "applied_price", "applied_comp_rate", "compensation_amount", "new_total_debt" }` (all 9 BM9 fields + ID) | `404` not found |
| `GET /readers/{reader_id}/fine-context` | MH16 | YC8 | Path: `reader_id: int \| str` (optional `DG` prefix) | `200` `{ "reader_id", "full_name", "total_debt", "collection_date": today }` | `404` not found |
| `POST /fines` | MH16 | YC8 | `{ "reader_id": int, "amount_collected": int }` | `201` `{ "fine_receipt_id", "reader_id", "full_name", "collection_date", "debt_before", "amount_collected", "remaining_debt" }` | `400` `amount <= 0`; `409` `code: "FINE_DEBT_CHANGED"` with `details: { "current_debt": int }` |

---

## 6. Statistical Reports (`/api/v1/reports`)

| Method & Path | Screen | Permission | Query | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /reports/borrows-by-genre` | MH17 | YC10 | `month: int (1..12)`, `year: int (1900..2100)` | `200` `{ "month", "year", "total_borrows": int, "items": [{ "genre_id", "genre_name", "borrow_count": int, "ratio": float }] }` | `400 INVALID_REPORT_PERIOD` with Vietnamese messages (`"Tháng báo cáo phải là số nguyên từ 1 đến 12"`, `"Năm báo cáo phải là số nguyên trong khoảng từ 1900 đến 2100"`) for out-of-range month/year; `422` for non-integer syntax |
| `GET /reports/borrows-by-genre/export` | MH17 | YC10 | `month: int (1..12)`, `year: int (1900..2100)` | `200` `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (UTF-8 `.xlsx`) | `400 INVALID_REPORT_PERIOD` (same Vietnamese out-of-range messages); `422` non-integer syntax |
| `GET /reports/overdue-books` | MH18 | YC10 | `report_date: date` | `200` `{ "report_date", "total_overdue": int, "items": [{ "copy_id", "title", "borrow_date", "due_date", "overdue_days": int }] }` | `422` invalid calendar date |
| `GET /reports/overdue-books/export` | MH18 | YC10 | `report_date: date` | `200` `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (UTF-8 `.xlsx`) | `422` invalid calendar date |

---

## 7. Regulations & Master Catalogs (`/api/v1/settings`, `/api/v1/catalogs`)

| Method & Path | Screen | Permission | Request / Query | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /settings` | MH19 + client previews | Any logged-in | — | `200` `{ "TuoiToiThieu", "TuoiToiDa", "ThoiHanThe", "KhoangCachNamXuatBanToiDa", "SoSachMuonToiDa", "SoNgayMuonToiDa", "MucPhatMoiNgay", "TiLeBoiThuong" }` | — |
| `PUT /settings` | MH19 | YC11 | Partial or full object of the 8 keys above | `200` `{ "changed": bool, "message": str, "settings": { ...8 keys } }` | `400` constraint breach (`TuoiToiThieu >= TuoiToiDa`, negative/zero invalid values, >2 decimal places on `TiLeBoiThuong`) |
| `GET /catalogs/reader-types` | MH04/05/06/20 | Any logged-in | — | `200` `{ "items": [{ "id", "name" }] }` | — |
| `GET /catalogs/reader-types/{id}` | MH21/22 | YC11 | — | `200` `{ "id", "name", "reference_count": int }` | `404` |
| `POST /catalogs/reader-types` | MH20 | YC11 | `{ "name": str }` | `201` `{ "id", "name" }` | `400` empty/>50; `409` duplicate |
| `PUT /catalogs/reader-types/{id}` | MH21 | YC11 | `{ "name": str }` | `200` `{ "id", "name" }` | `404`, `409` duplicate |
| `DELETE /catalogs/reader-types/{id}` | MH22 | YC11 | — | `200` `{ "message": "Xóa loại độc giả thành công" }` | `404`, `409` `"Không thể xóa loại độc giả đang được độc giả tham chiếu"` (`details.reference_count`) |
| `GET /catalogs/genres` | MH09/11/23 | Any logged-in | — | `200` `{ "items": [{ "id", "name" }] }` | — |
| `GET /catalogs/genres/{id}` | MH24/25 | YC11 | — | `200` `{ "id", "name", "reference_count": int }` | `404` |
| `POST /catalogs/genres` | MH23 | YC11 | `{ "name": str }` | `201` `{ "id", "name" }` | `400`, `409` duplicate |
| `PUT /catalogs/genres/{id}` | MH24 | YC11 | `{ "name": str }` | `200` `{ "id", "name" }` | `404`, `409` duplicate |
| `DELETE /catalogs/genres/{id}` | MH25 | YC11 | — | `200` `{ "message": "Xóa thể loại thành công" }` | `404`, `409` `"Không thể xóa thể loại đang được đầu sách tham chiếu"` (`details.reference_count`) |
| `GET /catalogs/authors` | MH09/11/26 | Any logged-in | Optional `q?: str` | `200` `{ "items": [{ "id", "name" }] }` | — |
| `GET /catalogs/authors/{id}` | MH27/28 | YC11 | — | `200` `{ "id", "name", "reference_count": int }` | `404` |
| `POST /catalogs/authors` | MH26 | YC11 | `{ "name": str }` | `201` `{ "id", "name" }` | `400` empty/>100; `409` duplicate |
| `PUT /catalogs/authors/{id}` | MH27 | YC11 | `{ "name": str }` | `200` `{ "id", "name" }` | `404`, `409` duplicate |
| `DELETE /catalogs/authors/{id}` | MH28 | YC11 | — | `200` `{ "message": "Xóa tác giả thành công" }` | `404`, `409` `"Không thể xóa tác giả đang được đầu sách tham chiếu"` (`details.reference_count`) |

---

## 8. Accounts & RBAC (`/api/v1/accounts`, `/api/v1/groups`, `/api/v1/functions`)

All routes in Section 8 require **YC12** (`MaChucNang = 12`).

| Method & Path | Screen | Request / Query | Success Response | Key Error Cases |
| :--- | :--- | :--- | :--- | :--- |
| `GET /accounts` | MH29 | Query: `q?: str`, `group_id?: int` | `200` `{ "items": [{ "username", "full_name", "group_id", "group_name", "is_self": bool }] }` | — |
| `POST /accounts` | MH30 | `{ "full_name": str, "group_id": int, "username": str, "password": str }` (`username` case-sensitive, forbids `"."`, `".."`, whitespace, `/`, `?`, `#`, `%`, `"\\"`; `password` `6..128` chars, untrimmed) | `201` `{ "username", "full_name", "group_id", "group_name" }` | `400` invalid username/password (`max_length = 128`); `404` group missing; `409` duplicate username |
| `GET /accounts/{username}` | MH31/32 | Path: URL-encoded `username` | `200` `{ "username", "full_name", "group_id", "group_name", "is_self": bool, "is_last_admin": bool }` | `404` `"Không tìm thấy tài khoản"` |
| `PUT /accounts/{username}` | MH31 | `{ "full_name": str, "group_id": int, "new_password"?: str }` (`new_password` `6..128` chars when provided, untrimmed) | `200` `{ "username", "full_name", "group_id", "group_name" }` | `400` self password reset, self group change, or invalid `new_password` (`max_length = 128`); `404` account/group missing; `409` `"Không thể hạ quyền tài khoản Quản trị viên cuối cùng"` |
| `DELETE /accounts/{username}` | MH32 | Path: URL-encoded `username` | `200` `{ "message": "Xóa tài khoản thành công" }` | `400` self-deletion blocked; `404` account missing; `409` `"Không thể xóa tài khoản Quản trị viên cuối cùng"` |
| `GET /groups` | MH29–33 | — | `200` `{ "items": [{ "id", "name", "account_count": int, "is_admin_group": bool }] }` (ordered by `MaNhom ASC`) | — |
| `POST /groups` | MH34 | `{ "name": str, "permission_ids"?: int[] }` (optional, defaults to `[]`, deduplicated & sorted; max 100 entries) | `201` `{ "id", "name", "account_count": 0, "permission_ids": int[] }` | `400` empty/>50 name or unknown function ID (`INVALID_FUNCTION_IDS`); `409` duplicate name (case-insensitive) |
| `GET /groups/{group_id}` | MH35/36 | Path: `group_id: int` | `200` `{ "id", "name", "account_count": int, "is_admin_group": bool, "is_current_user_group": bool, "permission_ids": int[] }` | `404` `"Không tìm thấy nhóm người dùng"` |
| `PUT /groups/{group_id}/permissions` | MH35 | `{ "permission_ids": int[] }` | `200` `{ "id", "name", "permission_ids": int[], "message": "Cập nhật phân quyền nhóm người dùng thành công" }` | `400` unknown function ID or attempting to remove YC12 from `"Quản trị viên"` or caller's own group; `404` group missing |
| `DELETE /groups/{group_id}` | MH36 | Path: `group_id: int` | `200` `{ "message": "Xóa nhóm người dùng thành công" }` | `400` deleting `"Quản trị viên"`; `404` group missing; `409` group has assigned accounts (`details.account_count`) |
| `GET /functions` | MH34/35 | — | `200` `{ "items": [{ "id", "name" }] }` (ordered `1..12`) | — |
