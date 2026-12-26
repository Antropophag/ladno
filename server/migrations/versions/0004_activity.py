"""Track reaction recency and per-person reading progress."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("reactions", sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("'1970-01-01 00:00:00'")))
    op.execute("UPDATE reactions SET updated_at = CURRENT_TIMESTAMP")
    op.add_column("users", sa.Column("reactions_seen_at", sa.DateTime(), nullable=True))


def downgrade():
    op.drop_column("users", "reactions_seen_at")
    op.drop_column("reactions", "updated_at")
