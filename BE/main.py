import asyncio
import hashlib
import logging
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, time as dt_time, timezone
from time import perf_counter, time
import uuid

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from cache import bump_user_cache_version, check_redis_rate_limit, close_redis, ping_redis
from config import settings
from db import engine, get_async_db
from agent import router as agent_router
from assistant import router as assistant_router
from embeddings import (
    build_transaction_embedding_text,
    embed_text,
    semantic_search_user_transactions,
    serialize_embedding_for_dialect,
)
from finance import get_or_create_category, router as finance_router
from models import Account, Base, Category, Tag, User, Transaction
from observability import metrics
from schema import (
    PaginatedTransactionResponse,
    SemanticSearchResponse,
    TokenResponse,
    TransactionCreateInput,
    TransactionRead,
    UserCreateInput,
    UserLoginInput,
)
from security_guard import escape_like_pattern, request_id_var
from utils.security import create_access_token, get_current_user, get_password_hash, verify_password

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create tables automatically on startup if they don't exist
    async with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
        if engine.dialect.name == "postgresql":
            await conn.execute(
                text(
                    "ALTER TABLE user_settings "
                    "ADD COLUMN IF NOT EXISTS weekly_summary_enabled BOOLEAN NOT NULL DEFAULT TRUE"
                )
            )
            await conn.execute(
                text(
                    "ALTER TABLE user_settings "
                    "ADD COLUMN IF NOT EXISTS proactive_insights_enabled BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
            await conn.execute(
                text(
                    "ALTER TABLE user_settings "
                    "ADD COLUMN IF NOT EXISTS language VARCHAR(10) NOT NULL DEFAULT 'en'"
                )
            )
            await conn.execute(
                text("ALTER TABLE statement_imports ADD COLUMN IF NOT EXISTS statement_data BYTEA")
            )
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
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_statement_chunks_embedding_hnsw "
                    "ON statement_chunks USING hnsw (embedding vector_cosine_ops)"
                )
            )
            await conn.execute(
                text("ALTER TABLE transactions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128)")
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_user_idempotency_key "
                    "ON transactions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
                )
            )
        elif engine.dialect.name == "sqlite":
            cols_res = await conn.execute(text("PRAGMA table_info(user_settings)"))
            col_names = {row[1] for row in cols_res.fetchall()}
            if "language" not in col_names:
                await conn.execute(
                    text("ALTER TABLE user_settings ADD COLUMN language VARCHAR(10) NOT NULL DEFAULT 'en'")
                )
            tx_cols_res = await conn.execute(text("PRAGMA table_info(transactions)"))
            tx_col_names = {row[1] for row in tx_cols_res.fetchall()}
            if "embedding" not in tx_col_names:
                await conn.execute(
                    text("ALTER TABLE transactions ADD COLUMN embedding TEXT")
                )
            if "idempotency_key" not in tx_col_names:
                await conn.execute(
                    text("ALTER TABLE transactions ADD COLUMN idempotency_key VARCHAR(128)")
                )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_user_idempotency_key "
                    "ON transactions (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
                )
            )
    yield
    # Clean up connections on shutdown
    await close_redis()
    await engine.dispose()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(name)s - %(message)s",
)
logger = logging.getLogger("finance_os")

RATE_LIMIT_WINDOW_SECONDS = 60
RATE_LIMIT_MAX_REQUESTS = 60
RATE_LIMIT_BUCKETS = defaultdict(deque)

app = FastAPI(
    title="Finance OS API",
    lifespan=lifespan,
    version="1.0.0"
)


@app.exception_handler(OperationalError)
@app.exception_handler(DBAPIError)
async def db_unavailable_handler(request: Request, exc: Exception):
    """Graceful HTTP 503 degradation whenever PostgreSQL is temporarily unreachable."""
    metrics.record_db_error()
    req_id = request_id_var.get("-")
    logger.error(
        "Database unavailable during %s %s | request_id=%s error=%s",
        request.method,
        request.url.path,
        req_id,
        exc,
    )
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "status": "degraded",
            "detail": "Database is temporarily unavailable. Please retry shortly.",
            "request_id": req_id,
        },
        headers={"X-Request-ID": req_id},
    )


