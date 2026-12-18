"""Owner-scoped schedules. No schedules are installed by default."""

import sqlalchemy as sa
from alembic import op

revision = "0011_task_schedules"
down_revision = "0010_mail_attachment_limit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "task_schedules",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, nullable=False),
        sa.Column("analysis_id", sa.BigInteger, sa.ForeignKey("analyses.id", ondelete="CASCADE")),
        sa.Column("label", sa.Text),
        sa.Column("frequency", sa.Text, nullable=False),
        sa.Column("zone", sa.Text, nullable=False),
        sa.Column("start_local", sa.DateTime, nullable=False),
        sa.Column("next_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("(analysis_id IS NULL) <> (label IS NULL)"),
    )
    op.create_index("ix_task_schedules_next_at", "task_schedules", ["next_at"])


def downgrade() -> None:
    op.drop_table("task_schedules")
