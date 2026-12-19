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
    FunctionId.CHANGE_REGULATIONS: "Thay đổi qui định",
    FunctionId.MANAGE_ACCOUNTS_RBAC: "Quản lý tài khoản và phân quyền",
}


class ParamKey(StrEnum):
    """Exact 8 regulation parameter keys in `thamso` (Table 4.23)."""

    MIN_AGE = "TuoiToiThieu"
    MAX_AGE = "TuoiToiDa"
    CARD_VALIDITY_MONTHS = "ThoiHanThe"
    MAX_PUBLISH_YEAR_GAP = "KhoangCachNamXuatBanToiDa"
    MAX_BORROW_BOOKS = "SoSachMuonToiDa"
    MAX_BORROW_DAYS = "SoNgayMuonToiDa"
    DAILY_FINE_RATE = "MucPhatMoiNgay"
    COMPENSATION_RATE = "TiLeBoiThuong"


DEFAULT_PARAMETERS: dict[ParamKey, Decimal] = {
    ParamKey.MIN_AGE: Decimal("18"),
    ParamKey.MAX_AGE: Decimal("55"),
    ParamKey.CARD_VALIDITY_MONTHS: Decimal("6"),
    ParamKey.MAX_PUBLISH_YEAR_GAP: Decimal("8"),
    ParamKey.MAX_BORROW_BOOKS: Decimal("5"),
    ParamKey.MAX_BORROW_DAYS: Decimal("4"),
    ParamKey.DAILY_FINE_RATE: Decimal("1000"),
    ParamKey.COMPENSATION_RATE: Decimal("1"),
}

DEFAULT_READER_TYPES: tuple[str, ...] = ("X", "Y")
DEFAULT_GENRES: tuple[str, ...] = ("A", "B", "C")

MIN_PASSWORD_LENGTH = 6
MAX_USERNAME_LENGTH = 50


class Messages:
    """User-facing Vietnamese feedback and error messages matching Chapter 5."""

    INVALID_CREDENTIALS = "Tên đăng nhập hoặc mật khẩu không đúng"
    SESSION_EXPIRED = "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"
    FORBIDDEN = "Bạn không có quyền thực hiện chức năng này"
    LOGOUT_SUCCESS = "Đăng xuất thành công"
    CHANGE_PASSWORD_SUCCESS = "Đổi mật khẩu thành công"
    OLD_PASSWORD_INCORRECT = "Mật khẩu cũ không đúng"
    PASSWORD_TOO_SHORT = "Mật khẩu mới phải có tối thiểu 6 ký tự và không chỉ gồm khoảng trắng"
    USERNAME_REQUIRED = "Vui lòng nhập tên đăng nhập hợp lệ (tối đa 50 ký tự)"
    PASSWORD_REQUIRED = "Vui lòng nhập mật khẩu"
    OLD_PASSWORD_REQUIRED = "Vui lòng nhập mật khẩu cũ"
    VALIDATION_ERROR = "Dữ liệu đầu vào không hợp lệ"
    INTERNAL_SERVER_ERROR = "Đã xảy ra lỗi hệ thống, vui lòng thử lại sau"
