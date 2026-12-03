import hashlib
from pathlib import Path
from typing import Literal
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_BE_DIR = Path(__file__).resolve().parent
_FE_DIR = _BE_DIR.parent / "FE"


class Settings(BaseSettings):
    # Pydantic reads DATABASE_URL and AI settings from BE/.env or FE/.env
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/finance_os"
    ENVIRONMENT: Literal["development", "production"] = "development"
    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    GOOGLE_GENERATIVE_AI_API_KEY: str = ""
    GOOGLE_GENERATIVE_AI_MODEL: str = "gemini-3.5-flash"
    REDIS_URL: str = "redis://127.0.0.1:6379/0"
    AI_CACHE_TTL_SECONDS: int = 600

    model_config = SettingsConfigDict(
        env_file=(str(_BE_DIR / ".env"), str(_FE_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_jwt_secret(self) -> "Settings":
        if not self.JWT_SECRET_KEY:
            if self.ENVIRONMENT == "production":
                raise ValueError("JWT_SECRET_KEY must be explicitly set in production.")
            # Deterministic development fallback derived from DATABASE_URL so tokens
            # remain valid across dev server reloads and multiple workers.
            self.JWT_SECRET_KEY = hashlib.sha256(
                f"finance-os-dev-secret:{self.DATABASE_URL}".encode("utf-8")
            ).hexdigest()
        return self


settings = Settings()
