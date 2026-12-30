"""Centralized domain constants, enums, and Vietnamese messages."""

from decimal import Decimal
from enum import IntEnum, StrEnum


class BookCopyStatus(StrEnum):
    """Allowed values for `cuonsach.tinhtrang` (Table 4.12)."""

    AVAILABLE = "Có thể mượn"
    BORROWED = "Đang được mượn"
    RETIRED = "Ngừng lưu hành"


class LossBookCondition(StrEnum):
    """Allowed values for `phieuxuly.tinhtrangsach` (Table 4.17)."""

    LOST = "Mất"
    DAMAGED = "Hư hỏng"


class ReturnCondition(StrEnum):
    """Allowed book return conditions on Form BM7 (MH14, Section 2.2.8)."""

    NORMAL = "Bình thường"
    LOST = "Mất"
    DAMAGED = "Hư hỏng"


class SystemGroupName(StrEnum):
    """Default system user group names (`nhomnguoidung`, Table 4.19)."""

    ADMIN = "Quản trị viên"
    LIBRARIAN = "Thủ thư"


class FunctionId(IntEnum):
    """Fixed requirement/function IDs (`chucnang.machucnang`, Table 2.20)."""

    CREATE_READER = 1
    RENEW_READER = 2
    MANAGE_READERS = 3
    RECEIVE_BOOKS = 4
    SEARCH_BOOKS = 5
    BORROW_BOOKS = 6
    RETURN_BOOKS = 7
    COLLECT_FINES = 8
    HANDLE_LOST_DAMAGED = 9
    GENERATE_REPORTS = 10
    CHANGE_REGULATIONS = 11
    MANAGE_ACCOUNTS_RBAC = 12


FUNCTION_NAMES: dict[FunctionId, str] = {
    FunctionId.CREATE_READER: "Lập thẻ độc giả",
    FunctionId.RENEW_READER: "Gia hạn thẻ độc giả",
    FunctionId.MANAGE_READERS: "Tra cứu và cập nhật thông tin độc giả",
    FunctionId.RECEIVE_BOOKS: "Tiếp nhận sách mới",
    FunctionId.SEARCH_BOOKS: "Tra cứu sách",
    FunctionId.BORROW_BOOKS: "Cho mượn sách",
    FunctionId.RETURN_BOOKS: "Nhận trả sách",
    FunctionId.COLLECT_FINES: "Lập phiếu thu tiền phạt",
    FunctionId.HANDLE_LOST_DAMAGED: "Xử lý sách mất, hư hỏng",
    FunctionId.GENERATE_REPORTS: "Lập báo cáo",
    FunctionId.CHANGE_REGULATIONS: "Thay đổi quy định",
    FunctionId.MANAGE_ACCOUNTS_RBAC: "Quản lý tài khoản và phân quyền",
}


class ParamKey(StrEnum):
    """Dynamic regulation parameter keys in `thamso` (Table 4.23 + policy toggles)."""

    MIN_AGE = "TuoiToiThieu"
    MAX_AGE = "TuoiToiDa"
    CARD_VALIDITY_MONTHS = "ThoiHanThe"
    MAX_PUBLISH_YEAR_GAP = "KhoangCachNamXuatBanToiDa"
    MAX_BORROW_BOOKS = "SoSachMuonToiDa"
    MAX_BORROW_DAYS = "SoNgayMuonToiDa"
    DAILY_FINE_RATE = "MucPhatMoiNgay"
    COMPENSATION_RATE = "TiLeBoiThuong"
    APPLY_LATE_FINE = "ApDungPhatTraTre"
    APPLY_COMPENSATION = "ApDungBoiThuong"


DEFAULT_PARAMETERS: dict[ParamKey, Decimal] = {
    ParamKey.MIN_AGE: Decimal("18"),
    ParamKey.MAX_AGE: Decimal("55"),
    ParamKey.CARD_VALIDITY_MONTHS: Decimal("6"),
    ParamKey.MAX_PUBLISH_YEAR_GAP: Decimal("8"),
    ParamKey.MAX_BORROW_BOOKS: Decimal("5"),
    ParamKey.MAX_BORROW_DAYS: Decimal("4"),
    ParamKey.DAILY_FINE_RATE: Decimal("1000"),
    ParamKey.COMPENSATION_RATE: Decimal("1"),
    ParamKey.APPLY_LATE_FINE: Decimal("1"),
    ParamKey.APPLY_COMPENSATION: Decimal("1"),
}

