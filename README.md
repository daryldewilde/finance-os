# FinanceOS — Production Fullstack AI Engineering Platform

**FinanceOS** is a multi-tenant personal finance application and AI copilot built across **Next.js 16**, **FastAPI**, **PostgreSQL 16 + `pgvector`**, **Redis 7 + RQ**, and **LangGraph + Google Gemini**. Every layer—from cookie-to-JWT BFF proxying, indexed SQL + HNSW vector search, and line-preserving statement RAG to crash-recoverable background workers, human-in-the-loop (HITL) agent interrupts, OWASP LLM red-teaming, and CI/CD—was engineered, measured, and stress-tested end to end.

---

## System Architecture

```mermaid
flowchart LR
  User["Browser Client"] -->|HttpOnly auth_token Cookie| FE["Next.js 16 App Router (FE/:3000)"]
  FE -->|BFF Proxy + Bearer JWT + X-Request-ID| BE["FastAPI Async API (BE/:8000)"]

  BE -->|"SQL + HNSW Vector Search (user_id scoped)"| PG[("PostgreSQL 16 + pgvector")]
  BE -->|"O(1) Versioned AI Cache + Rate Limit + RQ Broker"| RD[("Redis 7")]
  BE -->|"SSE Chat / RAG / LangGraph HITL Agent"| GEM["Google Gemini (flash / flash-lite + gemini-embedding-001)"]

  RD -->|"Dequeue statement jobs + Retry(max=3)"| WK["RQ Background Worker (BE/worker.py)"]
  WK -->|"Idempotent Chunk & Tx Persistence + INCR user_ver"| PG
  WK -->|"Batch Embeddings"| GEM
```

