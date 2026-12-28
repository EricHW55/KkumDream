"""Room-visible bios and explicitly selected card fronts."""

from alembic import op

revision = "202612280002"
down_revision = "202612280001"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE room_profiles (
            user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            bio varchar(60) NOT NULL
        )
    """)
    op.execute("""
        CREATE TABLE featured_dreams (
            user_id uuid REFERENCES users(id) ON DELETE CASCADE,
            dream_id uuid REFERENCES dreams(id) ON DELETE CASCADE,
            slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 3),
            PRIMARY KEY (user_id, slot),
            UNIQUE (user_id, dream_id)
        )
    """)
    op.create_index("ix_featured_dream", "featured_dreams", ["dream_id"])
    op.execute("ALTER TABLE room_profiles ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE featured_dreams ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("featured_dreams")
    op.drop_table("room_profiles")
