import csv
import io
import re
from datetime import datetime, timezone
from typing import Any

from pypdf import PdfReader

from observability import metrics


def sanitize_extracted_text(text: str) -> tuple[str, int]:
    """Strip PostgreSQL-unsafe NUL bytes (\\x00) and invalid UTF-16 surrogates."""
    cleaned_chars: list[str] = []
    removed = 0
    for ch in text:
        code = ord(ch)
        if code == 0 or 0xD800 <= code <= 0xDFFF:
            removed += 1
            continue
        cleaned_chars.append(ch)
    if removed > 0:
        metrics.record_encoding_sanitized(removed)
    return "".join(cleaned_chars), removed


def _normalized_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _parse_date(value: str) -> datetime | None:
    cleaned = value.strip()
    try:
        parsed = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
    except ValueError:
        parsed = None
        for date_format in ("%m/%d/%Y", "%d/%m/%Y", "%m-%d-%Y", "%Y/%m/%d"):
            try:
                parsed = datetime.strptime(cleaned, date_format)
                break
            except ValueError:
                continue
    if parsed is None:
        return None
    return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc)


def _parse_amount(value: str) -> float | None:
    cleaned = value.strip()
    negative_parentheses = cleaned.startswith("(") and cleaned.endswith(")")
    cleaned = re.sub(r"[^0-9,.\-]", "", cleaned).replace(",", "")
    if not cleaned or cleaned in {"-", ".", "-."}:
        return None
    try:
        amount = float(cleaned)
    except ValueError:
        return None
    return -abs(amount) if negative_parentheses else amount


def extract_statement_text(filename: str, contents: bytes) -> str:
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension == "pdf":
        reader = PdfReader(io.BytesIO(contents))
        if reader.is_encrypted:
            if reader.decrypt("") == 0:
                raise ValueError("Encrypted PDF requires a password.")
        raw_text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
        cleaned_text, _ = sanitize_extracted_text(raw_text)
        return cleaned_text

    raw_text: str | None = None
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            raw_text = contents.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if raw_text is None:
        raw_text = contents.decode("utf-8", errors="replace")
    cleaned_text, _ = sanitize_extracted_text(raw_text)
    return cleaned_text


def parse_csv_transactions(text: str) -> tuple[list[dict[str, Any]], int]:
    sample = text[:8192]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel

    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    if not reader.fieldnames:
        return [], 0

    fields = {_normalized_header(field): field for field in reader.fieldnames if field}
    date_field = next(
        (fields[key] for key in ("date", "transactiondate", "posteddate", "valuedate") if key in fields),
        None,
    )
    merchant_field = next(
        (fields[key] for key in ("merchant", "description", "payee", "details", "name") if key in fields),
        None,
    )
    amount_field = next(
        (fields[key] for key in ("amount", "transactionamount", "value") if key in fields),
        None,
    )
    category_field = next(
        (fields[key] for key in ("category", "type") if key in fields),
        None,
    )
    if not date_field or not merchant_field or not amount_field:
        return [], 0

    imported: list[dict[str, Any]] = []
    skipped = 0
    for row in reader:
        merchant = (row.get(merchant_field) or "").strip()
        transaction_date = _parse_date(row.get(date_field) or "")
        amount = _parse_amount(row.get(amount_field) or "")
        if not merchant or transaction_date is None or amount is None:
            skipped += 1
            continue

        category = (row.get(category_field) or "").strip() if category_field else ""
        transaction_type = "income" if amount > 0 else "expense"
        if category.lower() in {"income", "credit", "deposit", "salary"}:
            amount = abs(amount)
            transaction_type = "income"
        elif category.lower() in {"expense", "debit", "withdrawal", "payment"}:
            amount = -abs(amount)
            transaction_type = "expense"

        imported.append(
            {
                "merchant": merchant[:150],
                "amount": amount,
                "transaction_type": transaction_type,
                "transaction_date": transaction_date,
                "category_name": category if category and category.lower() not in {
                    "income", "credit", "deposit", "salary", "expense", "debit", "withdrawal", "payment"
                } else ("Income" if transaction_type == "income" else "Other"),
            }
        )
    return imported, skipped