@app.middleware("http")
async def rate_limit_and_log(request: Request, call_next):
    raw_req_id = request.headers.get("x-request-id")
    req_id = (raw_req_id.strip() if raw_req_id and raw_req_id.strip() else uuid.uuid4().hex[:12])[:32]
    req_token = request_id_var.set(req_id)

    try:
        forwarded_for = request.headers.get("x-forwarded-for")
        client_ip = (
            forwarded_for.split(",")[0].strip()
            if forwarded_for
            else (request.client.host if request.client else "unknown")
        )
        auth_header = request.headers.get("authorization", "")
        client_key = (
            f"token:{hashlib.sha256(auth_header.encode('utf-8')).hexdigest()[:16]}"
            if auth_header.startswith("Bearer ")
            else f"ip:{client_ip}"
        )
        path = request.url.path
        redis_allowed = await check_redis_rate_limit(
            client_key, path, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_SECONDS
        )
        if redis_allowed is False:
            metrics.record_request(path, status.HTTP_429_TOO_MANY_REQUESTS, 0.0)
            logger.warning("Rate limit exceeded (Redis) | request_id=%s ip=%s path=%s", req_id, client_ip, path)
            return JSONResponse(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                content={"detail": "Too many requests. Please try again later."},
                headers={"X-Request-ID": req_id},
            )
        if redis_allowed is None:
            now = time()
            cutoff = now - RATE_LIMIT_WINDOW_SECONDS

            if len(RATE_LIMIT_BUCKETS) > 5000:
                stale_keys = [
                    key for key, q in list(RATE_LIMIT_BUCKETS.items()) if not q or q[-1] <= cutoff
                ]
                for key in stale_keys:
                    RATE_LIMIT_BUCKETS.pop(key, None)

            bucket_key = (client_key, path)
            bucket = RATE_LIMIT_BUCKETS[bucket_key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            bucket.append(now)

            if len(bucket) > RATE_LIMIT_MAX_REQUESTS:
                metrics.record_request(path, status.HTTP_429_TOO_MANY_REQUESTS, 0.0)
                logger.warning("Rate limit exceeded (memory fallback) | request_id=%s ip=%s path=%s", req_id, client_ip, path)
                return JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content={"detail": "Too many requests. Please try again later."},
                    headers={"X-Request-ID": req_id},
                )

        start = time()
        logger.info("Incoming %s %s | request_id=%s ip=%s", request.method, path, req_id, client_ip)

        try:
            response = await call_next(request)
            duration_ms = round((time() - start) * 1000, 2)
            metrics.record_request(path, response.status_code, duration_ms)
            response.headers["X-Request-ID"] = req_id
            logger.info(
                "Completed %s %s | request_id=%s ip=%s duration_ms=%s status=%s",
                request.method,
                path,
                req_id,
                client_ip,
                duration_ms,
                response.status_code,
            )
            return response
        except Exception:
            duration_ms = round((time() - start) * 1000, 2)
            metrics.record_request(path, status.HTTP_500_INTERNAL_SERVER_ERROR, duration_ms)
            logger.exception(
                "Unhandled exception while processing %s %s | request_id=%s ip=%s duration_ms=%s",
                request.method,
                path,
                req_id,
                client_ip,
                duration_ms,
            )
            raise
    finally:
        request_id_var.reset(req_token)

auth_router = APIRouter(prefix="/auth", tags=["Authentication"])


async def _probe_dependencies(db: AsyncSession) -> dict:
    db_ok = False
    db_latency_ms: float | None = None
    db_start = perf_counter()
    try:
        await asyncio.wait_for(db.execute(text("SELECT 1")), timeout=2.0)
        db_ok = True
        db_latency_ms = round((perf_counter() - db_start) * 1000, 2)
    except Exception as exc:
        metrics.record_db_error()
        logger.warning("Database health probe failed: %s", exc)

    redis_ok, redis_latency_ms = await ping_redis()
    overall = "ok" if (db_ok and redis_ok) else ("degraded_cache" if db_ok else "degraded")
    return {
        "status": overall,
        "database": {
            "status": "ok" if db_ok else "unreachable",
            "dialect": engine.dialect.name,
            "latency_ms": db_latency_ms,
        },
        "redis": {
            "status": "ok" if redis_ok else "unreachable",
            "latency_ms": redis_latency_ms,
        },
    }


# 5. Core Root & Operational Endpoints
@app.get("/", include_in_schema=False)
def api_root(request: Request):
    return {
        "status": "healthy",
        "service": request.app.title,
        "version": request.app.version,
        "environment": settings.ENVIRONMENT
    }


@app.get("/health", tags=["Operations"])
async def health_check(response: Response, db: AsyncSession = Depends(get_async_db)):
    """Probe PostgreSQL and Redis reachability without crashing on dependency failure."""
    probe = await _probe_dependencies(db)
    if probe["database"]["status"] != "ok":
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {
        **probe,
        "service": app.title,
        "version": app.version,
        "request_id": request_id_var.get("-"),
    }


@app.get("/metrics", tags=["Operations"])
async def get_runtime_metrics():
    """Return in-process latency percentiles, error rate, and AI token/cost telemetry."""
    return metrics.get_metrics_snapshot()


