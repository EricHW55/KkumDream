"""Room chat. Send invalidations only, never content or credentials."""

from alembic import op

revision = "202612280003"
down_revision = "202612280002"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE room_chat (
            id uuid PRIMARY KEY,
            seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
            group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
            sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            client_id uuid NOT NULL,
            content varchar(300) NOT NULL CHECK (length(btrim(content)) > 0),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            hidden_at timestamptz,
            UNIQUE(group_id,sender_id,client_id)
        )
    """)
    op.create_index("ix_chat_room_seq", "room_chat", ["group_id", "seq"])
    op.create_index("ix_chat_sender_time", "room_chat", ["sender_id", "created_at"])
    op.execute("""
        CREATE TABLE chat_reads (
            member_id uuid PRIMARY KEY REFERENCES group_members(id) ON DELETE CASCADE,
            last_seq bigint NOT NULL
        )
    """)
    op.execute("ALTER TABLE room_chat ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE chat_reads ENABLE ROW LEVEL SECURITY")
    op.execute("""
        CREATE FUNCTION public.notify_chat_change() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_TABLE_NAME = 'user_blocks' THEN
            PERFORM pg_notify('kd_chat', 'reset:' || group_id::text)
            FROM public.group_members WHERE user_id = COALESCE(NEW.blocker_id, OLD.blocker_id);
          ELSIF TG_OP = 'INSERT' THEN
            PERFORM pg_notify('kd_chat', 'new:' || NEW.group_id::text);
          ELSE
            PERFORM pg_notify('kd_chat', 'reset:' || OLD.group_id::text);
          END IF;
          RETURN NULL;
        END $$
    """)
    for table, events in [
        ("room_chat", "INSERT OR UPDATE OR DELETE"),
        ("group_members", "DELETE"),
        ("user_blocks", "INSERT OR DELETE"),
    ]:
        op.execute(f"""CREATE TRIGGER notify_chat AFTER {events} ON {table}
            FOR EACH ROW EXECUTE FUNCTION public.notify_chat_change()""")


def downgrade() -> None:
    for table in ("room_chat", "group_members", "user_blocks"):
        op.execute(f"DROP TRIGGER notify_chat ON {table}")
    op.execute("DROP FUNCTION public.notify_chat_change()")
    op.drop_table("chat_reads")
    op.drop_table("room_chat")
