"""Application settings loaded from environment variables and root `.env`."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    """Typed runtime configuration for the FastAPI application."""

    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql+asyncpg://library_user:library_dev_pass@localhost:5432/library_management"
    )
    app_env: str = "development"
    app_timezone: str = "Asia/Ho_Chi_Minh"
    cors_origins: str = "http://localhost:5173"

    jwt_secret_key: str = "change_me_to_a_long_random_secret_at_least_32_chars"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480

    cookie_name: str = "library_access_token"
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    default_admin_username: str = "admin"
    default_admin_password: str = "admin123"
    default_admin_full_name: str = "Quản trị viên hệ thống"

    @field_validator("cors_origins")
    @classmethod
    def normalize_cors_origins(cls, value: str) -> str:
        return value.strip()

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
