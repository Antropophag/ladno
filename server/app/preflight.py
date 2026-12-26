from pathlib import Path
from .config import get_settings


def main():
    s = get_settings()
    s.validate_runtime()
    Path(s.database_path).parent.mkdir(parents=True, exist_ok=True)
    if not s.bootstrap_token and not s.demo_mode and not Path(s.database_path).exists():
        raise SystemExit("BOOTSTRAP_TOKEN is required for a new database")


if __name__ == "__main__":
    main()