DEFAULT_DAMAGE_LEVELS: tuple[tuple[int, Decimal, bool, str], ...] = (
    (25, Decimal("0.30"), False, "Hư hỏng nhẹ (rách bìa, bẩn trang)"),
    (50, Decimal("0.50"), False, "Hư hỏng trung bình (rách nhiều trang)"),
    (75, Decimal("0.80"), True, "Hư hỏng nặng (bong gáy, thấm nước)"),
    (100, Decimal("1.00"), True, "Hư hỏng hoàn toàn (không thể phục hồi)"),
)

DEFAULT_READER_TYPES: tuple[str, ...] = ("X", "Y")
DEFAULT_GENRES: tuple[str, ...] = ("A", "B", "C")

MIN_PASSWORD_LENGTH = 6
MAX_PASSWORD_LENGTH = 128
MAX_USERNAME_LENGTH = 50
MAX_FULL_NAME_LENGTH = 100
MAX_ADDRESS_LENGTH = 200
MAX_EMAIL_LENGTH = 100
MAX_CATALOG_SHORT_NAME_LENGTH = 50
MAX_AUTHOR_NAME_LENGTH = 100
MAX_GROUP_NAME_LENGTH = 50
MAX_BOOK_TITLE_LENGTH = 200
MAX_PUBLISHER_LENGTH = 100
MAX_PG_INT32 = 2_147_483_647
MAX_BOOK_PRICE = 999_999_999_999
MAX_DAILY_FINE_RATE = 9_999_999_999
MAX_COMPENSATION_RATE = Decimal("999.99")
BOOK_COPY_INSERT_BATCH_SIZE = 1_000
MAX_INTEGER_STR_LEN = 20
MAX_DECIMAL_STR_LEN = 30
MIN_REPORT_YEAR = 1900
MAX_REPORT_YEAR = 2100
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
FORBIDDEN_USERNAME_CHARS: frozenset[str] = frozenset({"/", "?", "#", "%", "\\"})
RESERVED_USERNAMES: frozenset[str] = frozenset({".", ".."})


