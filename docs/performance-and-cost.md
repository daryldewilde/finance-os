# FinanceOS Performance Benchmarks & Cost Analysis

Every figure below was measured directly on the running FinanceOS stack (PostgreSQL 16 + `pgvector`, Redis 7, FastAPI + uvicorn, Next.js 16) across Roadmap Phases 6–11.

---

## 1. Measured Latency & Throughput Benchmarks

| Subsystem / Benchmark | Before / Uncached | After / Cached | Measured Improvement | Source |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL Transaction Query** (`15,000` rows, `EXPLAIN ANALYZE`) | `0.780 ms` (`Seq Scan`, `144` buffers) | **`0.051 ms`** (`Index Scan (user_id, transaction_date DESC)`, `17` buffers) | **15.3x faster** / 8.5x fewer buffer reads | [phase6_explain_analyze.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/phase6_explain_analyze.py) |
| **RAG Chunking Strategy** (`sample_october_statement.pdf`, 3 pages) | Fixed 220 chars: **`1/3`** `Intact@1` | Structured lines + 2-line overlap + headers: **`3/3`** `Intact@1` | Clean row boundaries across splits | [phase7_chunking_comparison.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/phase7_chunking_comparison.py) |
| **RAG Golden Regression Eval** (`5` Q&A cases incl. refusal) | — | **`5/5` Passed** \| Retrieval **`Hit@3 = 4/4`** (`788.6–3,267.3 ms` TTFT) | Verbatim `[Statement: ..., Chunk #N]` citations | [phase8_rag_eval.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/phase8_rag_eval.py) |
| **AI Response Caching** (Redis `u{id}:v{ver}:l{loc}:{sha256}`) | `1,018.68 ms` TTFT (`1,642` tokens, `$0.000282`) | **`0.73 ms` TTFT** (`0` tokens, `$0.000000`) | **1,395.5x faster TTFT** / 100% LLM cost saved | Phase 8 Part A Live Check |
| **Statement Upload Ingestion** (`?background=true`, HTTP `202`) | Blocking parse + embed on request thread | **`14.16–138.23 ms`** HTTP enqueue (`queued → uploaded`, survives `SIGKILL`) | Zero upload loss + zero duplicates on retry | Phase 8 Part B RQ Drill |
| **Health Probes** (`GET /health`) | — | Postgres: **`2.19 ms`**, Redis: **`0.40 ms`** | Sub-3ms dependency check | Phase 11 Live Check |

### Headless Locust Load Test (`-u 10 -r 5 -t 15s`, 0% HTTP Failures)
Ran via [BE/labs/locustfile.py](file:///home/daryl/AI_Engineering/finance-os/BE/labs/locustfile.py) across authenticated User #1 and User #2:

| Endpoint | Requests | p50 Latency | p95 Latency | Primary Cost / Latency Driver |
| :--- | :---: | :---: | :---: | :--- |
| `GET /budgets` | 7 | `7 ms` | `72 ms` | Indexed SQL aggregate |
| `GET /transactions?limit=25` | 12 | `10 ms` | `120 ms` | Composite `(user_id, transaction_date DESC)` index |
| `POST /assistant/sessions/chat/stream (cached)` | 9 | **`6 ms`** | `4,100 ms` | `1.06 ms` TTFT on Redis `HIT`; p95 tail caused by cold-cache stampede waiting on upstream model failover |
| `GET /transactions/semantic-search` | 4 | `1,600 ms` | `1,700 ms` | Live outbound Gemini query embedding (`~1.2–1.7 s`); local `pgvector` HNSW lookup is `<5 ms` |

---

## 2. Actual Per-Request AI Cost & Monthly Projections

- **LLM Pricing Baseline (`gemini-3.5-flash-lite`)**: `$0.15 / 1M` input tokens, `$0.60 / 1M` output + thinking tokens (`gemini-3.5-flash` thinking tokens counted explicitly in `_extract_usage`).
- **Measured Single-Call Cost (Uncached RAG Chat)**:
  - Typical summary / transaction Q&A (`~1,642` tokens): **`$0.000282 / request`** (`$0.000273–$0.000320` observed).
  - Multi-chunk PDF statement Q&A (`~2,700` tokens): **`$0.000441 / request`**.
  - Cached Repeat (`cache=HIT`): **`$0.000000 / request`**.
- **Infrastructure Baseline** ([render.yaml](file:///home/daryl/AI_Engineering/finance-os/render.yaml), [ADR 007](file:///home/daryl/AI_Engineering/finance-os/docs/adr/007-cloud-platform-selection.md)): **`$29.00 / mo`** baseline (Render Starter Frontend, Backend, Worker + Managed Postgres + Free/Starter Redis; `$0` idle-scale hobby or `~$39/mo` with paid Redis).

### Projected Monthly Cost vs. Scale (Assuming 1 AI Call / Active User / Day = 30 Calls/Mo)

Using observed uncached cost (`$0.000282–$0.000320/call`) and FinanceOS's measured **`50%` cache hit rate** from `/ops/cost`:

| Scale | Monthly AI Calls | AI Cost (`0%` Cache) | AI Cost (`50%` Cache Hit Rate) | Fixed Infra Estimate | Total Projected Monthly Cost (`50%` Cache) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1,000 DAU** | `30,000` | `$8.46–$9.60` | **`$4.23–$4.80`** | `$29.00` (`render.yaml`) | **`$33.23–$33.80 / mo`** |
| **10,000 DAU** | `300,000` | `$84.60–$96.00` | **`$42.30–$48.00`** | `~$100.00` (Standard DB/Services) | **`$142.30–$148.00 / mo`** |
| **100,000 DAU** | `3,000,000` | `$846.00–$960.00` | **`$423.00–$480.00`** | `~$450.00` (HA DB + replicas) | **`$873.00–$930.00 / mo`** |

*(Live `/ops/cost` verification output in Phase 11 reported **`$33.80/mo`** at 1,000 users for the `$0.000320` observed call at `50%` cache hit rate.)*
