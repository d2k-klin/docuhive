"""Optional exclusive attachment size filter per mailbox."""

import sqlalchemy as sa
from alembic import op

revision = "0010_mail_attachment_limit"
down_revision = "0009_reminders_without_document"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("mail_accounts", sa.Column("attachment_under_mb", sa.Integer, nullable=True))


def downgrade() -> None:
    op.drop_column("mail_accounts", "attachment_under_mb")