@app.get("/ops/cost", tags=["Operations"])
async def get_cost_and_reliability_dashboard(
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    """Return dependency health, AI unit economics, 1,000-user projection, and reliability stats."""
    dependencies = await _probe_dependencies(db)
    dashboard = metrics.get_cost_dashboard(user.id)
    return {
        "dependencies": dependencies,
        **dashboard,
    }
    
def _parse_iso_date_bound(value: str, *, end_of_day: bool = False) -> datetime:
    cleaned = value.strip()
    try:
        if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
            parsed_date = datetime.strptime(cleaned, "%Y-%m-%d").date()
            bound_time = dt_time(23, 59, 59, 999999) if end_of_day else dt_time(0, 0, 0)
            return datetime.combine(parsed_date, bound_time, tzinfo=timezone.utc)
        parsed = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid date format: {value}",
        ) from exc


@app.get("/transactions", response_model=PaginatedTransactionResponse, status_code=status.HTTP_200_OK)
async def get_transactions(
    account_id: int | None = None,
    category_id: int | None = None,
    transaction_type: str | None = None,
    status: str | None = None,
    merchant: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    limit: int = 25,
    offset: int = 0,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    if limit < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="limit must be at least 1")
    if offset < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="offset must be at least 0")
    if limit > 100:
        limit = 100

    query = select(Transaction).where(Transaction.user_id == user.id)

    if account_id is not None:
        query = query.where(Transaction.account_id == account_id)
    if category_id is not None:
        query = query.where(Transaction.category_id == category_id)
    if transaction_type:
        query = query.where(Transaction.transaction_type == transaction_type)
    if status:
        query = query.where(Transaction.status == status)
    if merchant:
        safe_merchant = escape_like_pattern(merchant.strip())
        query = query.where(Transaction.merchant.ilike(f"%{safe_merchant}%", escape="\\"))
    if start_date:
        query = query.where(Transaction.transaction_date >= _parse_iso_date_bound(start_date, end_of_day=False))
    if end_date:
        query = query.where(Transaction.transaction_date <= _parse_iso_date_bound(end_date, end_of_day=True))

    total_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(total_query)
    total = total_result.scalar_one()

    ordered_query = (
        query.options(selectinload(Transaction.category))
        .order_by(Transaction.transaction_date.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await db.execute(ordered_query)
    items = result.scalars().all()

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": (offset + len(items)) < total,
    }

@app.get("/transactions/semantic-search", response_model=SemanticSearchResponse, status_code=status.HTTP_200_OK)
async def semantic_search_transactions(
    q: str,
    limit: int = 10,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    query_text = q.strip()
    if not query_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Query parameter 'q' must not be empty.",
        )
    clamped_limit = max(1, min(50, limit))
    try:
        backend, matches = await semantic_search_user_transactions(
            db=db,
            user_id=user.id,
            query_text=query_text,
            limit=clamped_limit,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    return {
        "query": query_text,
        "backend": backend,
        "results": [
            {"transaction": tx, "similarity": score}
            for tx, score in matches
        ],
    }

@app.get("/transactions/{transaction_id}", response_model=TransactionRead, status_code=status.HTTP_200_OK)
async def get_transaction(transaction_id: int, db: AsyncSession = Depends(get_async_db), user: User = Depends(get_current_user)):
    query = (
        select(Transaction)
        .options(selectinload(Transaction.category))
        .where(Transaction.id == transaction_id, Transaction.user_id == user.id)
    )
    result = await db.execute(query)
    transaction = result.scalars().first()
    if not transaction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    return transaction

@app.post("/transactions", response_model=TransactionRead, status_code=status.HTTP_201_CREATED)
async def create_transaction(
    transaction_in: TransactionCreateInput,
    response: Response,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    clean_idem_key = (
        idempotency_key.strip()[:128]
        if idempotency_key and idempotency_key.strip()
        else None
    )
    if clean_idem_key is not None:
        existing_res = await db.execute(
            select(Transaction)
            .options(selectinload(Transaction.category))
            .where(
                Transaction.user_id == user.id,
                Transaction.idempotency_key == clean_idem_key,
            )
        )
        existing_tx = existing_res.scalars().first()
        if existing_tx is not None:
            response.headers["X-Idempotency-Replayed"] = "true"
            return existing_tx

    data = transaction_in.model_dump(exclude={"tag_ids", "category_name"})
    normalized_type = "income" if transaction_in.transaction_type.lower() == "income" else "expense"
    data["transaction_type"] = normalized_type
    data["amount"] = abs(transaction_in.amount) if normalized_type == "income" else -abs(transaction_in.amount)
    data["idempotency_key"] = clean_idem_key

    account: Account | None = None
    if transaction_in.account_id is not None:
        account_result = await db.execute(
            select(Account).where(
                Account.id == transaction_in.account_id,
                Account.user_id == user.id,
            )
        )
        account = account_result.scalars().first()
        if account is None:
            raise HTTPException(status_code=404, detail="Account not found.")

    category: Category | None = None
    if transaction_in.category_id is not None:
        category_result = await db.execute(
            select(Category).where(
                Category.id == transaction_in.category_id,
                Category.user_id == user.id,
            )
        )
        category = category_result.scalars().first()
        if category is None:
            raise HTTPException(status_code=404, detail="Category not found.")
    elif transaction_in.category_name:
        category = await get_or_create_category(
            db,
            user.id,
            transaction_in.category_name,
            normalized_type,
        )
        data["category_id"] = category.id

    embed_input = build_transaction_embedding_text(
        merchant=transaction_in.merchant,
        category_name=category.name if category is not None else None,
        description=transaction_in.description,
        notes=transaction_in.notes,
        transaction_type=normalized_type,
        amount=float(data["amount"]),
    )
    vector = await embed_text(embed_input)
    data["embedding"] = serialize_embedding_for_dialect(vector, engine.dialect.name)

    new_transaction = Transaction(**data, user_id=user.id)
    if transaction_in.tag_ids:
        tags_result = await db.execute(
            select(Tag).where(Tag.id.in_(transaction_in.tag_ids), Tag.user_id == user.id)
        )
        tags = tags_result.scalars().all()
        if len(tags) != len(set(transaction_in.tag_ids)):
            raise HTTPException(status_code=404, detail="One or more tags were not found.")
        new_transaction.tags = tags

    if account is not None:
        account.current_balance = float(account.current_balance or 0) + float(data["amount"])

    db.add(new_transaction)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if clean_idem_key is not None:
            replay_res = await db.execute(
                select(Transaction)
                .options(selectinload(Transaction.category))
                .where(
                    Transaction.user_id == user.id,
                    Transaction.idempotency_key == clean_idem_key,
                )
            )
            replay_tx = replay_res.scalars().first()
            if replay_tx is not None:
                response.headers["X-Idempotency-Replayed"] = "true"
                return replay_tx
        raise

    await db.refresh(new_transaction)
    await bump_user_cache_version(user.id)
    if category is not None:
        new_transaction.category = category
    return new_transaction


@app.delete("/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transaction(
    transaction_id: int,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(Transaction).where(
            Transaction.id == transaction_id,
            Transaction.user_id == user.id,
        )
    )
    transaction = result.scalars().first()
    if transaction is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    if transaction.account_id is not None:
        account_res = await db.execute(
            select(Account).where(
                Account.id == transaction.account_id,
                Account.user_id == user.id,
            )
        )
        account = account_res.scalars().first()
        if account is not None:
            account.current_balance = float(account.current_balance or 0) - float(
                transaction.amount
            )

    await db.delete(transaction)
    await db.commit()
    await bump_user_cache_version(user.id)

# 6. Your Signup Endpoint Implementation
@auth_router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def signup(user_in: UserCreateInput, db: AsyncSession = Depends(get_async_db)):
    normalized_email = user_in.email.strip().lower()
    # Check if a user with this email already exists in PostgreSQL
    query = select(User).where(func.lower(User.email) == normalized_email)
    result = await db.execute(query)
    existing_user = result.scalars().first()
    
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, 
            detail="Email is already registered."
        )
        
    # Hash password and map standard Pydantic data over to SQLAlchemy columns
    hashed_password = await get_password_hash(user_in.password)
    new_user = User(
        name=user_in.name.strip(),
        email=normalized_email,
        hashed_password=hashed_password
    )
    
    # Save into PostgreSQL using the active transaction session block
    db.add(new_user)
    await db.commit()
    await db.refresh(new_user)  # Reloads the user instance to fetch the auto-generated database ID
    
    # Immediately log them in by generating their JWT access token
    access_token = create_access_token(data={"sub": str(new_user.id)})
    
    return {
        "user_id": new_user.id,
        "email": new_user.email,
        "access_token": access_token,
        "token_type": "bearer"
    }
    
@auth_router.post("/login", response_model=TokenResponse, status_code=status.HTTP_200_OK)
async def login(user_in: UserLoginInput, db: AsyncSession = Depends(get_async_db)):
    normalized_email = user_in.email.strip().lower()
    query = select(User).where(func.lower(User.email) == normalized_email)
    result = await db.execute(query)
    user = result.scalars().first()

    if not user or not user.is_active or not await verify_password(user_in.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password."
        )

    access_token = create_access_token(data={"sub": str(user.id)})

    return {
        "user_id": user.id,
        "email": user.email,
        "access_token": access_token,
        "token_type": "bearer"
    }

# 7. Register Router (Fixed: attached router to app)
app.include_router(auth_router)
app.include_router(assistant_router)
app.include_router(finance_router)
app.include_router(agent_router)
