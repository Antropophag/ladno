from alembic import context
from sqlalchemy import engine_from_config, pool
from app.config import get_settings
from app.db import Base
from app import models

config = context.config
config.set_main_option("sqlalchemy.url", f"sqlite:///{get_settings().database_path}")
target_metadata = Base.metadata


def offline():
    context.configure(
        url=config.get_main_option("sqlalchemy.url"),
        target_metadata=target_metadata,
        literal_binds=True,
    )
    context.run_migrations()


def online():
    e = engine_from_config(
        config.get_section(config.config_ini_section),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with e.connect() as c:
        context.configure(
            connection=c, target_metadata=target_metadata, render_as_batch=True
        )
        context.run_migrations()


offline() if context.is_offline_mode() else online()
