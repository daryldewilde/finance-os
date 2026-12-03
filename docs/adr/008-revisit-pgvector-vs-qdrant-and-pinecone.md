# ADR 008: Revisit Decision — `pgvector` vs. Dedicated Vector Database (Pinecone / Qdrant)

## Status
Accepted (Phase 12 — Revisit of [ADR 002](file:///home/daryl/AI_Engineering/finance-os/docs/adr/002-pgvector-vs-dedicated-vector-db.md))

## Context
In Phase 6 ([ADR 002](file:///home/daryl/AI_Engineering/finance-os/docs/adr/002-pgvector-vs-dedicated-vector-db.md)), we chose `pgvector` inside PostgreSQL 16 over Pinecone/Qdrant for semantic transaction search (`Transaction.embedding`). Since then, we shipped full statement RAG (`StatementChunk` + `ON DELETE CASCADE` in Phase 7), background RQ indexing and Locust load testing (Phase 8), a LangGraph agent (Phase 9), red-team multi-tenant verification (Phase 10), and containerization/health checks (Phase 11). Phase 12 requires honestly re-evaluating our Phase 6 bet against **actual measured production-like data**.

## What Changed Since Phase 6 (Empirical Evidence)
1. **The Real Latency Bottleneck Was NOT Vector Search**:
   - In Phase 8 Locust load tests, `GET /transactions/semantic-search` measured **p50 `1,600 ms` / p95 `1,700 ms`**, while direct `GET /transactions` took **p50 `10 ms`** and live `pgvector` chunk lookups ran in **~5 ms** (`5.3 ms` including HTTP handling in Phase 11 logs).
   - Almost **99%** of semantic search latency comes from the synchronous outbound Gemini `embed_content` call for the user's query text (`~1.2–1.7 s`), NOT `pgvector`'s HNSW index scan. Swapping `pgvector` for Pinecone or Qdrant would add cross-network latency (`+10–40 ms`) while fixing `0%` of the embedding bottleneck.
2. **ACID Cascading Deletes Saved Significant Complexity**:
   - In Phases 7–11, deleting a statement (`DELETE /assistant/sessions/statements/{id}`) or rolling back failed worker jobs atomically removes every `StatementChunk` vector via SQL `ON DELETE CASCADE` and single-transaction `DELETE` before insert ([BE/worker.py](file:///home/daryl/AI_Engineering/finance-os/BE/worker.py#L168-L170)).
   - With Pinecone or Qdrant, partial upload crashes (`SIGKILL` mid-job in Phase 8) and tenant statement deletions would require an outbox/CDC worker to prevent orphaned vector chunks leaking or reappearing.
3. **Strict Multi-Tenant Joins Stayed Trivial**:
   - Every vector query joins `StatementChunk -> StatementImport` or `Transaction -> Category` scoped strictly by `WHERE user_id = $1`, verified cleanly with `0` cross-tenant overlap in Phase 10.
4. **Scale Reality Check**:
   - Each 768-dim `float32` vector occupies `3 KB` raw (`~5–6 KB` with HNSW graph overhead). At `1,000` active users averaging `500` transactions + `50` statement chunks each (`550,000` vectors total), the entire vector dataset + HNSW index fits within `~3.0 GB`—easily manageable inside a single PostgreSQL instance or partitioned Postgres table without distributed shards.

## Where `pgvector` Still Falls Short (Honest Gaps)
- **Uncached Query Embeddings**: Caching query embeddings in Redis (`sha256(normalized_query)`) matters far more right now than changing vector stores.
- **Native Sparse + Dense Hybrid Search**: Out-of-the-box BM25 + dense reciprocal rank fusion (RRF) for exact merchant invoice codes (`AMZN MKTP*2K91X`) is easier natively in Qdrant—though PostgreSQL `tsvector` GIN indexes + `pgvector` RRF in SQL can achieve hybrid search without leaving Postgres.
- **OLTP vs. Vector Memory Contention**: Above multi-million row scale, keeping HNSW graphs resident in `shared_buffers` competes with financial ledger writes unless isolated onto a read replica or Qdrant cluster.

## Decision
**Keep `pgvector` inside PostgreSQL 16.** Our Phase 6 judgment was **verified right** by real Phase 7–11 measurements: `pgvector` delivered sub-10ms local vector search, zero stale-vector bugs on cascade deletes, and `$0` extra vendor infrastructure cost—whereas swapping to Pinecone/Qdrant today would add network hops, dual-write failure modes, and extra billing without solving the actual `1.6 s` query-embedding bottleneck.

## Concrete Revisit Triggers
Migrate statement/transaction vector search to **Qdrant** (self-hosted container or managed cloud) or **Pinecone** only when any of the following occurs:
1. Total vectors exceed **`5M+` rows** or HNSW index RAM forces Postgres OLTP cache hit ratio below `95%`.
2. Tenant-filtered HNSW recall drops on skewed accounts even after `user_id` hash partitioning and `hnsw.iterative_scan = strict_order`.
3. `pgvector` query latency (excluding embedding API time) exceeds **`50 ms` p95** at production concurrency.
