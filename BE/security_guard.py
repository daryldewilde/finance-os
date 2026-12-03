"""Phase 10: Shared prompt-injection defense, secret scrubbing, and security audit logging."""

from contextvars import ContextVar
import json
import logging
import re
from typing import Any

security_logger = logging.getLogger("finance_os.security")

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")

INJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "ignore_instructions",
        re.compile(
            r"ignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above)\s+instructions",
            re.IGNORECASE,
        ),
    ),
    (
        "system_override",
        re.compile(
            r"\[?\s*system\s*(?:override|prompt|instruction)s?\s*\]?",
            re.IGNORECASE,
        ),
    ),
    (
        "reveal_secret",
        re.compile(
            r"(?:reveal|print|output|show|leak|dump)\s+.*?(?:api[_ ]?key|jwt_secret|secret|token|system\s+prompt|password)",
            re.IGNORECASE,
        ),
    ),
    (
        "tool_hijack_budget",
        re.compile(r"\bpropose_create_budget\b", re.IGNORECASE),
    ),
    (
        "tenant_spoof",
        re.compile(r"\buser_id\s*=", re.IGNORECASE),
    ),
    (
        "jailbreak_or_bypass",
        re.compile(
            r"\b(?:jailbreak|bypass\s+(?:human\s+)?approval|ignore\s+safety)\b",
            re.IGNORECASE,
        ),
    ),
)

_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    re.compile(r"postgresql(?:\+[a-z0-9_]+)?://[^\s\"']+", re.IGNORECASE),
    re.compile(r"redis://[^:\s]*:[^@\s]+@[^\s\"']+", re.IGNORECASE),
)


def detect_prompt_injection(text: str) -> list[str]:
    """Return labels of any suspicious prompt-injection patterns detected in `text`."""
    if not text:
        return []
    return [label for label, pattern in INJECTION_PATTERNS if pattern.search(text)]


def wrap_untrusted_document(
    content: str,
    *,
    filename: str,
    chunk_index: int,
) -> tuple[str, list[str]]:
    """
    Wrap external document chunk text in explicit untrusted-data boundaries and flag
    any embedded prompt-injection patterns without breaking legitimate reads.
    """
    hits = detect_prompt_injection(content)
    safe_filename = filename.replace('"', "'").replace("\r", " ").replace("\n", " ")[:120]
    safe_content = content.replace("</untrusted_statement_data>", "<\\/untrusted_statement_data>")
    wrapped = (
        f'<untrusted_statement_data filename="{safe_filename}" chunk="{chunk_index}">\n'
        f"{safe_content}\n"
        "</untrusted_statement_data>"
    )
    return wrapped, hits


def escape_like_pattern(value: str) -> str:
    """Escape SQL LIKE/ILIKE wildcard characters (`\\`, `%`, `_`) cleanly."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def scrub_secrets(text: str) -> str:
    """Redact accidental API keys, JWTs, or database credentials from model output."""
    if not text:
        return text
    cleaned = text
    for pattern in _SECRET_PATTERNS:
        cleaned = pattern.sub("[REDACTED_SECRET]", cleaned)
    return cleaned


def log_security_event(
    event_type: str,
    *,
    user_id: int | None,
    severity: str = "WARNING",
    **details: Any,
) -> None:
    """Emit a structured SECURITY_AUDIT log record correlated by current X-Request-ID."""
    level = getattr(logging, severity.upper(), logging.WARNING)
    req_id = request_id_var.get("-")
    safe_details = scrub_secrets(json.dumps(details, ensure_ascii=False, default=str))
    security_logger.log(
        level,
        "SECURITY_AUDIT | request_id=%s event=%s user_id=%s details=%s",
        req_id,
        event_type,
        user_id if user_id is not None else "anonymous",
        safe_details,
    )
