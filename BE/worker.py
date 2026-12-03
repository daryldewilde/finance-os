"""Background RQ worker and idempotent statement-processing pipeline."""

import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any

from redis import Redis
from rq import Queue, Retry
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from cache import bump_user_cache_version, close_redis
from config import settings
from db import ACTIVE_DATABASE_URL
from embeddings import (
    build_transaction_embedding_text,
    embed_texts,
    serialize_embedding_for_dialect,
)
from finance import get_or_create_category
from models import Account, StatementChunk, StatementImport, Transaction
from rag import chunk_structured_lines
from statement_processing import extract_statement_text, parse_csv_transactions

logger = logging.getLogger("finance_os.worker")

STATEMENT_QUEUE_NAME = "financeos-statements"


def _load_metadata(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


async def _commit_progress(
    db: AsyncSession,
    statement: StatementImport,
    *,
    status: str | None = None,
    progress: int | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    meta = _load_metadata(statement.statement_metadata)
    if progress is not None:
        meta["progress"] = progress
    if extra:
        meta.update(extra)
    if status is not None:
        statement.status = status
    statement.statement_metadata = json.dumps(meta)
    await db.commit()


async def process_statement_by_id(
    statement_id: int,
    *,
    db: AsyncSession,
    dialect_name: str,
) -> dict[str, Any]:
    """
    Parse, chunk, embed, and atomically persist a StatementImport by ID.

    Safe across crashes and retries: deletes any existing StatementChunks for
    `statement_id` before inserting fresh chunks and deduplicates CSV
    transactions by `external_reference`.
    """
    result = await db.execute(
        select(StatementImport).where(StatementImport.id == statement_id)
    )
    statement = result.scalars().first()
    if statement is None:
        raise ValueError(f"StatementImport {statement_id} not found.")

    contents = statement.statement_data or b""
    file_ext = (
        "." + statement.filename.rsplit(".", 1)[-1].lower()
        if "." in statement.filename
        else ""
    )

    try:
        await _commit_progress(
            db,
            statement,
            status="processing",
            progress=15,
            extra={"error": None, "size_bytes": len(contents)},
        )

        extracted_text = await asyncio.to_thread(
            extract_statement_text,
            statement.filename,
            contents,
        )

        imported_rows: list[dict[str, Any]] = []
        skipped_rows = 0
        if file_ext == ".csv":
            imported_rows, skipped_rows = await asyncio.to_thread(
                parse_csv_transactions,
                extracted_text,
            )

        await _commit_progress(
            db,
            statement,
            progress=30,
            extra={
                "extracted_text": extracted_text[:60000],
                "skipped_rows": skipped_rows,
            },
        )

        sim_delay = float(os.getenv("WORKER_SIMULATE_DELAY_SECONDS", "0") or "0")
        if sim_delay > 0:
            logger.info(
                "Simulating %.1fs processing delay | statement_id=%s",
                sim_delay,
                statement.id,
            )
            await asyncio.sleep(sim_delay)

        text_chunks = await asyncio.to_thread(
            chunk_structured_lines,
            extracted_text,
            max_chars=550,
            overlap_lines=2,
        )
        chunk_embeddings: list[list[float] | None] = [None] * len(text_chunks)
        if text_chunks and settings.GOOGLE_GENERATIVE_AI_API_KEY:
            try:
                chunk_embeddings = list(
                    await embed_texts([c.text for c in text_chunks])
                )
            except Exception as exc:
                logger.warning(
                    "Batch embedding for statement chunks failed (degrading cleanly): %s",
                    exc,
                )

        await _commit_progress(
            db,
            statement,
            progress=55,
            extra={"chunks_total": len(text_chunks)},
        )

        row_embeddings: list[list[float] | None] = [None] * len(imported_rows)
        if imported_rows and settings.GOOGLE_GENERATIVE_AI_API_KEY:
            try:
                embed_inputs = [
                    build_transaction_embedding_text(
                        merchant=row["merchant"],
                        category_name=row["category_name"],
                        transaction_type=row["transaction_type"],
                        amount=float(row["amount"]),
                    )
                    for row in imported_rows
                ]
                row_embeddings = list(await embed_texts(embed_inputs))
            except Exception as exc:
                logger.warning(
                    "Batch embedding for CSV upload failed (degrading cleanly): %s",
                    exc,
                )

        await _commit_progress(db, statement, progress=80)

        # Idempotency guard: clear any prior chunks for this statement before writing fresh chunks.
        await db.execute(
            delete(StatementChunk).where(StatementChunk.statement_id == statement.id)
        )
        for chunk, chunk_vec in zip(text_chunks, chunk_embeddings):
            db.add(
                StatementChunk(
                    statement_id=statement.id,
                    user_id=statement.user_id,
                    chunk_index=chunk.index + 1,
                    section=chunk.section,
                    content=chunk.text,
                    embedding=serialize_embedding_for_dialect(chunk_vec, dialect_name),
                )
            )

        existing_refs_res = await db.execute(
            select(Transaction.external_reference).where(
                Transaction.user_id == statement.user_id,
                Transaction.external_reference.like(f"statement:{statement.id}:row:%"),
            )
        )
        existing_refs = {ref for ref in existing_refs_res.scalars().all() if ref}

        newly_inserted_amount = 0.0
        for row_number, (row, vec) in enumerate(
            zip(imported_rows, row_embeddings), start=1
        ):
            ext_ref = f"statement:{statement.id}:row:{row_number}"
            if ext_ref in existing_refs:
                continue
            category = await get_or_create_category(
                db,
                statement.user_id,
                row["category_name"],
                row["transaction_type"],
            )
            db.add(
                Transaction(
                    user_id=statement.user_id,
                    account_id=statement.account_id,
                    category_id=category.id,
                    merchant=row["merchant"],
                    amount=row["amount"],
                    transaction_type=row["transaction_type"],
                    transaction_date=row["transaction_date"],
                    status="posted",
                    source="statement",
                    external_reference=ext_ref,
                    embedding=serialize_embedding_for_dialect(vec, dialect_name),
                )
            )
            newly_inserted_amount += float(row["amount"])

        if statement.account_id is not None and newly_inserted_amount != 0.0:
            account_res = await db.execute(
                select(Account).where(
                    Account.id == statement.account_id,
                    Account.user_id == statement.user_id,
                )
            )
            account = account_res.scalars().first()
            if account is not None:
                account.current_balance = (
                    float(account.current_balance or 0) + newly_inserted_amount
                )

        net_imported_amount = sum(float(row["amount"]) for row in imported_rows)
        statement.total_amount = net_imported_amount
        statement.status = "imported" if imported_rows else "uploaded"

        meta = _load_metadata(statement.statement_metadata)
        meta.update(
            {
                "progress": 100,
                "imported_transactions": len(imported_rows),
                "skipped_rows": skipped_rows,
                "chunks_indexed": len(text_chunks),
                "size_bytes": len(contents),
                "error": None,
                "completed_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        statement.statement_metadata = json.dumps(meta)
        await db.commit()
        await bump_user_cache_version(statement.user_id)

        logger.info(
            "Processed statement | id=%s user_id=%s status=%s chunks=%d imported_tx=%d",
            statement.id,
            statement.user_id,
            statement.status,
            len(text_chunks),
            len(imported_rows),
        )
        return {
            "id": statement.id,
            "filename": statement.filename,
            "status": statement.status,
            "progress": 100,
            "imported_transactions": len(imported_rows),
            "skipped_rows": skipped_rows,
            "chunks_indexed": len(text_chunks),
            "size_bytes": len(contents),
        }
    except Exception as exc:
        await db.rollback()
        try:
            err_res = await db.execute(
                select(StatementImport).where(StatementImport.id == statement_id)
            )
            failed_stmt = err_res.scalars().first()
            if failed_stmt is not None:
                meta = _load_metadata(failed_stmt.statement_metadata)
                meta["error"] = str(exc)[:500]
                failed_stmt.status = "failed"
                failed_stmt.statement_metadata = json.dumps(meta)
                await db.commit()
        except Exception as inner_exc:
            logger.warning(
                "Failed to persist statement failure status for id=%s: %s",
                statement_id,
                inner_exc,
            )
        raise


async def _run_isolated(statement_id: int) -> dict[str, Any]:
    """Run statement processing inside an isolated engine and event loop after RQ fork."""
    local_engine = create_async_engine(
        ACTIVE_DATABASE_URL,
        echo=False,
        hide_parameters=True,
    )
    local_session_factory = async_sessionmaker(
        bind=local_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    try:
        async with local_session_factory() as session:
            return await process_statement_by_id(
                statement_id,
                db=session,
                dialect_name=local_engine.dialect.name,
            )
    finally:
        await close_redis()
        await local_engine.dispose()


def process_statement_job(statement_id: int) -> dict[str, Any]:
    """Synchronous RQ job entrypoint executed inside forked worker processes."""
    return asyncio.run(_run_isolated(statement_id))


def enqueue_statement_processing(statement_id: int) -> str:
    """Enqueue a StatementImport ID into the Redis-backed RQ queue with automatic retries."""
    conn = Redis.from_url(
        settings.REDIS_URL,
        socket_connect_timeout=1.0,
        socket_timeout=2.0,
    )
    try:
        queue = Queue(STATEMENT_QUEUE_NAME, connection=conn)
        job = queue.enqueue(
            process_statement_job,
            statement_id,
            retry=Retry(max=3, interval=[2, 5, 10]),
            job_timeout=300,
        )
        return job.id
    finally:
        conn.close()
