"""initial schema with version table

Revision ID: 6c50ffbb411d
Revises:
Create Date: 2026-12-02 18:41:28.777668

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op  # type: ignore[attr-defined]

# revision identifiers, used by Alembic.
revision: str = "6c50ffbb411d"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "schema_versions",
        sa.Column("version", sa.String(32), primary_key=True),
        sa.Column("applied_at", sa.Float, nullable=False),
        sa.Column("description", sa.String(200), server_default=""),
    )
    op.execute(
        sa.text(
            "INSERT INTO schema_versions (version, applied_at, description) "
            "VALUES ('1.0', :t, 'initial schema')"
        ).bindparams(t=__import__("time").time())
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("schema_versions")
