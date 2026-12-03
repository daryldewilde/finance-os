"""One-shot idempotent migration from local SQLite to PostgreSQL 16 + pgvector + embedding backfill."""

import asyncio
from datetime import datetime, timezone
import sqlite3
import sys
from pathlib import Path

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from sqlalchemy import Boolean, DateTime, Float, Numeric, insert, select, text  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine  # noqa: E402
from sqlalchemy.orm import selectinload  # noqa: E402

from config import settings  # noqa: E402
from embeddings import build_transaction_embedding_text, embed_texts  # noqa: E402
from models import Base, Transaction  # noqa: E402

SQLITE_DB_PATH = BE_DIR / "finance_os.db"

MIGRATION_TABLE_ORDER = [
    "users",
    "accounts",
    "categories",
    "tags",
    "transactions",
    "transaction_tags",
    "budgets",
    "statement_imports",
    "chat_sessions",
    "chat_messages",
    "user_settings",
]


def _coerce_value(col_type, value):
    if value is None:
        return None
    if isinstance(col_type, Boolean):
        return bool(value)
    if isinstance(col_type, DateTime):
        if isinstance(value, datetime):
            return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)
    if isinstance(col_type, (Numeric, Float)):
        return float(value)
    if isinstance(value, memoryview):
        return bytes(value)
    return value


async def migrate_and_backfill() -> None:
    pg_url = settings.DATABASE_URL
    if not pg_url.startswith("postgresql"):
        raise SystemExit(f"DATABASE_URL must point to PostgreSQL, got: {pg_url}")

    engine = create_async_engine(pg_url, echo=False)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            await conn.run_sync(Base.metadata.create_all)
            await conn.execute(
                text("ALTER TABLE transactions ADD COLUMN IF NOT EXISTS embedding vector(768)")
            )
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_transactions_user_date "
                    "ON transactions (user_id, transaction_date DESC)"
                )
            )
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_transactions_embedding_hnsw "
                    "ON transactions USING hnsw (embedding vector_cosine_ops)"
                )
            )

        async with engine.begin() as conn:
            user_count = (await conn.execute(text("SELECT COUNT(*) FROM users"))).scalar_one()

        if user_count == 0 and SQLITE_DB_PATH.exists():
            sq = sqlite3.connect(str(SQLITE_DB_PATH))
            sq.row_factory = sqlite3.Row
            try:
                async with engine.begin() as conn:
                    for table_name in MIGRATION_TABLE_ORDER:
                        table = Base.metadata.tables[table_name]
                        sq_cols = {
                            r[1]
                            for r in sq.execute(f"PRAGMA table_info({table_name})").fetchall()
                        }
                        if not sq_cols:
                            continue
                        common_cols = [c.name for c in table.columns if c.name in sq_cols]
                        rows = sq.execute(
                            f"SELECT {', '.join(common_cols)} FROM {table_name}"
                        ).fetchall()
                        if table_name == "categories":
                            rows.sort(
                                key=lambda r: (
                                    r["parent_id"] is not None,
                                    r["id"],
                                )
                            )
                        if not rows:
                            continue
                        payload = [
                            {
                                col_name: _coerce_value(
                                    table.c[col_name].type, row[col_name]
                                )
                                for col_name in common_cols
                            }
                            for row in rows
                        ]
                        await conn.execute(insert(table), payload)
                        print(f"Copied {len(payload)} row(s) -> {table_name}")

                    for table_name in MIGRATION_TABLE_ORDER:
                        table = Base.metadata.tables[table_name]
                        if "id" in table.c:
                            await conn.execute(
                                text(
                                    f"SELECT setval(pg_get_serial_sequence('{table_name}', 'id'), "
                                    f"COALESCE((SELECT MAX(id) FROM {table_name}), 1), "
                                    f"(SELECT MAX(id) IS NOT NULL FROM {table_name}))"
                                )
                            )
                print("SQLite -> PostgreSQL migration completed cleanly.")
            finally:
                sq.close()
        else:
            print(f"Skipping row copy (Postgres already has {user_count} user(s)).")

        async with session_factory() as db:
            missing_result = await db.execute(
                select(Transaction)
                .options(selectinload(Transaction.category))
                .where(Transaction.embedding.is_(None))
                .order_by(Transaction.id)
            )
            missing_txs = missing_result.scalars().all()
            if not missing_txs:
                print("All transactions already have pgvector embeddings.")
            else:
                texts = [
                    build_transaction_embedding_text(
                        merchant=tx.merchant,
                        category_name=tx.category.name if tx.category else None,
                        description=tx.description,
                        notes=tx.notes,
                        transaction_type=tx.transaction_type,
                        amount=float(tx.amount),
                    )
                    for tx in missing_txs
                ]
                vectors = await embed_texts(texts)
                for tx, vec in zip(missing_txs, vectors):
                    tx.embedding = vec
                await db.commit()
                print(
                    f"Backfilled {len(missing_txs)} transaction(s) with 768-dim pgvector embeddings."
                )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(migrate_and_backfill())
