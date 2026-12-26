"""snapshot category and concurrency constraints"""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "067ab69d1ffd"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "events", sa.Column("category_id_snapshot", sa.Integer(), nullable=True)
    )
    op.create_index(
        "ix_events_preset_revision", "events", ["preset_id", "definition_revision"]
    )
    op.create_index(
        "uq_active_task_event",
        "events",
        ["task_id"],
        unique=True,
        sqlite_where=sa.text("task_id IS NOT NULL AND deleted_at IS NULL"),
    )
    op.create_index(
        "uq_active_occurrence_event",
        "events",
        ["preset_id", "occurrence_date"],
        unique=True,
        sqlite_where=sa.text("occurrence_date IS NOT NULL AND deleted_at IS NULL"),
    )
    op.create_index(
        "uq_pending_weight_proposal",
        "weight_proposals",
        ["preset_id"],
        unique=True,
        sqlite_where=sa.text("status='pending'"),
    )
    op.create_index(
        "ix_tasks_household_status_due", "tasks", ["household_id", "status", "due_date"]
    )
    op.create_index(
        "ix_shopping_household_purchased",
        "shopping_items",
        ["household_id", "purchased_at"],
    )


def downgrade():
    for n, t in (
        ("ix_shopping_household_purchased", "shopping_items"),
        ("ix_tasks_household_status_due", "tasks"),
        ("uq_pending_weight_proposal", "weight_proposals"),
        ("uq_active_occurrence_event", "events"),
        ("uq_active_task_event", "events"),
        ("ix_events_preset_revision", "events"),
    ):
        op.drop_index(n, table_name=t)
    op.drop_column("events", "category_id_snapshot")