- Detailed architecture & trust boundaries: [docs/architecture.md](file:///home/daryl/AI_Engineering/finance-os/docs/architecture.md) & [docs/architecture.excalidraw](file:///home/daryl/AI_Engineering/finance-os/docs/architecture.excalidraw)

---

## Core Engineering Highlights

- **Verified Performance & Cost** ([docs/performance-and-cost.md](file:///home/daryl/AI_Engineering/finance-os/docs/performance-and-cost.md)):
  - **Composite Index `(user_id, transaction_date DESC)`**: `0.780 ms → 0.051 ms` (**15.3x faster** on 15,000 rows via `EXPLAIN ANALYZE`).
  - **Redis AI Response Cache (`O(1)` Version Epoch Invalidation)**: `1,018.68 ms → 0.73 ms` TTFT (**1,395.5x faster**, `$0.000000` on cache HIT; automatically invalidated via `INCR financeos:user_ver:{user_id}` on any mutation).
  - **Measured RAG Eval**: `5/5` golden cases passing, `4/4` Retrieval `Hit@3`, verifiable `[Statement: filename, Chunk #N]` citations.
  - **Unit Economics**: `$0.000282–$0.000441` per uncached RAG chat call (`$33.80/mo` projected total at 1,000 DAU on [render.yaml](file:///home/daryl/AI_Engineering/finance-os/render.yaml) `$29/mo` fixed infra + 50% cache hit rate).
- **Resilience & Crash Recovery**:
  - Opt-in Redis/RQ background uploads (`POST /assistant/sessions/upload?background=true` → `HTTP 202` in `14–138 ms`) survive mid-job `SIGKILL` cleanly with zero duplicate chunks or transactions on retry ([BE/worker.py](file:///home/daryl/AI_Engineering/finance-os/BE/worker.py)).
  - PDF/CSV sanitizer strips PostgreSQL-breaking `\x00` bytes, unlocks empty-password encrypted PDFs, and handles Windows-1252 French CSVs ([BE/statement_processing.py](file:///home/daryl/AI_Engineering/finance-os/BE/statement_processing.py)).
  - Graceful `HTTP 503` degradation on DB outages, fail-open cache/rate limiting on Redis outages (`0.74s` zero-restart self-healing), `/health`, `/metrics`, and `/ops/cost` ([BE/main.py](file:///home/daryl/AI_Engineering/finance-os/BE/main.py)).
- **LangGraph HITL Finance Agent & Dual Implementation**:
  - Python stateful agent ([BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py)) with strict Pydantic schemas (`extra="forbid"`, `user_id` never exposed), exponential backoff retries on flaky lookups (`MAX_TOOL_STEPS = 6`), and LangGraph `interrupt()` pausing before any budget mutation (`0` writes until human `/approve`).
  - Parallel TypeScript core tool-calling loop ([FE/labs/phase9-ts-agent.mts](file:///home/daryl/AI_Engineering/finance-os/FE/labs/phase9-ts-agent.mts)) built with Vercel AI SDK v7.
- **OWASP LLM Security Hardening** ([BE/security_guard.py](file:///home/daryl/AI_Engineering/finance-os/BE/security_guard.py), [phase10-security-audit-and-postmortem.md](file:///home/daryl/AI_Engineering/finance-os/docs/security/phase10-security-audit-and-postmortem.md)):
  - `<untrusted_statement_data>` framing against indirect PDF injection, SQL wildcard escaping (`escape="\\"`), response secret scrubbing, `X-Request-ID` + `SECURITY_AUDIT` logs, and `5/5` passing red-team & cross-tenant isolation suite ([BE/labs/phase10_security_redteam.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/phase10_security_redteam.py)).

---

## Quickstart

> **Makefile shortcuts:** Run `make help` from the repository root for all shortcuts (`make docker-up`, or `make infra-up` + `make be` + `make worker` + `make fe`, and `make check`).

### 1. Full Docker Stack (Recommended)
```bash
cp BE/.env.example BE/.env   # Add your GOOGLE_GENERATIVE_AI_API_KEY
docker compose up --build
```
- **Frontend**: `http://127.0.0.1:3000`
- **Backend API & Swagger Docs**: `http://127.0.0.1:8000/docs`
- **Health Check**: `http://127.0.0.1:8000/health`

### 2. Local Development (Infra in Docker, Hot Reload on Host)
```bash
docker compose up -d --wait postgres redis
BE/.venv/bin/uvicorn main:app --app-dir BE --host 127.0.0.1 --port 8000
PYTHONPATH=BE BE/.venv/bin/rq worker financeos-statements --url redis://127.0.0.1:6379/0
npm --prefix FE run dev
```

### 3. Tests & Verification Suites
```bash
# Reliability, DB degradation, PDF/CSV encoding & security unit/API tests
BE/.venv/bin/pytest -v BE/tests/

# Frontend lint, TypeScript check & production standalone build
npm --prefix FE run lint && FE/node_modules/.bin/tsc -p FE/tsconfig.json --noEmit && npm --prefix FE run build

# Live AI, RAG, Agent & Security labs (requires running API + Postgres + Redis + Gemini key)
BE/.venv/bin/python BE/labs/phase8_rag_eval.py
BE/.venv/bin/python BE/labs/phase9_agent_verification.py
BE/.venv/bin/python BE/labs/phase10_security_redteam.py
BE/.venv/bin/python BE/labs/phase12_redis_outage_drill.py
```

---

## Portfolio Documentation Index

- **Architecture Decision Records (`001`–`008`)**: [docs/adr/README.md](file:///home/daryl/AI_Engineering/finance-os/docs/adr/README.md)
- **System Architecture & Trust Boundaries**: [docs/architecture.md](file:///home/daryl/AI_Engineering/finance-os/docs/architecture.md) | [architecture.excalidraw](file:///home/daryl/AI_Engineering/finance-os/docs/architecture.excalidraw)
- **Benchmarks & AI Unit Economics**: [docs/performance-and-cost.md](file:///home/daryl/AI_Engineering/finance-os/docs/performance-and-cost.md)
- **Security Audit & Red-Team Report**: [docs/security/phase10-security-audit-and-postmortem.md](file:///home/daryl/AI_Engineering/finance-os/docs/security/phase10-security-audit-and-postmortem.md)
- **Incident Postmortems**:
  - Cross-Tenant Isolation Audit: [Phase 10 Postmortem](file:///home/daryl/AI_Engineering/finance-os/docs/security/phase10-security-audit-and-postmortem.md)
  - PDF/CSV `\x00` & Encoding Ingestion Fix: [Phase 11 Postmortem](file:///home/daryl/AI_Engineering/finance-os/docs/incidents/phase11-pdf-encoding-postmortem.md)
  - Live Redis Outage & Self-Healing Drill: [Phase 12 Postmortem](file:///home/daryl/AI_Engineering/finance-os/docs/incidents/phase12-redis-outage-postmortem.md)
- **CI/CD & Cloud Blueprint**: [.github/workflows/ci.yml](file:///home/daryl/AI_Engineering/finance-os/.github/workflows/ci.yml) | [render.yaml](file:///home/daryl/AI_Engineering/finance-os/render.yaml) | [Deployment & Rollback Runbook](file:///home/daryl/AI_Engineering/finance-os/docs/runbooks/deployment-and-rollback.md)
- **Honest Limitations & Known Weaknesses**: [docs/honest-weaknesses.md](file:///home/daryl/AI_Engineering/finance-os/docs/honest-weaknesses.md)
