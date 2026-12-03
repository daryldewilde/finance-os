import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from cache import bump_user_cache_version
from db import get_async_db
from models import Budget, Category, StatementImport, Tag, Transaction, User, UserSetting
from schema import (
    BudgetCreateInput,
    FinanceSettingsRead,
    FinanceSettingsUpdateInput,
    TagCreateInput,
    TagRead,
)
from utils.security import get_current_user

router = APIRouter(tags=["Finance"])
DEFAULT_TAGS = ("Dining", "Shopping", "Bills", "Investing", "Income")


async def get_or_create_category(
    db: AsyncSession, user_id: int, name: str, kind: str = "expense"
) -> Category:
    category_name = name.strip()
    result = await db.execute(
        select(Category).where(
            Category.user_id == user_id,
            func.lower(Category.name) == category_name.lower(),
        )
    )
    category = result.scalars().first()
    if category is not None:
        return category

    try:
        async with db.begin_nested():
            category = Category(user_id=user_id, name=category_name, kind=kind)
            db.add(category)
            await db.flush()
        return category
    except IntegrityError:
        result = await db.execute(
            select(Category).where(
                Category.user_id == user_id,
                func.lower(Category.name) == category_name.lower(),
            )
        )
        existing = result.scalars().first()
        if existing is not None:
            return existing
        raise


async def get_or_create_settings(db: AsyncSession, user_id: int) -> tuple[UserSetting, bool]:
    result = await db.execute(select(UserSetting).where(UserSetting.user_id == user_id))
    settings = result.scalars().first()
    if settings is not None:
        return settings, False

    try:
        async with db.begin_nested():
            settings = UserSetting(user_id=user_id)
            db.add(settings)
            existing_tags_result = await db.execute(
                select(func.lower(Tag.name)).where(Tag.user_id == user_id)
            )
            existing_tag_names = set(existing_tags_result.scalars().all())
            for name in DEFAULT_TAGS:
                if name.lower() not in existing_tag_names:
                    db.add(Tag(user_id=user_id, name=name))
            await db.flush()
        return settings, True
    except IntegrityError:
        result = await db.execute(select(UserSetting).where(UserSetting.user_id == user_id))
        existing = result.scalars().first()
        if existing is not None:
            return existing, False
        raise


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


