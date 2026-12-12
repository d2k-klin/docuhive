"""Optional encrypted second factors and reversible document edits."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0012_account_edits"
down_revision = "0011_linked_folders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("totp", sa.Text()))
    op.add_column("users", sa.Column("totp_setup", sa.Text()))
    op.add_column("audit_log", sa.Column("manual_before", JSONB()))
    op.add_column("audit_log", sa.Column("reverses_id", sa.BigInteger()))
    op.create_index("ix_audit_doc_edits", "audit_log", ["document_id", "id"])
    op.create_index("ix_notes_doc", "notes", ["document_id"])


def downgrade() -> None:
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT FROM users WHERE totp IS NOT NULL)")):
        raise RuntimeError("Disable enrolled second factors before downgrading.")
    op.drop_index("ix_notes_doc", table_name="notes")
    op.drop_index("ix_audit_doc_edits", table_name="audit_log")
    op.drop_column("audit_log", "reverses_id")
    op.drop_column("audit_log", "manual_before")
    op.drop_column("users", "totp_setup")
    op.drop_column("users", "totp")
