from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserCreateInput(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8)


class UserLoginInput(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)


class TokenResponse(BaseModel):
    user_id: int
    email: EmailStr
    access_token: str
    token_type: str = "bearer"


class AccountCreateInput(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    account_type: str = Field(default="checking", min_length=2, max_length=32)
    institution: str | None = Field(default=None, max_length=120)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    current_balance: float = 0
    is_default: bool = False


class CategoryCreateInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    color: str | None = Field(default=None, max_length=20)
    kind: str = Field(default="expense", min_length=3, max_length=20)
    parent_id: int | None = None


class TagCreateInput(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str | None = Field(default=None, max_length=20)


class TransactionCreateInput(BaseModel):
    account_id: int | None = None
    category_id: int | None = None
    category_name: str | None = Field(default=None, max_length=80)
    merchant: str = Field(min_length=1, max_length=150)
    description: str | None = None
    amount: float = Field(..., description="Signed value; positive for income, negative for expense")
    transaction_type: str = Field(default="expense", min_length=3, max_length=20)
    transaction_date: datetime
    status: str = Field(default="posted", min_length=3, max_length=20)
    source: str = Field(default="manual", min_length=2, max_length=40)
    notes: str | None = None
    tag_ids: list[int] = Field(default_factory=list)


class TransactionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    account_id: int | None = None
    category_id: int | None = None
    category_name: str | None = None
    merchant: str
    description: str | None = None
    amount: float
    transaction_type: str
    transaction_date: datetime
    status: str
    source: str
    notes: str | None = None
    external_reference: str | None = None
    created_at: datetime


class PaginatedTransactionResponse(BaseModel):
    items: list[TransactionRead]
    total: int
    limit: int
    offset: int
    has_more: bool


class SemanticTransactionMatch(BaseModel):
    transaction: TransactionRead
    similarity: float


class SemanticSearchResponse(BaseModel):
    query: str
    backend: str
    results: list[SemanticTransactionMatch]


class BudgetCreateInput(BaseModel):
    category_id: int | None = None
    category_name: str | None = Field(default=None, min_length=1, max_length=80)
    name: str = Field(min_length=2, max_length=120)
    limit_amount: float = Field(..., gt=0)
    currency: str = Field(default="XOF", min_length=3, max_length=10)
    period_start: datetime | None = None
    period_end: datetime | None = None
    is_active: bool = True


class BudgetRead(BaseModel):
    id: int
    category_name: str
    name: str
    limit_amount: float
    spent_amount: float
    currency: str
    period_start: datetime
    period_end: datetime
    is_active: bool


class TagRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str | None = None


class FinanceSettingsRead(BaseModel):
    email: bool
    weekly: bool
    insights: bool
    dark_mode: bool = True
    language: Literal["en", "fr"] = "en"
    currency: str = "XOF"
    tags: list[TagRead] = Field(default_factory=list)


class FinanceSettingsUpdateInput(BaseModel):
    email: bool | None = None
    weekly: bool | None = None
    insights: bool | None = None
    dark_mode: bool | None = None
    language: Literal["en", "fr"] | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=10)


class StatementUploadInput(BaseModel):
    account_id: int | None = None
    filename: str = Field(min_length=1, max_length=255)
    source: str = Field(default="upload", min_length=2, max_length=50)
    status: str = Field(default="pending", min_length=3, max_length=20)
    total_amount: float | None = None
    metadata: str | None = None


class ChatMessageCreateInput(BaseModel):
    sender: Literal["user", "assistant"] = "user"
    content: str = Field(min_length=1, max_length=30000)
    cited_transaction_ids: str | None = None


class ChatSessionCreateInput(BaseModel):
    title: str | None = Field(default=None, max_length=150)


class ChatSessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str | None = None
    created_at: datetime
    updated_at: datetime


class ChatMessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    sender: str
    content: str
    created_at: datetime
    cited_transaction_ids: str | None = None


class ChatStreamMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=30000)


class ChatStreamInput(BaseModel):
    messages: list[ChatStreamMessage] = Field(min_length=1, max_length=40)
    locale: Literal["en", "fr"] = "en"
    session_id: int | None = None


class UserSettingUpdateInput(BaseModel):
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    timezone: str | None = Field(default=None, min_length=2, max_length=60)
    notifications_enabled: bool | None = None
    ai_assistant_enabled: bool | None = None
    dark_mode: bool | None = None
    auto_import_statements: bool | None = None
    monthly_budget_alerts: bool | None = None


class PaginationQuery(BaseModel):
    limit: int = Field(default=25, ge=1, le=200)
    offset: int = Field(default=0, ge=0)
