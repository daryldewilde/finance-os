"""Async Gemini embedding generation and pgvector / SQLite semantic search helpers."""

import asyncio
import json
import logging
import math
from typing import Any

from google import genai
from google.genai import types
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from config import settings
from models import StatementChunk, StatementImport, Transaction

logger = logging.getLogger("finance_os.embeddings")

EMBEDDING_DIMENSIONS = 768
EMBEDDING_MODELS = ("gemini-embedding-001",)


def build_transaction_embedding_text(
    *,
    merchant: str,
    category_name: str | None = None,
    description: str | None = None,
    notes: str | None = None,
    transaction_type: str = "expense",
    amount: float | None = None,
) -> str:
    """Build a canonical text representation of a transaction for embedding."""
    parts = [merchant.strip()]
    if category_name and category_name.strip():
        parts.append(f"Category: {category_name.strip()}")
    if transaction_type:
        parts.append(f"Type: {transaction_type.strip()}")
    if amount is not None:
        parts.append(f"Amount: {abs(float(amount)):.2f} XOF")
    if description and description.strip():
        parts.append(f"Description: {description.strip()}")
    if notes and notes.strip():
        parts.append(f"Notes: {notes.strip()}")
    return " | ".join(part for part in parts if part)


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Compute cosine similarity between two equal-length vectors in plain Python."""
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


async def embed_texts(texts: list[str]) -> list[list[float]]:
    """Generate normalized 768-dim Gemini embeddings for a list of strings."""
    if not texts:
        return []
    api_key = settings.GOOGLE_GENERATIVE_AI_API_KEY
    if not api_key:
        raise RuntimeError("GOOGLE_GENERATIVE_AI_API_KEY is not configured.")

    config = types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIMENSIONS)
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=12_000,
            retry_options=types.HttpRetryOptions(attempts=2),
        ),
    )
    last_error: Exception | None = None
    try:
        for model_name in EMBEDDING_MODELS:
            try:
                all_vectors: list[list[float]] = []
                batch_size = 50
                for start in range(0, len(texts), batch_size):
                    batch = texts[start : start + batch_size]
                    response = await asyncio.wait_for(
                        client.aio.models.embed_content(
                            model=model_name,
                            contents=batch,
                            config=config,
                        ),
                        timeout=15.0,
                    )
                    batch_vectors = [
                        list(emb.values) for emb in (response.embeddings or [])
                    ]
                    if len(batch_vectors) != len(batch):
                        raise RuntimeError(
                            f"Embedding count mismatch: expected {len(batch)}, got {len(batch_vectors)}"
                        )
                    all_vectors.extend(batch_vectors)
                return all_vectors
            except Exception as exc:
                last_error = exc
                logger.warning(
                    "Embedding model %s failed, trying next candidate: %s",
                    model_name,
                    exc,
                )
        raise RuntimeError(f"All embedding models failed: {last_error}")
    finally:
        try:
            await client.aio.aclose()
        except Exception:
            pass


async def embed_text(text: str) -> list[float] | None:
    """Embed a single text safely; returns None when AI key is missing or unreachable."""
    cleaned = text.strip()
    if not cleaned or not settings.GOOGLE_GENERATIVE_AI_API_KEY:
        return None
    try:
        vectors = await embed_texts([cleaned])
        return vectors[0] if vectors else None
    except Exception as exc:
        logger.warning("Could not generate embedding cleanly (degrading to None): %s", exc)
        return None


def serialize_embedding_for_dialect(
    embedding: list[float] | None,
    dialect_name: str,
) -> Any:
    """Format an embedding vector for PostgreSQL pgvector or SQLite TEXT fallback."""
    if embedding is None:
        return None
    if dialect_name == "sqlite":
        return json.dumps(embedding)
    return embedding


def _parse_stored_embedding(raw_value: Any) -> list[float] | None:
    if raw_value is None:
        return None
    if isinstance(raw_value, (list, tuple)):
        return [float(v) for v in raw_value]
    if isinstance(raw_value, str):
        try:
            parsed = json.loads(raw_value)
            if isinstance(parsed, list):
                return [float(v) for v in parsed]
        except Exception:
            return None
    try:
        return [float(v) for v in raw_value]
    except Exception:
        return None


async def semantic_search_user_transactions(
    *,
    db: AsyncSession,
    user_id: int,
    query_text: str,
    limit: int = 10,
) -> tuple[str, list[tuple[Transaction, float]]]:
    """Perform tenant-scoped semantic similarity search over a user's transactions."""
    query_vec = await embed_text(query_text)
    if query_vec is None:
        raise ValueError("Could not generate an embedding for the search query.")

    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else "postgresql"

    if dialect_name == "postgresql":
        distance_expr = Transaction.embedding.cosine_distance(query_vec).label("distance")
        stmt = (
            select(Transaction, distance_expr)
            .options(selectinload(Transaction.category))
            .where(
                Transaction.user_id == user_id,
                Transaction.embedding.is_not(None),
            )
            .order_by(distance_expr.asc())
            .limit(limit)
        )
        result = await db.execute(stmt)
        rows = result.all()
        matches = [
            (tx, round(max(0.0, 1.0 - float(distance)), 4))
            for tx, distance in rows
        ]
        return "pgvector", matches

    stmt = (
        select(Transaction)
        .options(selectinload(Transaction.category))
        .where(
            Transaction.user_id == user_id,
            Transaction.embedding.is_not(None),
        )
    )
    result = await db.execute(stmt)
    transactions = result.scalars().all()
    scored: list[tuple[Transaction, float]] = []
    for tx in transactions:
        vec = _parse_stored_embedding(tx.embedding)
        if vec and len(vec) == len(query_vec):
            score = round(max(0.0, cosine_similarity(query_vec, vec)), 4)
            scored.append((tx, score))
    scored.sort(key=lambda item: item[1], reverse=True)
    return "sqlite_python_fallback", scored[:limit]


