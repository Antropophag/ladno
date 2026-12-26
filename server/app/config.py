from functools import lru_cache
from pathlib import Path
import json, os
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_env: str = "development"
    public_url: str = "http://127.0.0.1:5173"
    database_path: str = "./ladno.sqlite3"
    bootstrap_token: str = ""
    session_ttl_days: int = 30
    demo_mode: bool = False
    allowed_origins: str = ""
    allowed_hosts: str = "127.0.0.1,localhost,testserver"
    trusted_proxies: str = ""

    @property
    def origins(self):
        return {
            x.rstrip("/")
            for x in ([self.public_url] + self.allowed_origins.split(","))
            if x
        }

    @property
    def cookie_name(self):
        return (
            "__Host-ladno_session"
            if self.app_env == "production"
            else "ladno_session_dev"
        )

    @property
    def hosts(self):
        return {x.strip() for x in self.allowed_hosts.split(",") if x.strip()}

    @property
    def brand(self):
        candidates = [
            Path(os.getenv("BRAND_CONFIG", "/app/config/brand.json")),
            Path(__file__).resolve().parents[2] / "config/brand.json",
        ]
        for p in candidates:
            try:
                return json.loads(p.read_text())
            except (OSError, json.JSONDecodeError):
                pass
        raise RuntimeError("Brand configuration is missing or invalid")

    def validate_runtime(self):
        if self.app_env not in {"development", "production", "test"}:
            raise RuntimeError("APP_ENV must be development, test, or production")
        if self.app_env == "production" and not self.public_url.startswith("https://"):
            raise RuntimeError("PUBLIC_URL must use https in production")
        if self.demo_mode and self.app_env == "production":
            raise RuntimeError("DEMO_MODE is forbidden in production")


@lru_cache
def get_settings():
    return Settings()
