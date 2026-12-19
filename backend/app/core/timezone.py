"""Timezone utilities anchored to the library local timezone (`Asia/Ho_Chi_Minh`)."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.core.config import get_settings


def get_app_timezone() -> ZoneInfo:
    """Return configured library timezone (`Asia/Ho_Chi_Minh` by default)."""
    return ZoneInfo(get_settings().app_timezone)


def get_now() -> datetime:
    """Return current timezone-aware datetime in the library's local timezone."""
    return datetime.now(get_app_timezone())


def get_today() -> date:
    """Return today's calendar date in the library's local timezone."""
    return get_now().date()
