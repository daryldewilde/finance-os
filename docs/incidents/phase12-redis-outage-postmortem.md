# Phase 12 Failure Drill & Incident Postmortem: Redis 7 Cache & Broker Outage

## 1. Failure Scenario
During live traffic against PostgreSQL 16 + `pgvector` and Redis 7, the Redis container (`financeos-redis`) is abruptly stopped (`docker stop financeos-redis`). FinanceOS depends on Redis in three places:
1. Distributed rate limiting (`check_redis_rate_limit` in [BE/cache.py](file:///home/daryl/AI_Engineering/finance-os/BE/cache.py))
2. `O(1)` versioned AI query cache (`get_cached_ai_response` / `set_cached_ai_response`)
3. Asynchronous statement processing broker (`enqueue_statement_processing` in [BE/worker.py](file:///home/daryl/AI_Engineering/finance-os/BE/worker.py))

The goal of the drill ([BE/labs/phase12_redis_outage_drill.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/phase12_redis_outage_drill.py)) is to verify that FinanceOS distinguishes **fail-open** dependencies (caching, rate limiting) from **fail-fast** dependencies (queued writes), produces **zero HTTP 500s**, and self-heals when Redis returns without restarting FastAPI.

## 2. Observed Telemetry Timeline

| Step | Action / Endpoint | Observed HTTP Status & Latency | Observed Behavior |
| :--- | :--- | :---: | :--- |
| **Baseline** | `GET /health` | `200` (`18.78 ms`) | `status=ok`, `database=ok`, `redis=ok` |
| **Fault Injected** | `docker stop financeos-redis` | — | Container stopped |
| **Probe During Outage** | `GET /health` | `200` (`5.29 ms`) | `status=degraded_cache`, `database=ok`, `redis=unreachable` |
| **Fail-Open Rate Limit** | `GET /transactions?limit=5` | `200` (`11.96 ms`) | Distributed Redis limiter degraded cleanly to `RATE_LIMIT_BUCKETS` in-memory sliding window |
| **Fail-Open AI Cache** | `POST /assistant/sessions/chat/stream` | `200` (`9,547.79 ms`) | Cache `GET` failed open (`0.5s` socket timeout) → served live answer from PostgreSQL 16 + Gemini (`cache_hdr=MISS`) |
| **Fail-Fast Queue** | `POST /assistant/sessions/upload?background=true` | `503` (`12.41 ms`) | Returned `"Background processing queue is currently unavailable."`; statement row `id=13` marked `status=failed` with connection error instead of silently losing upload |
| **Recovery** | `docker start financeos-redis` | `200` in **`0.74 s`** | `GET /health` returned `status=ok`, `database=ok (1.27 ms)`, `redis=ok (0.37 ms)` with **zero FastAPI restart** |

## 3. Incident Postmortem
> When Redis 7 went offline completely in our live fault-injection drill, FinanceOS experienced zero HTTP 500 crashes across health checks, ledger reads, AI streaming, and upload ingestion: health probes transitioned accurately from `ok` to `degraded_cache`, rate limiting and AI response caching failed open within `0.5s` socket timeouts to keep read and chat traffic serving `HTTP 200`, and async background uploads failed fast (`HTTP 503` in `12.41 ms`) while recording an explicit `failed` status so queued uploads could be safely retried via `POST /assistant/sessions/statements/{id}/retry`. Once Redis was restarted (`docker start financeos-redis`), FastAPI self-healed to full `ok` health in `0.74s` with no process restart, though full cache warmness resets temporarily until prompts repopulate Redis and sync fallback `?background=false` remains available if workers are offline.