class Messages:
    """User-facing Vietnamese feedback and error messages matching Chapter 5."""

    INVALID_CREDENTIALS = "Tên đăng nhập hoặc mật khẩu không đúng"
    SESSION_EXPIRED = "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"
    FORBIDDEN = "Bạn không có quyền thực hiện chức năng này"
    LOGOUT_SUCCESS = "Đăng xuất thành công"
    CHANGE_PASSWORD_SUCCESS = "Đổi mật khẩu thành công"
    OLD_PASSWORD_INCORRECT = "Mật khẩu cũ không đúng"
    PASSWORD_TOO_SHORT = "Mật khẩu mới phải có tối thiểu 6 ký tự và không chỉ gồm khoảng trắng"
    PASSWORD_TOO_LONG = "Mật khẩu không được vượt quá 128 ký tự"
    ACCOUNT_PASSWORD_INVALID = "Mật khẩu phải có tối thiểu 6 ký tự và không chỉ gồm khoảng trắng"
    USERNAME_REQUIRED = "Vui lòng nhập tên đăng nhập hợp lệ (tối đa 50 ký tự)"
    USERNAME_INVALID = (
        "Tên đăng nhập không được trống, tối đa 50 ký tự, không là '.' hoặc '..' "
        "và không chứa khoảng trắng hay ký tự /, ?, #, %, \\"
    )
    PASSWORD_REQUIRED = "Vui lòng nhập mật khẩu"
    OLD_PASSWORD_REQUIRED = "Vui lòng nhập mật khẩu cũ"
    INVALID_CHARACTERS = "Dữ liệu chứa ký tự điều khiển không hợp lệ"
    DATE_OVERFLOW = "Giá trị ngày tính toán vượt quá phạm vi hợp lệ của hệ thống"
    CONFLICT = "Xung đột dữ liệu trong hệ thống, vui lòng kiểm tra lại"
    VALIDATION_ERROR = "Dữ liệu đầu vào không hợp lệ"
    INTERNAL_SERVER_ERROR = "Đã xảy ra lỗi hệ thống, vui lòng thử lại sau"

    # YC1–YC3 — Reader Management (MH04–MH08)
    READER_NOT_FOUND = "Không tìm thấy độc giả"
    READER_GONE = "Độc giả không còn tồn tại"
    READER_ADDRESS_INVALID = "Địa chỉ không được để trống và tối đa 200 ký tự"
    READER_EMAIL_INVALID = "Email không được để trống, tối đa 100 ký tự và phải đúng định dạng"
    READER_TYPE_INVALID = "Loại độc giả không tồn tại trong hệ thống"
    READER_CARD_CREATED_FUTURE = "Ngày lập thẻ không được sau ngày hiện tại"
    READER_CARD_CREATED_DATE_LOCKED = (
        "Không thể sửa ngày lập thẻ của độc giả đã phát sinh giao dịch trong hệ thống"
    )
    READER_BIRTH_AFTER_CREATED = "Ngày sinh không được sau ngày lập thẻ"
    READER_DELETE_RESTRICTED = "Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống"
    READER_DELETE_SUCCESS = "Xóa độc giả thành công"
    RENEWAL_DATE_FUTURE = "Ngày gia hạn không được sau ngày hiện tại"
    RENEWAL_DATE_BEFORE_CREATED = "Ngày gia hạn không được trước ngày lập thẻ"
    RENEWAL_DATE_BEFORE_LAST = "Ngày gia hạn không được trước ngày gia hạn gần nhất"
    RENEWAL_DATE_BEFORE_PREVIOUS = "Ngày gia hạn không được trước ngày gia hạn của phiếu liền trước"
    RENEWAL_NOT_EXTENDING = "Ngày hết hạn mới phải sau ngày hết hạn hiện tại của thẻ"
    RENEWAL_CONFIRMATION_REQUIRED = (
        "Thẻ độc giả vẫn còn hạn sử dụng. Gia hạn sớm sẽ làm mất phần thời hạn còn lại, "
        "vui lòng xác nhận trước khi lưu phiếu"
    )
    RENEWAL_SLIP_NOT_FOUND = "Không tìm thấy phiếu gia hạn thẻ độc giả"
    RENEWAL_NOT_LATEST = (
        "Chỉ có thể sửa hoặc hủy phiếu gia hạn mới nhất của độc giả để bảo toàn chuỗi thời hạn thẻ"
    )
    RENEWAL_LOCKED_BY_BORROW = (
        "Không thể hủy phiếu gia hạn vì độc giả đã phát sinh phiếu mượn sau ngày hết hạn cũ của thẻ"
    )
    RENEWAL_EXPIRY_BEFORE_BORROW = (
        "Ngày hết hạn mới không được trước ngày mượn gần nhất của độc giả"
    )
    RENEWAL_DELETE_SUCCESS = "Hủy phiếu gia hạn thẻ độc giả thành công"

    # YC4, YC5 & YC9-Stock — Book Management & Stock Retirement (MH09–MH12)
    BOOK_COPY_NOT_FOUND = "Không tìm thấy cuốn sách"
    BOOK_COPY_GONE = "Cuốn sách không còn tồn tại"
    BOOK_COPY_RETIRE_SUCCESS = "Đã chuyển cuốn sách sang trạng thái Ngừng lưu hành"
    BOOK_COPY_RETIRE_BORROWED = (
        "Cuốn sách hiện đang được mượn, vui lòng xử lý mất hoặc hư hỏng tại mục Lập phiếu trả sách"
    )
    BOOK_COPY_RETIRE_ALREADY = "Cuốn sách đã ở trạng thái Ngừng lưu hành"
    BOOK_TITLE_NAME_INVALID = "Tên đầu sách không được để trống và tối đa 200 ký tự"
    BOOK_TITLE_GENRE_INVALID = "Thể loại không tồn tại trong hệ thống"
    BOOK_TITLE_AUTHORS_REQUIRED = "Đầu sách phải có ít nhất một tác giả"
    BOOK_TITLE_AUTHORS_DUPLICATE = "Danh sách tác giả không được chứa tác giả trùng lặp"
    BOOK_TITLE_AUTHOR_INVALID = "Tác giả không tồn tại trong hệ thống"
    BOOK_TITLE_DUPLICATE = (
        "Đầu sách đã tồn tại (trùng tên đầu sách, thể loại và tập tác giả)"
    )
    BOOK_TITLE_NOT_FOUND = "Không tìm thấy đầu sách"
    BOOK_TITLE_GONE = "Đầu sách không còn tồn tại"
    BOOK_TITLE_GENRE_LOCKED = (
        "Không thể thay đổi thể loại của đầu sách đã phát sinh lượt mượn "
        "(để bảo toàn số liệu thống kê theo thể loại)"
    )
    BOOK_TITLE_DELETE_RESTRICTED = (
        "Không thể xóa đầu sách đã có ấn bản nhập kho trong hệ thống"
    )
    BOOK_TITLE_DELETE_SUCCESS = "Xóa đầu sách thành công"
    BOOK_RECEIPT_DATE_FUTURE = "Ngày nhập không được sau ngày hiện tại"
    BOOK_RECEIPT_NOT_FOUND = "Không tìm thấy phiếu nhập sách"
    BOOK_RECEIPT_ITEMS_REQUIRED = "Phiếu nhập sách phải có ít nhất một dòng ấn bản"
    BOOK_RECEIPT_TITLE_INVALID = "Đầu sách không tồn tại trong hệ thống"
    BOOK_RECEIPT_PUBLISHER_INVALID = "Nhà xuất bản không được để trống và tối đa 100 ký tự"
    BOOK_RECEIPT_PUBLISH_YEAR_INVALID = "Năm xuất bản phải là số nguyên dương"
    BOOK_RECEIPT_PRICE_INVALID = (
        "Trị giá sách phải là số nguyên dương hợp lệ (tối đa 999.999.999.999 đồng)"
    )
    BOOK_RECEIPT_QUANTITY_INVALID = "Số lượng nhập phải là số nguyên dương"
    BOOK_RECEIPT_DUPLICATE_EDITION = (
        "Không được trùng lặp tổ hợp ấn bản (đầu sách, nhà xuất bản, năm xuất bản, trị giá) "
        "trên cùng một phiếu nhập"
    )
    BOOK_RECEIPT_DELETE_RESTRICTED = (
        "Không thể hủy phiếu nhập vì đã có cuốn sách phát sinh giao dịch mượn hoặc ngừng lưu hành"
    )
    BOOK_RECEIPT_DELETE_SUCCESS = "Hủy phiếu nhập sách thành công"
    BOOK_RECEIPT_EDITION_NOT_IN_RECEIPT = "Ấn bản không thuộc phiếu nhập này"
    BOOK_RECEIPT_DATE_AFTER_BORROW = (
        "Ngày nhập mới không được sau ngày mượn sớm nhất của các cuốn sách thuộc phiếu nhập này"
    )
    BOOK_EDITION_NOT_FOUND = "Không tìm thấy sách (ấn bản)"
    BOOK_EDITION_DUPLICATE = (
        "Ấn bản trùng lặp (đã tồn tại sách cùng đầu sách, nhà xuất bản, năm xuất bản và trị giá)"
    )
    BOOK_EDITION_DELETE_RESTRICTED = (
        "Không thể xóa sách (ấn bản) vì đã có cuốn sách phát sinh giao dịch mượn "
        "hoặc ngừng lưu hành"
    )
    BOOK_EDITION_DELETE_SUCCESS = "Xóa sách (ấn bản) thành công"

    # YC6–YC9 — Circulation, Loss/Damage Handling & Fine Collection (MH13–MH16)
    BORROW_DATE_FUTURE = "Ngày mượn không được sau ngày hiện tại"
    BORROW_DATE_BEFORE_CREATED = "Ngày mượn không được trước ngày lập thẻ của độc giả"
    BORROW_CARD_EXPIRED = "Thẻ độc giả đã hết hạn tại ngày mượn"
    BORROW_READER_OVERDUE = "Độc giả đang có sách mượn quá hạn nên không thể mượn thêm"
    BORROW_COPIES_REQUIRED = "Phiếu mượn phải có ít nhất một cuốn sách"
    BORROW_COPIES_DUPLICATE = "Danh sách sách mượn không được chứa mã cuốn sách trùng lặp"
    BORROW_COPY_NOT_FOUND = "Không tìm thấy cuốn sách trong hệ thống"
    BORROW_COPY_UNAVAILABLE = "Có cuốn sách không ở trạng thái Có thể mượn"
    BORROW_DATE_BEFORE_RECEIPT = "Ngày mượn không được trước ngày nhập của cuốn sách"
    BORROW_DATE_BEFORE_LAST_RETURN = "Ngày mượn không được trước ngày trả gần nhất của cuốn sách"
    BORROW_SLIP_NOT_FOUND = "Không tìm thấy phiếu mượn sách"
    BORROW_SLIP_HAS_RETURNS = (
        "Phiếu mượn đã có sách được trả, không thể sửa hoặc hủy để bảo toàn lịch sử lưu thông"
    )
    BORROW_SLIP_DELETE_SUCCESS = "Hủy phiếu mượn sách thành công"

    RETURN_DATE_FUTURE = "Ngày trả không được sau ngày hiện tại"
    RETURN_SLIP_NOT_FOUND = "Không tìm thấy phiếu trả sách"
    RETURN_ITEMS_REQUIRED = "Phiếu trả phải có ít nhất một cuốn sách được chọn trả"
    RETURN_COPIES_DUPLICATE = "Danh sách sách trả không được chứa mã cuốn sách trùng lặp"
    RETURN_CONDITION_INVALID = "Tình trạng sách khi trả phải là Bình thường, Mất hoặc Hư hỏng"
    RETURN_COPY_NOT_BORROWED = (
        "Cuốn sách đã được trả hoặc không nằm trong danh sách đang mượn của độc giả"
    )
    RETURN_DATE_BEFORE_BORROW = "Ngày trả không được trước ngày mượn của cuốn sách"
    RETURN_SLIP_DELETE_SUCCESS = (
        "Đã hủy phiếu trả sách và hoàn trả trạng thái sách cùng công nợ liên quan"
    )
    RETURN_SLIP_LOCKED_REBORROWED = (
        "Không thể sửa hoặc hủy phiếu trả vì có cuốn sách đã được mượn lại sau khi trả"
    )
    RETURN_SLIP_LOCKED_RETIRED = (
        "Không thể sửa hoặc hủy phiếu trả vì có cuốn sách đã bị chuyển ngừng lưu hành trong kho"
    )
    RETURN_SLIP_LOCKED_DEBT_PAID = (
        "Độc giả đã thanh toán tiền phạt phát sinh từ phiếu trả này — "
        "vui lòng hủy phiếu thu phạt liên quan trước khi sửa hoặc hủy phiếu trả"
    )
    LOSS_RECORD_NOT_FOUND = "Không tìm thấy phiếu ghi nhận sách mất, hư hỏng"

    FINE_RECEIPT_NOT_FOUND = "Không tìm thấy phiếu thu tiền phạt"
    FINE_RECEIPT_ALREADY_VOIDED = "Phiếu thu tiền phạt này đã được hủy trước đó"
    FINE_VOID_REASON_INVALID = "Lý do hủy phiếu thu phải từ 3 đến 255 ký tự"
    FINE_AMOUNT_INVALID = "Số tiền thu phải là số nguyên dương lớn hơn 0"
    FINE_AMOUNT_OVERFLOW = "Số tiền phạt hoặc bồi thường vượt quá giới hạn lưu trữ của hệ thống"
    DEBT_AMOUNT_OVERFLOW = "Tổng nợ mới của độc giả vượt quá giới hạn lưu trữ của hệ thống"
    FINE_NO_DEBT = "Độc giả hiện không có nợ tiền phạt"
    FINE_EXCEEDS_DEBT = "Số tiền thu không được vượt quá tổng nợ hiện tại của độc giả"

    # YC10 — Statistical Reports (MH17–MH18, BM10.1–BM10.2)
    REPORT_MONTH_INVALID = "Tháng báo cáo phải là số nguyên từ 1 đến 12"
    REPORT_YEAR_INVALID = "Năm báo cáo phải là số nguyên trong khoảng từ 1900 đến 2100"
    REPORT_LIBRARY_HEADER = "THƯ VIỆN — QUẢN LÝ THƯ VIỆN"
    REPORT_BM10_1_TITLE = "BÁO CÁO THỐNG KÊ TÌNH HÌNH MƯỢN SÁCH THEO THỂ LOẠI"
    REPORT_BM10_2_TITLE = "BÁO CÁO THỐNG KÊ SÁCH TRẢ TRỄ"
    REPORT_BM10_1_SHEET_NAME = "BM10.1 - Mượn theo thể loại"
    REPORT_BM10_2_SHEET_NAME = "BM10.2 - Sách trả trễ"
    REPORT_COL_STT = "STT"
    REPORT_COL_GENRE_NAME = "Tên Thể Loại"
    REPORT_COL_BORROW_COUNT = "Số Lượt Mượn"
    REPORT_COL_RATIO = "Tỉ Lệ"
    REPORT_TOTAL_BORROWS_LABEL = "Tổng số lượt mượn"
    REPORT_COL_BOOK_TITLE = "Tên Sách"
    REPORT_COL_BORROW_DATE = "Ngày Mượn"
    REPORT_COL_OVERDUE_DAYS = "Số Ngày Trả Trễ"
    REPORT_TOTAL_OVERDUE_LABEL = "Tổng số sách trả trễ"
    REPORT_NO_OVERDUE_BOOKS = "Không có sách trả trễ tại ngày báo cáo"
    REPORT_NO_GENRES = "Danh mục thể loại hiện chưa có dữ liệu"
    REPORT_BM3_TITLE = "DANH SÁCH ĐỘC GIẢ"
    REPORT_BM3_SHEET_NAME = "BM3 - Danh sách độc giả"
    REPORT_BM3_EMPTY = "Không tìm thấy độc giả phù hợp điều kiện lọc"
    REPORT_BM3_TOTAL_LABEL = "Tổng cộng nợ"
    REPORT_BM5_TITLE = "DANH SÁCH SÁCH"
    REPORT_BM5_SHEET_NAME = "BM5 - Danh sách sách"
    REPORT_BM5_EMPTY = "Không tìm thấy cuốn sách phù hợp điều kiện lọc"
    REPORT_BM5_TOTAL_LABEL = "Tổng số cuốn sách"

    # YC11 — Regulation Parameters (MH19)
    SETTINGS_NO_CHANGE = "Không có thay đổi"
    SETTINGS_UPDATE_SUCCESS = "Cập nhật quy định thành công"
    SETTINGS_INTEGER_REQUIRED = "Giá trị tham số phải là số nguyên hợp lệ"
    SETTINGS_MIN_AGE_INVALID = "Tuổi tối thiểu phải là số nguyên không âm và nhỏ hơn Tuổi tối đa"
    SETTINGS_MAX_AGE_INVALID = "Tuổi tối đa phải là số nguyên lớn hơn Tuổi tối thiểu"
    SETTINGS_CARD_MONTHS_INVALID = "Thời hạn có giá trị của thẻ phải là số nguyên lớn hơn 0"
    SETTINGS_PUBLISH_GAP_INVALID = "Khoảng cách năm xuất bản tối đa phải là số nguyên không âm"
    SETTINGS_MAX_BOOKS_INVALID = "Số sách mượn tối đa phải là số nguyên lớn hơn 0"
    SETTINGS_MAX_DAYS_INVALID = "Số ngày mượn tối đa phải là số nguyên lớn hơn 0"
    SETTINGS_DAILY_FINE_INVALID = (
        "Mức phạt trả trễ mỗi ngày phải là số nguyên trong khoảng từ 0 đến 9.999.999.999 đồng"
    )
    SETTINGS_COMPENSATION_INVALID = (
        "Tỉ lệ bồi thường phải là số trong khoảng từ 0 đến 999,99 (tối đa 2 chữ số thập phân)"
    )
    SETTINGS_TOGGLE_INVALID = "Giá trị bật/tắt quy định phải là true hoặc false"
    DAMAGE_LEVEL_NOT_FOUND = "Không tìm thấy mức hư hỏng trong bảng quy định"
    DAMAGE_LEVEL_RATE_INVALID = "Tỉ lệ hư hỏng phải là số nguyên từ 1 đến 100 (%)"
    DAMAGE_LEVEL_DESC_INVALID = "Mô tả mức hư hỏng không được vượt quá 100 ký tự"
    DAMAGE_LEVEL_DUPLICATE = "Mức tỉ lệ hư hỏng này đã tồn tại trong bảng quy định"
    DAMAGE_LEVEL_DELETE_SUCCESS = "Xóa mức hư hỏng thành công"
    RETURN_DAMAGE_LEVEL_INVALID = "Mức tỉ lệ hư hỏng không tồn tại trong bảng quy định hiện hành"

    # YC11 — Master Catalogs (MH20–MH28)
    READER_TYPE_NOT_FOUND = "Không tìm thấy loại độc giả"
    READER_TYPE_GONE = "Loại độc giả không còn tồn tại"
    READER_TYPE_NAME_INVALID = "Tên loại độc giả không được để trống và tối đa 50 ký tự"
    READER_TYPE_DUPLICATE = "Tên loại độc giả đã tồn tại"
    READER_TYPE_DELETE_RESTRICTED = "Không thể xóa loại độc giả đang được độc giả tham chiếu"
    READER_TYPE_DELETE_SUCCESS = "Xóa loại độc giả thành công"

    GENRE_NOT_FOUND = "Không tìm thấy thể loại"
    GENRE_GONE = "Thể loại không còn tồn tại"
    GENRE_NAME_INVALID = "Tên thể loại không được để trống và tối đa 50 ký tự"
    GENRE_DUPLICATE = "Tên thể loại đã tồn tại"
    GENRE_DELETE_RESTRICTED = "Không thể xóa thể loại đang được đầu sách tham chiếu"
    GENRE_DELETE_SUCCESS = "Xóa thể loại thành công"

    AUTHOR_NOT_FOUND = "Không tìm thấy tác giả"
    AUTHOR_GONE = "Tác giả không còn tồn tại"
    AUTHOR_NAME_INVALID = "Tên tác giả không được để trống và tối đa 100 ký tự"
    AUTHOR_DUPLICATE = "Tên tác giả đã tồn tại"
    AUTHOR_DELETE_RESTRICTED = "Không thể xóa tác giả đang được đầu sách tham chiếu"
    AUTHOR_DELETE_SUCCESS = "Xóa tác giả thành công"

    # YC12 — Accounts & RBAC (MH29–MH36)
    FULL_NAME_INVALID = "Họ và tên không được để trống và tối đa 100 ký tự"
    ACCOUNT_NOT_FOUND = "Không tìm thấy tài khoản"
    ACCOUNT_GONE = "Tài khoản không còn tồn tại"
    ACCOUNT_DUPLICATE = "Tên đăng nhập đã tồn tại"
    ACCOUNT_SELF_GROUP_CHANGE = (
        "Không thể thay đổi nhóm người dùng của chính tài khoản đang đăng nhập"
    )
    ACCOUNT_SELF_PASSWORD_RESET = (
        "Không thể đặt lại mật khẩu tài khoản đang đăng nhập tại đây, "
        "vui lòng dùng chức năng Đổi mật khẩu"
    )
    ACCOUNT_LAST_ADMIN_DEMOTE = "Không thể hạ quyền tài khoản Quản trị viên cuối cùng"
    ACCOUNT_SELF_DELETE = "Không thể xóa tài khoản đang đăng nhập"
    ACCOUNT_LAST_ADMIN_DELETE = "Không thể xóa tài khoản Quản trị viên cuối cùng"
    ACCOUNT_DELETE_SUCCESS = "Xóa tài khoản thành công"

    GROUP_NOT_FOUND = "Không tìm thấy nhóm người dùng"
    GROUP_GONE = "Nhóm người dùng không còn tồn tại"
    GROUP_NAME_INVALID = "Tên nhóm người dùng không được để trống và tối đa 50 ký tự"
    GROUP_DUPLICATE = "Tên nhóm người dùng đã tồn tại"
    GROUP_FUNCTIONS_INVALID = "Danh sách chức năng phân quyền không hợp lệ"
    GROUP_ADMIN_YC12_REQUIRED = (
        "Nhóm Quản trị viên bắt buộc phải giữ quyền Quản lý tài khoản và phân quyền"
    )
    GROUP_SELF_YC12_REQUIRED = (
        "Không thể tự thu hồi quyền Quản lý tài khoản và phân quyền của nhóm hiện tại"
    )
    GROUP_PERMISSIONS_UPDATE_SUCCESS = "Cập nhật phân quyền nhóm người dùng thành công"
    GROUP_DELETE_ADMIN_FORBIDDEN = "Không thể xóa nhóm Quản trị viên"
    GROUP_DELETE_RESTRICTED = "Không thể xóa nhóm người dùng đang có tài khoản tham chiếu"
    GROUP_DELETE_SUCCESS = "Xóa nhóm người dùng thành công"
