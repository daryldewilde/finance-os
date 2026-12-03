"""Document chunking utilities for Phase 7 statement RAG pipelines."""

from dataclasses import dataclass
import re


@dataclass(frozen=True)
class TextChunk:
    """Represents a deterministic slice of extracted statement text."""

    index: int
    text: str
    char_start: int
    char_end: int
    section: str | None = None


_SECTION_PATTERN = re.compile(
    r"^(?:===.*===|SECTION:\s*.+|ACCOUNT SUMMARY|CARD TRANSACTIONS|WIRE TRANSFERS|FEES & NOTICES|FEE SCHEDULE)$",
    re.IGNORECASE,
)


def chunk_fixed_chars(
    text: str,
    *,
    chunk_size: int = 220,
    overlap: int = 0,
) -> list[TextChunk]:
    """Naive fixed-character sliding window (does not respect line boundaries)."""
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")
    if overlap < 0 or overlap >= chunk_size:
        raise ValueError("overlap must be >= 0 and < chunk_size")

    cleaned = text.strip()
    if not cleaned:
        return []

    chunks: list[TextChunk] = []
    step = chunk_size - overlap
    pos = 0
    idx = 0
    while pos < len(cleaned):
        end = min(len(cleaned), pos + chunk_size)
        slice_text = cleaned[pos:end].strip()
        if slice_text:
            chunks.append(
                TextChunk(
                    index=idx,
                    text=slice_text,
                    char_start=pos,
                    char_end=end,
                    section=None,
                )
            )
            idx += 1
        if end == len(cleaned):
            break
        pos += step
    return chunks


def _is_section_header(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 80:
        return False
    return bool(_SECTION_PATTERN.match(stripped))


def chunk_structured_lines(
    text: str,
    *,
    max_chars: int = 500,
    overlap_lines: int = 2,
) -> list[TextChunk]:
    """
    Structure-aware statement chunker:
    - Preserves complete lines (never splits a transaction date/merchant/amount in half).
    - Tracks the active section header and attaches it to every chunk in that section.
    - Carries `overlap_lines` lines across chunk boundaries inside a section.
    """
    if max_chars <= 80:
        raise ValueError("max_chars must be > 80")

    raw_lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.splitlines()]
    lines = [ln for ln in raw_lines if ln]
    if not lines:
        return []

    chunks: list[TextChunk] = []
    active_section: str | None = None
    buffer: list[str] = []
    char_cursor = 0
    chunk_start = 0

    def _flush_chunk(end_cursor: int) -> None:
        nonlocal chunk_start
        if not buffer:
            return
        body = "\n".join(buffer)
        if active_section and not buffer[0].startswith(active_section):
            full_text = f"[{active_section}]\n{body}"
        else:
            full_text = body
        chunks.append(
            TextChunk(
                index=len(chunks),
                text=full_text,
                char_start=chunk_start,
                char_end=end_cursor,
                section=active_section,
            )
        )

    for line in lines:
        if _is_section_header(line):
            _flush_chunk(char_cursor)
            buffer = []
            active_section = line.strip("= ").strip()
            chunk_start = char_cursor
            char_cursor += len(line) + 1
            continue

        header_prefix_len = (len(active_section) + 3) if active_section else 0
        projected_len = header_prefix_len + sum(len(x) + 1 for x in buffer) + len(line)
        if buffer and projected_len > max_chars:
            _flush_chunk(char_cursor)
            kept = buffer[-overlap_lines:] if overlap_lines > 0 else []
            buffer = [*kept]
            chunk_start = max(0, char_cursor - sum(len(x) + 1 for x in kept))

        if not buffer:
            chunk_start = char_cursor
        buffer.append(line)
        char_cursor += len(line) + 1

    _flush_chunk(char_cursor)
    return chunks
