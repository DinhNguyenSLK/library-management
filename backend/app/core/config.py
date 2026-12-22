"""Application settings loaded from environment variables and root `.env`."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"
_DEV_ENVS: frozenset[str] = frozenset({"development", "dev", "test", "testing", "local"})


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
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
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

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        if self.cookie_samesite == "none" and not self.cookie_secure:
            raise ValueError("COOKIE_SECURE must be true when COOKIE_SAMESITE is 'none'")
        if self.app_env.strip().lower() not in _DEV_ENVS:
            if not self.cookie_secure:
                raise ValueError(
                    "COOKIE_SECURE must be true outside development/test environments"
                )
            if len(self.jwt_secret_key) < 32 or self.jwt_secret_key.startswith("change_me"):
                raise ValueError(
                    "JWT_SECRET_KEY must be at least 32 characters and not a placeholder "
                    "outside development/test environments"
                )
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
