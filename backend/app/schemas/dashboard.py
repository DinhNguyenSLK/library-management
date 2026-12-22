"""Pydantic DTOs for the main dashboard summary (MH02)."""

from pydantic import BaseModel


class DashboardSummaryResponse(BaseModel):
    """Live KPI counts displayed on MH02 (`lblThongKeNhanh`)."""

    total_readers: int
    circulating_copies: int
    borrowed_copies: int
    overdue_copies: int
