from __future__ import annotations

import logging
import sqlite3
from pathlib import Path
from typing import Any, AsyncIterator, Iterator, Optional, Sequence

import psycopg
from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import (
    BaseCheckpointSaver,
    ChannelVersions,
    Checkpoint,
    CheckpointMetadata,
    CheckpointTuple,
    get_checkpoint_id,
)

from app.config.settings import get_settings

logger = logging.getLogger(__name__)


class FindlyDurableCheckpointer(BaseCheckpointSaver[str]):
    """
    Durable LangGraph checkpointer backed by PostgreSQL (`langgraph_checkpoints`)
    when DATABASE_URL is configured, with automatic durable SQLite fallback
    so workflow state and human-review interrupts survive restarts in any environment.
    """

    def __init__(self, sqlite_path: Optional[str] = None) -> None:
        super().__init__()
        settings = get_settings()
        self._sqlite_path = sqlite_path or settings.checkpoint_sqlite_path
        self._sqlite_initialized = False

    def _use_postgres(self) -> bool:
        return get_settings().is_database_configured()

    def _pg_connect(self) -> psycopg.Connection:
        return psycopg.connect(
            get_settings().database_url,
            prepare_threshold=None,
            connect_timeout=10,
        )

    def _get_sqlite(self) -> sqlite3.Connection:
        path = Path(self._sqlite_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path))
        if not self._sqlite_initialized:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS langgraph_checkpoints (
                  thread_id TEXT NOT NULL,
                  checkpoint_ns TEXT NOT NULL DEFAULT '',
                  checkpoint_id TEXT NOT NULL,
                  parent_checkpoint_id TEXT,
                  checkpoint_type TEXT NOT NULL,
                  meta_type TEXT NOT NULL DEFAULT 'msgpack',
                  checkpoint_blob BLOB NOT NULL,
                  metadata_blob BLOB NOT NULL,
                  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
                );
                CREATE TABLE IF NOT EXISTS langgraph_checkpoint_writes (
                  thread_id TEXT NOT NULL,
                  checkpoint_ns TEXT NOT NULL DEFAULT '',
                  checkpoint_id TEXT NOT NULL,
                  task_id TEXT NOT NULL,
                  idx INTEGER NOT NULL,
                  channel TEXT NOT NULL,
                  value_type TEXT NOT NULL,
                  value_blob BLOB NOT NULL,
                  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
                );
                """
            )
            cols = {row[1] for row in conn.execute("PRAGMA table_info(langgraph_checkpoints)").fetchall()}
            if "meta_type" not in cols:
                conn.execute("ALTER TABLE langgraph_checkpoints ADD COLUMN meta_type TEXT NOT NULL DEFAULT 'msgpack'")
            conn.commit()
            self._sqlite_initialized = True
        return conn

    def get_tuple(self, config: RunnableConfig) -> CheckpointTuple | None:
        thread_id = str(config["configurable"]["thread_id"])
        checkpoint_ns = str(config["configurable"].get("checkpoint_ns", ""))
        checkpoint_id = get_checkpoint_id(config)

        if self._use_postgres():
            with self._pg_connect() as conn:
                with conn.cursor() as cur:
                    if checkpoint_id:
                        cur.execute(
                            """
                            SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                            FROM langgraph_checkpoints
                            WHERE thread_id = %s AND checkpoint_ns = %s AND checkpoint_id = %s
                            """,
                            (thread_id, checkpoint_ns, checkpoint_id),
                        )
                    else:
                        cur.execute(
                            """
                            SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                            FROM langgraph_checkpoints
                            WHERE thread_id = %s AND checkpoint_ns = %s
                            ORDER BY created_at DESC, checkpoint_id DESC
                            LIMIT 1
                            """,
                            (thread_id, checkpoint_ns),
                        )
                    row = cur.fetchone()
                    if not row:
                        return None
                    cid, parent_cid, cp_type, meta_type, cp_blob, meta_blob = row
                    cur.execute(
                        """
                        SELECT task_id, channel, value_type, value_blob
                        FROM langgraph_checkpoint_writes
                        WHERE thread_id = %s AND checkpoint_ns = %s AND checkpoint_id = %s
                        ORDER BY task_id, idx
                        """,
                        (thread_id, checkpoint_ns, cid),
                    )
                    writes = [
                        (t_id, ch, self.serde.loads_typed((v_type, bytes(v_blob))))
                        for t_id, ch, v_type, v_blob in cur.fetchall()
                    ]
                    return CheckpointTuple(
                        config={"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": cid}},
                        checkpoint=self.serde.loads_typed((cp_type, bytes(cp_blob))),
                        metadata=self.serde.loads_typed((meta_type, bytes(meta_blob))),
                        parent_config=(
                            {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": parent_cid}}
                            if parent_cid
                            else None
                        ),
                        pending_writes=writes,
                    )

        conn = self._get_sqlite()
        try:
            cur = conn.cursor()
            if checkpoint_id:
                cur.execute(
                    """
                    SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                    FROM langgraph_checkpoints
                    WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
                    """,
                    (thread_id, checkpoint_ns, checkpoint_id),
                )
            else:
                cur.execute(
                    """
                    SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                    FROM langgraph_checkpoints
                    WHERE thread_id = ? AND checkpoint_ns = ?
                    ORDER BY rowid DESC
                    LIMIT 1
                    """,
                    (thread_id, checkpoint_ns),
                )
            row = cur.fetchone()
            if not row:
                return None
            cid, parent_cid, cp_type, meta_type, cp_blob, meta_blob = row
            cur.execute(
                """
                SELECT task_id, channel, value_type, value_blob
                FROM langgraph_checkpoint_writes
                WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?
                ORDER BY task_id, idx
                """,
                (thread_id, checkpoint_ns, cid),
            )
            writes = [
                (t_id, ch, self.serde.loads_typed((v_type, bytes(v_blob))))
                for t_id, ch, v_type, v_blob in cur.fetchall()
            ]
            return CheckpointTuple(
                config={"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": cid}},
                checkpoint=self.serde.loads_typed((cp_type, bytes(cp_blob))),
                metadata=self.serde.loads_typed((meta_type, bytes(meta_blob))),
                parent_config=(
                    {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": parent_cid}}
                    if parent_cid
                    else None
                ),
                pending_writes=writes,
            )
        finally:
            conn.close()

    def list(
        self,
        config: RunnableConfig | None,
        *,
        filter: dict[str, Any] | None = None,
        before: RunnableConfig | None = None,
        limit: int | None = None,
    ) -> Iterator[CheckpointTuple]:
        if not config:
            return
        thread_id = str(config["configurable"]["thread_id"])
        checkpoint_ns = str(config["configurable"].get("checkpoint_ns", ""))
        max_rows = limit or 20

        if self._use_postgres():
            with self._pg_connect() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                        FROM langgraph_checkpoints
                        WHERE thread_id = %s AND checkpoint_ns = %s
                        ORDER BY created_at DESC
                        LIMIT %s
                        """,
                        (thread_id, checkpoint_ns, max_rows),
                    )
                    for cid, parent_cid, cp_type, meta_type, cp_blob, meta_blob in cur.fetchall():
                        yield CheckpointTuple(
                            config={"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": cid}},
                            checkpoint=self.serde.loads_typed((cp_type, bytes(cp_blob))),
                            metadata=self.serde.loads_typed((meta_type, bytes(meta_blob))),
                            parent_config=(
                                {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": parent_cid}}
                                if parent_cid
                                else None
                            ),
                            pending_writes=[],
                        )
            return

        conn = self._get_sqlite()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT checkpoint_id, parent_checkpoint_id, checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                FROM langgraph_checkpoints
                WHERE thread_id = ? AND checkpoint_ns = ?
                ORDER BY rowid DESC
                LIMIT ?
                """,
                (thread_id, checkpoint_ns, max_rows),
            )
            for cid, parent_cid, cp_type, meta_type, cp_blob, meta_blob in cur.fetchall():
                yield CheckpointTuple(
                    config={"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": cid}},
                    checkpoint=self.serde.loads_typed((cp_type, bytes(cp_blob))),
                    metadata=self.serde.loads_typed((meta_type, bytes(meta_blob))),
                    parent_config=(
                        {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": parent_cid}}
                        if parent_cid
                        else None
                    ),
                    pending_writes=[],
                )
        finally:
            conn.close()

    def put(
        self,
        config: RunnableConfig,
        checkpoint: Checkpoint,
        metadata: CheckpointMetadata,
        new_versions: ChannelVersions,
    ) -> RunnableConfig:
        thread_id = str(config["configurable"]["thread_id"])
        checkpoint_ns = str(config["configurable"].get("checkpoint_ns", ""))
        parent_id = config["configurable"].get("checkpoint_id")
        cid = str(checkpoint["id"])
        cp_type, cp_blob = self.serde.dumps_typed(checkpoint)
        meta_type, meta_blob = self.serde.dumps_typed(metadata)

        if self._use_postgres():
            with self._pg_connect() as conn:
                conn.execute(
                    """
                    INSERT INTO langgraph_checkpoints (
                      thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id,
                      checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id) DO UPDATE SET
                      checkpoint_type = EXCLUDED.checkpoint_type,
                      meta_type = EXCLUDED.meta_type,
                      checkpoint_blob = EXCLUDED.checkpoint_blob,
                      metadata_blob = EXCLUDED.metadata_blob
                    """,
                    (thread_id, checkpoint_ns, cid, parent_id, cp_type, meta_type, cp_blob, meta_blob),
                )
                conn.commit()
        else:
            conn = self._get_sqlite()
            try:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO langgraph_checkpoints (
                      thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id,
                      checkpoint_type, meta_type, checkpoint_blob, metadata_blob
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (thread_id, checkpoint_ns, cid, parent_id, cp_type, meta_type, cp_blob, meta_blob),
                )
                conn.commit()
            finally:
                conn.close()

        return {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns, "checkpoint_id": cid}}

    def put_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        thread_id = str(config["configurable"]["thread_id"])
        checkpoint_ns = str(config["configurable"].get("checkpoint_ns", ""))
        cid = str(config["configurable"]["checkpoint_id"])

        if self._use_postgres():
            with self._pg_connect() as conn:
                for idx, (channel, value) in enumerate(writes):
                    v_type, v_blob = self.serde.dumps_typed(value)
                    conn.execute(
                        """
                        INSERT INTO langgraph_checkpoint_writes (
                          thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, value_type, value_blob
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (thread_id, checkpoint_ns, checkpoint_id, task_id, idx) DO NOTHING
                        """,
                        (thread_id, checkpoint_ns, cid, task_id, idx, channel, v_type, v_blob),
                    )
                conn.commit()
            return

        conn = self._get_sqlite()
        try:
            for idx, (channel, value) in enumerate(writes):
                v_type, v_blob = self.serde.dumps_typed(value)
                conn.execute(
                    """
                    INSERT OR IGNORE INTO langgraph_checkpoint_writes (
                      thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, value_type, value_blob
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (thread_id, checkpoint_ns, cid, task_id, idx, channel, v_type, v_blob),
                )
            conn.commit()
        finally:
            conn.close()

    async def aget_tuple(self, config: RunnableConfig) -> CheckpointTuple | None:
        return self.get_tuple(config)

    async def alist(
        self,
        config: RunnableConfig | None,
        *,
        filter: dict[str, Any] | None = None,
        before: RunnableConfig | None = None,
        limit: int | None = None,
    ) -> AsyncIterator[CheckpointTuple]:
        for item in self.list(config, filter=filter, before=before, limit=limit):
            yield item

    async def aput(
        self,
        config: RunnableConfig,
        checkpoint: Checkpoint,
        metadata: CheckpointMetadata,
        new_versions: ChannelVersions,
    ) -> RunnableConfig:
        return self.put(config, checkpoint, metadata, new_versions)

    async def aput_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        self.put_writes(config, writes, task_id, task_path)
