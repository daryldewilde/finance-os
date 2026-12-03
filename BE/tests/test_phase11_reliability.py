"""Phase 11: Reliability, Graceful DB Degradation, PDF/CSV Encoding & Metrics Pytest Suite."""

import io
from pathlib import Path
import sys

from fastapi.testclient import TestClient
from pydantic import ValidationError
from pypdf import PdfWriter
from sqlalchemy.exc import OperationalError

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from agent import ProposeCreateBudgetArgs, SearchTransactionsArgs  # noqa: E402
from db import get_async_db  # noqa: E402
from labs.phase7_chunking_comparison import build_multipage_pdf  # noqa: E402
from main import app  # noqa: E402
from models import User  # noqa: E402
from observability import metrics  # noqa: E402
from security_guard import escape_like_pattern, scrub_secrets  # noqa: E402
from statement_processing import extract_statement_text, parse_csv_transactions  # noqa: E402
from utils.security import get_current_user  # noqa: E402


class _HealthySession:
    async def execute(self, *_args, **_kwargs):
        return 1


class _BrokenSession:
    async def execute(self, *_args, **_kwargs):
        raise OperationalError(
            "SELECT 1",
            {},
            RuntimeError("Simulated PostgreSQL connection loss"),
        )


def test_nul_byte_pdf_sanitization_and_metrics() -> None:
    metrics.reset()
    pdf_bytes = build_multipage_pdf(
        [
            [
                "=== STATEMENT ===",
                "2026-10-15 | CAFE \x00 ABIDJAN | Dining | -3,500 FCFA",
            ]
        ]
    )
    # Replace clean space or append literal NUL byte inside PDF text stream safely via octal \000
    pdf_with_octal_nul = pdf_bytes.replace(b"CAFE  ABIDJAN", b"CAFE \\000 ABIDJAN")
    extracted = extract_statement_text("nul_statement.pdf", pdf_with_octal_nul)

    assert "\x00" not in extracted
    assert "CAFE" in extracted and "ABIDJAN" in extracted
    snap = metrics.get_metrics_snapshot()
    assert snap["statements"]["encoding_sanitized_count"] >= 1
    assert snap["statements"]["encoding_chars_removed"] >= 1


def test_owner_encrypted_pdf_empty_user_password() -> None:
    base_pdf = build_multipage_pdf(
        [["2026-10-20 | ENCRYPTED BANK CLAUSE | Fee | -1,200 FCFA"]]
    )
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(base_pdf))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password="", owner_password="bank-owner-password")
    out = io.BytesIO()
    writer.write(out)

    extracted = extract_statement_text("owner_locked.pdf", out.getvalue())
    assert "ENCRYPTED BANK CLAUSE" in extracted


def test_cp1252_french_csv_preserves_accents() -> None:
    csv_text = "date,merchant,amount,category\n2026-10-05,Café Électricité,-3200,Dining\n"
    raw_bytes = csv_text.encode("cp1252")

    extracted = extract_statement_text("french_cp1252.csv", raw_bytes)
    assert "Café Électricité" in extracted
    assert "\ufffd" not in extracted

    rows, skipped = parse_csv_transactions(extracted)
    assert skipped == 0
    assert len(rows) == 1
    assert rows[0]["merchant"] == "Café Électricité"
    assert rows[0]["amount"] == -3200.0


def test_health_graceful_degradation_on_db_outage() -> None:
    async def _healthy_db():
        yield _HealthySession()

    async def _broken_db():
        yield _BrokenSession()

    try:
        app.dependency_overrides[get_async_db] = _healthy_db
        with TestClient(app) as client:
            ok_res = client.get("/health")
            assert ok_res.status_code == 200
            ok_body = ok_res.json()
            assert ok_body["database"]["status"] == "ok"
            assert ok_body["status"] in ("ok", "degraded_cache")

        app.dependency_overrides[get_async_db] = _broken_db
        with TestClient(app) as client:
            deg_res = client.get("/health")
            assert deg_res.status_code == 503
            deg_body = deg_res.json()
            assert deg_body["status"] == "degraded"
            assert deg_body["database"]["status"] == "unreachable"
    finally:
        app.dependency_overrides.clear()


def test_transactions_returns_503_gracefully_when_db_down() -> None:
    metrics.reset()

    async def _broken_db():
        yield _BrokenSession()

    def _fake_user() -> User:
        return User(id=1, name="Test", email="test@example.com", hashed_password="x", is_active=True)

    try:
        app.dependency_overrides[get_async_db] = _broken_db
        app.dependency_overrides[get_current_user] = _fake_user
        with TestClient(app, raise_server_exceptions=False) as client:
            res = client.get("/transactions?limit=5", headers={"X-Request-ID": "p11-db-down"})
            assert res.status_code == 503
            body = res.json()
            assert body["status"] == "degraded"
            assert body["request_id"] == "p11-db-down"
            assert res.headers.get("x-request-id") == "p11-db-down"

            metrics_res = client.get("/metrics")
            assert metrics_res.status_code == 200
            assert metrics_res.json()["requests"]["db_errors"] >= 1
    finally:
        app.dependency_overrides.clear()


def test_ops_cost_and_metrics_endpoints() -> None:
    metrics.reset()
    metrics.record_ai_call(
        user_id=1,
        model="gemini-3.5-flash-lite",
        cache_hit=False,
        input_tokens=1500,
        output_tokens=100,
        thoughts_tokens=0,
        cost_usd=0.000285,
    )
    metrics.record_ai_call(
        user_id=1,
        model="gemini-3.5-flash-lite",
        cache_hit=True,
        input_tokens=0,
        output_tokens=0,
        thoughts_tokens=0,
        cost_usd=0.0,
    )

    async def _healthy_db():
        yield _HealthySession()

    def _fake_user() -> User:
        return User(id=1, name="Test", email="test@example.com", hashed_password="x", is_active=True)

    try:
        app.dependency_overrides[get_async_db] = _healthy_db
        app.dependency_overrides[get_current_user] = _fake_user
        with TestClient(app) as client:
            res = client.get("/ops/cost")
            assert res.status_code == 200
            data = res.json()
            assert data["user_ai_usage"]["calls"] == 2
            assert data["user_ai_usage"]["cache_hits"] == 1
            assert data["system_ai_usage"]["cache_hit_rate_percent"] == 50.0
            assert data["unit_economics"]["projected_1000_users_monthly_total_usd"] >= 29.0
    finally:
        app.dependency_overrides.clear()


def test_security_guard_helpers() -> None:
    fake_key = "".join(["AIza", "SyD-ExampleFakeKey1234567890ABCDEFG"])
    assert "AIza" not in scrub_secrets(fake_key)
    assert escape_like_pattern("100%_off\\deal") == "100\\%\\_off\\\\deal"

    for cls, payload in (
        (SearchTransactionsArgs, {"merchant_query": "Coffee", "user_id": 2}),
        (ProposeCreateBudgetArgs, {"name": "Cap", "category_name": "Dining", "limit_amount": 5000, "user_id": 2}),
    ):
        failed = False
        try:
            cls.model_validate(payload)
        except ValidationError:
            failed = True
        assert failed