@router.get("/budgets")
async def list_budgets(
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    spent_subquery = (
        select(func.coalesce(func.sum(func.abs(Transaction.amount)), 0))
        .where(
            Transaction.user_id == user.id,
            Transaction.transaction_date >= Budget.period_start,
            Transaction.transaction_date <= Budget.period_end,
            Transaction.transaction_type == "expense",
            Transaction.category_id == Budget.category_id,
        )
        .correlate(Budget)
        .scalar_subquery()
    )
    result = await db.execute(
        select(Budget, Category.name, spent_subquery)
        .outerjoin(Category, Budget.category_id == Category.id)
        .where(Budget.user_id == user.id, Budget.is_active.is_(True))
        .order_by(Budget.created_at, Budget.id)
    )
    rows = result.all()
    response = []
    for budget, category_name, spent_amount in rows:
        p_start = _as_utc(budget.period_start)
        p_end = _as_utc(budget.period_end)
        response.append(
            {
                "id": budget.id,
                "category_name": category_name or budget.name,
                "name": budget.name,
                "limit_amount": round(float(budget.limit_amount), 2),
                "spent_amount": round(float(spent_amount or 0), 2),
                "currency": budget.currency,
                "period_start": p_start,
                "period_end": p_end,
                "is_active": budget.is_active,
                "is_current_period": p_start <= now <= p_end,
            }
        )
    return response


@router.post("/budgets", status_code=status.HTTP_201_CREATED)
async def create_budget(
    budget_in: BudgetCreateInput,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    category: Category | None = None
    if budget_in.category_id is not None:
        result = await db.execute(
            select(Category).where(
                Category.id == budget_in.category_id,
                Category.user_id == user.id,
            )
        )
        category = result.scalars().first()
        if category is None:
            raise HTTPException(status_code=404, detail="Category not found.")
    elif budget_in.category_name:
        category = await get_or_create_category(db, user.id, budget_in.category_name)

    now = datetime.now(timezone.utc)
    period_start = budget_in.period_start or datetime(now.year, now.month, 1, tzinfo=timezone.utc)
    if budget_in.period_end is not None:
        period_end = budget_in.period_end
    elif now.month == 12:
        period_end = datetime(now.year + 1, 1, 1, tzinfo=timezone.utc) - timedelta(microseconds=1)
    else:
        period_end = datetime(now.year, now.month + 1, 1, tzinfo=timezone.utc) - timedelta(microseconds=1)
    if period_end <= period_start:
        raise HTTPException(status_code=400, detail="Budget period end must be after its start.")

    spent_amount = 0.0
    if category is not None:
        spent_result = await db.execute(
            select(func.coalesce(func.sum(func.abs(Transaction.amount)), 0)).where(
                Transaction.user_id == user.id,
                Transaction.transaction_date >= period_start,
                Transaction.transaction_date <= period_end,
                Transaction.transaction_type == "expense",
                Transaction.category_id == category.id,
            )
        )
        spent_amount = float(spent_result.scalar_one() or 0)

    budget = Budget(
        user_id=user.id,
        category_id=category.id if category else None,
        name=budget_in.name.strip(),
        limit_amount=budget_in.limit_amount,
        spent_amount=spent_amount,
        currency=budget_in.currency,
        period_start=period_start,
        period_end=period_end,
        is_active=budget_in.is_active,
    )
    db.add(budget)
    await db.commit()
    await db.refresh(budget)
    await bump_user_cache_version(user.id)
    p_start = _as_utc(budget.period_start)
    p_end = _as_utc(budget.period_end)
    return {
        "id": budget.id,
        "category_name": category.name if category else budget.name,
        "name": budget.name,
        "limit_amount": round(float(budget.limit_amount), 2),
        "spent_amount": round(spent_amount, 2),
        "currency": budget.currency,
        "period_start": p_start,
        "period_end": p_end,
        "is_active": budget.is_active,
        "is_current_period": p_start <= now <= p_end,
    }


@router.delete("/budgets/{budget_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_budget(
    budget_id: int,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(Budget).where(Budget.id == budget_id, Budget.user_id == user.id)
    )
    budget = result.scalars().first()
    if budget is None:
        raise HTTPException(status_code=404, detail="Budget not found.")
    await db.delete(budget)
    await db.commit()
    await bump_user_cache_version(user.id)


@router.get("/tags", response_model=list[TagRead])
async def list_tags(
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(Tag).where(Tag.user_id == user.id).order_by(func.lower(Tag.name), Tag.id)
    )
    return result.scalars().all()


@router.post("/tags", response_model=TagRead, status_code=status.HTTP_201_CREATED)
async def create_tag(
    tag_in: TagCreateInput,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    name = tag_in.name.strip()
    result = await db.execute(
        select(Tag).where(Tag.user_id == user.id, func.lower(Tag.name) == name.lower())
    )
    if result.scalars().first() is not None:
        raise HTTPException(status_code=409, detail="A tag with this name already exists.")
    tag = Tag(user_id=user.id, name=name)
    db.add(tag)
    await db.commit()
    await db.refresh(tag)
    return tag


@router.delete("/tags/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tag(
    tag_id: int,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    result = await db.execute(select(Tag).where(Tag.id == tag_id, Tag.user_id == user.id))
    tag = result.scalars().first()
    if tag is None:
        raise HTTPException(status_code=404, detail="Tag not found.")
    await db.delete(tag)
    await db.commit()


@router.get("/settings", response_model=FinanceSettingsRead)
async def read_settings(
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    settings, created = await get_or_create_settings(db, user.id)
    tags_result = await db.execute(
        select(Tag).where(Tag.user_id == user.id).order_by(func.lower(Tag.name), Tag.id)
    )
    if created:
        await db.commit()
    lang = getattr(settings, "language", "en")
    return {
        "email": settings.notifications_enabled,
        "weekly": settings.weekly_summary_enabled,
        "insights": settings.proactive_insights_enabled,
        "dark_mode": bool(getattr(settings, "dark_mode", True)),
        "language": lang if lang in ("en", "fr") else "en",
        "currency": settings.currency or "XOF",
        "tags": tags_result.scalars().all(),
    }


@router.patch("/settings", response_model=FinanceSettingsRead)
async def update_settings(
    update: FinanceSettingsUpdateInput,
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    settings, _ = await get_or_create_settings(db, user.id)
    values = update.model_dump(exclude_unset=True)
    for key, column in (
        ("email", "notifications_enabled"),
        ("weekly", "weekly_summary_enabled"),
        ("insights", "proactive_insights_enabled"),
        ("dark_mode", "dark_mode"),
        ("language", "language"),
        ("currency", "currency"),
    ):
        if key in values and values[key] is not None:
            setattr(settings, column, values[key])
    await db.commit()
    await db.refresh(settings)
    lang = getattr(settings, "language", "en")
    return {
        "email": settings.notifications_enabled,
        "weekly": settings.weekly_summary_enabled,
        "insights": settings.proactive_insights_enabled,
        "dark_mode": bool(getattr(settings, "dark_mode", True)),
        "language": lang if lang in ("en", "fr") else "en",
        "currency": settings.currency or "XOF",
        "tags": (
            await db.execute(
                select(Tag).where(Tag.user_id == user.id).order_by(func.lower(Tag.name), Tag.id)
            )
        ).scalars().all(),
    }


@router.get("/statements")
async def list_statements(
    db: AsyncSession = Depends(get_async_db),
    user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(
            StatementImport,
            func.coalesce(func.length(StatementImport.statement_data), 0).label("size_bytes"),
        )
        .options(defer(StatementImport.statement_data))
        .where(StatementImport.user_id == user.id)
        .order_by(StatementImport.import_date.desc(), StatementImport.id.desc())
    )
    rows = result.all()
    response = []
    for statement, size_bytes in rows:
        metadata = json.loads(statement.statement_metadata or "{}")
        default_progress = 100 if statement.status in ("imported", "uploaded") else 0
        response.append(
            {
                "id": statement.id,
                "filename": statement.filename,
                "status": statement.status,
                "progress": int(metadata.get("progress", default_progress)),
                "chunks_indexed": int(metadata.get("chunks_indexed", 0)),
                "job_id": metadata.get("job_id"),
                "error": metadata.get("error"),
                "uploaded_at": statement.import_date,
                "size_bytes": int(metadata.get("size_bytes") or size_bytes or 0),
                "imported_transactions": metadata.get("imported_transactions", 0),
            }
        )
    return response
