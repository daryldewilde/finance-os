# Phase 11 Incident Debugging Exercise: PDF Encoding Failure (~5% Upload Errors)

## 1. Incident Scenario
*"Document processing is failing with HTTP 500 for ~5% of user uploads — specifically older bank statements exported as Latin-1/Windows-1252 CSVs or PDFs containing embedded NUL (`\x00`) bytes and owner passwords."*

## 2. Disciplined Debugging Walkthrough
1. **Observe**: Check `GET /metrics` (`statements.failed` vs `statements.processed`, HTTP `5xx` count) and filter backend/worker logs by `X-Request-ID`.
2. **Reproduce**: Generate a synthetic PDF with `\x00` bytes in a stream (`CAFE \000 ABIDJAN`), an owner-locked PDF (`writer.encrypt("", "owner-secret")`), and a `cp1252`-encoded CSV (`Café Électricité`), and pass each through `extract_statement_text()` and PostgreSQL `INSERT INTO statement_chunks`.
3. **Hypothesize**:
   - Raw PDF text extractors (`pypdf`) preserve embedded `\x00` bytes and surrogate codepoints (`\ud800`–`\udfff`), causing PostgreSQL `asyncpg` to reject the entire `INSERT` with `CharacterNotInRepertoireError: invalid byte sequence for encoding "UTF8": 0x00`.
   - `reader.pages` on owner-encrypted PDFs raises `PdfReadError: File has not been decrypted` unless `reader.decrypt("")` is attempted first.
   - `contents.decode("utf-8-sig", errors="replace")` silently corrupts French characters (`Café` -> `Caf`) in legacy `cp1252` exports.
4. **Instrument & Fix** ([BE/statement_processing.py](file:///home/daryl/AI_Engineering/finance-os/BE/statement_processing.py)):
   - Added [`sanitize_extracted_text`](file:///home/daryl/AI_Engineering/finance-os/BE/statement_processing.py#L12-L23) to strip `\x00` NUL bytes and UTF-16 surrogates cleanly before PostgreSQL persistence while incrementing `metrics.encoding_sanitized_count`.
   - Added automatic `reader.decrypt("")` handling for empty-user-password PDFs (raising explicit `ValueError` only when a user password is required).
   - Updated text/CSV decoding to try strict `utf-8-sig` → `cp1252` → `latin-1` before replacement fallback, preserving French accents cleanly.
5. **Regression Test**: Added 3 automated tests in [BE/tests/test_phase11_reliability.py](file:///home/daryl/AI_Engineering/finance-os/BE/tests/test_phase11_reliability.py) (`test_nul_byte_pdf_sanitization_and_metrics`, `test_owner_encrypted_pdf_empty_user_password`, `test_cp1252_french_csv_preserves_accents`) and verified live PostgreSQL NUL-byte PDF upload (`POST /assistant/sessions/upload` → `HTTP 201`).

## 3. Incident Postmortem
> Roughly 5% of uploaded bank statements previously failed or corrupted characters during ingestion because `extract_statement_text` forwarded raw `\x00` NUL bytes, UTF-16 surrogates, owner-encrypted PDF streams, and Windows-1252 CSV encodings directly to PostgreSQL 16 (which rejects `0x00` in UTF-8 `TEXT` columns) without sanitization or multi-encoding fallback. We isolated the root cause via log/error reproduction and updated [BE/statement_processing.py](file:///home/daryl/AI_Engineering/finance-os/BE/statement_processing.py) to strip NUL/surrogate codepoints, automatically unlock empty-user-password PDFs, cascade `utf-8-sig → cp1252 → latin-1` decodings, and increment `encoding_sanitized_count` telemetry in [BE/observability.py](file:///home/daryl/AI_Engineering/finance-os/BE/observability.py). Automated regression tests (`BE/tests/test_phase11_reliability.py`) and a live PostgreSQL PDF upload now pass cleanly with zero unhandled encoding exceptions.