async def semantic_search_statement_chunks(
    *,
    db: AsyncSession,
    user_id: int,
    query_text: str,
    limit: int = 4,
    statement_id: int | None = None,
) -> tuple[str, list[tuple[StatementChunk, str, float]]]:
    """Perform tenant-scoped semantic retrieval over a user's chunked statements."""
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else "postgresql"
    backend = "pgvector" if dialect_name == "postgresql" else "sqlite_python_fallback"

    exists_stmt = select(StatementChunk.id).where(
        StatementChunk.user_id == user_id,
        StatementChunk.embedding.is_not(None),
    )
    if statement_id is not None:
        exists_stmt = exists_stmt.where(StatementChunk.statement_id == statement_id)
    exists_res = await db.execute(exists_stmt.limit(1))
    if exists_res.scalar_one_or_none() is None:
        return backend, []

    query_vec = await embed_text(query_text)
    if query_vec is None:
        raise ValueError("Could not generate an embedding for the statement query.")

    if dialect_name == "postgresql":
        distance_expr = StatementChunk.embedding.cosine_distance(query_vec).label("distance")
        stmt = (
            select(StatementChunk, StatementImport.filename, distance_expr)
            .join(StatementImport, StatementChunk.statement_id == StatementImport.id)
            .where(
                StatementChunk.user_id == user_id,
                StatementChunk.embedding.is_not(None),
            )
        )
        if statement_id is not None:
            stmt = stmt.where(StatementChunk.statement_id == statement_id)
        stmt = stmt.order_by(distance_expr.asc()).limit(limit)
        result = await db.execute(stmt)
        rows = result.all()
        matches = [
            (chunk, filename, round(max(0.0, 1.0 - float(distance)), 4))
            for chunk, filename, distance in rows
        ]
        return "pgvector", matches

    stmt = (
        select(StatementChunk, StatementImport.filename)
        .join(StatementImport, StatementChunk.statement_id == StatementImport.id)
        .where(
            StatementChunk.user_id == user_id,
            StatementChunk.embedding.is_not(None),
        )
    )
    if statement_id is not None:
        stmt = stmt.where(StatementChunk.statement_id == statement_id)
    result = await db.execute(stmt)
    scored: list[tuple[StatementChunk, str, float]] = []
    for chunk, filename in result.all():
        vec = _parse_stored_embedding(chunk.embedding)
        if vec and len(vec) == len(query_vec):
            score = round(max(0.0, cosine_similarity(query_vec, vec)), 4)
            scored.append((chunk, filename, score))
    scored.sort(key=lambda item: item[2], reverse=True)
    return "sqlite_python_fallback", scored[:limit]
