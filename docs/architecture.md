# FinanceOS System Architecture

Visual diagrams: [Excalidraw diagram](file:///home/daryl/AI_Engineering/finance-os/docs/architecture.excalidraw) (open at `excalidraw.com` or IDE Excalidraw extension) and Mermaid below.

## End-to-End Architecture

```mermaid
flowchart LR
  User["Browser Client (Next.js UI)"] -->|HTTPS + HttpOnly Cookie auth_token| FE["Next.js 16 App Router (FE/:3000)"]
  FE -->|BFF Proxy + Bearer JWT + X-Request-ID| BE["FastAPI Async API (BE/:8000)"]

  subgraph AuthSec["Cross-Cutting Middleware & Security"]
    BE --> RL["Redis/Memory Rate Limiter + X-Request-ID"]
    BE --> SEC["JWT Auth + SecurityGuard (<untrusted_statement_data>, scrub_secrets, extra=forbid)"]
  end

  BE -->|"SQL + HNSW Vector Search (user_id scoped)"| PG[("PostgreSQL 16 + pgvector")]
  BE -->|"AI Cache O(1) Versioned + Rate Limit + RQ Enqueue"| RD[("Redis 7")]
  BE -->|"SSE Chat & RAG Stream"| GEM["Google Gemini (gemini-3.5-flash -> flash-lite + gemini-embedding-001)"]
  BE -->|"LangGraph StateGraph + interrupt() HITL"| AG["Finance Agent (/agent/chat, /approve)"]
  AG --> PG
  AG --> GEM

  RD -->|"Dequeue statement jobs + Retry(max=3)"| WK["RQ Background Worker (BE/worker.py)"]
  WK -->|"Read/Write Chunks & Deduped Transactions + INCR user_ver"| PG
  WK -->|"Batch Embeddings"| GEM
```

## Component Boundaries & Trust Model

| Component | Port / Process | Responsibility | Trust & Isolation Boundary |
| :--- | :--- | :--- | :--- |
| **Frontend + BFF** ([FE/](file:///home/daryl/AI_Engineering/finance-os/FE)) | `3000` (Next.js standalone) | UI, EN/FR i18n, Dark/Light theme, cookie-to-Bearer BFF routes (`/api/chat`, `/api/upload`, `/api/ops/cost`). | Zero AI/DB secrets shipped to browser; forwards `auth_token` cookie securely server-side. |
| **Core Backend & RAG** ([BE/main.py](file:///home/daryl/AI_Engineering/finance-os/BE/main.py), [BE/assistant.py](file:///home/daryl/AI_Engineering/finance-os/BE/assistant.py)) | `8000` (FastAPI + uvicorn) | Auth, CRUD, `Idempotency-Key` replay, streaming RAG + manual tools, `/health`, `/metrics`, `/ops/cost`. | `user.id` derived strictly from signed JWT; graceful HTTP `503` on DB outage; fail-open on Redis cache/rate-limit outages. |
| **LangGraph Finance Agent** ([BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py)) | Inside FastAPI (`MemorySaver`) | Multi-step read tools, exponential backoff on flaky lookups, HITL `interrupt()` before budget writes. | Tenant-prefixed threads (`user:{id}:{thread}`); `extra="forbid"` rejects parameter tampering; `0` DB writes before `/approve`. |
| **Background Worker** ([BE/worker.py](file:///home/daryl/AI_Engineering/finance-os/BE/worker.py)) | Separate `rq worker` process | Async PDF/CSV extraction, chunking, batch embeddings, idempotent chunk replacement, progress tracking. | Fresh post-fork async SQLAlchemy engine per job; safe on `SIGKILL` + retry without duplicate chunks or transactions. |
| **PostgreSQL 16 + `pgvector`** | `5432` | Source of truth for users, accounts, transactions (`vector(768)`), budgets, statements, and `statement_chunks` (`vector(768)`). | Composite `(user_id, transaction_date DESC)` index + HNSW cosine indexes + partial unique `(user_id, idempotency_key)` + UTF-8 NUL sanitization. |
| **Redis 7** | `6379` | `O(1)` versioned AI response cache, distributed rate limiting, RQ statement queue broker. | Strict `u{user_id}` cache key isolation; cache & rate limiter degrade fail-open if Redis restarts. |
