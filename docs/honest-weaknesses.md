# FinanceOS Honest Weaknesses & Known Production Limits

No portfolio system is production-perfect. Below are FinanceOS's real, measured weaknesses right now—each observed directly during Roadmap v3 testing—and what would fix each one at scale.

1. **Cold-Cache Stampede on Identical Concurrent AI Queries**:
   - *Observed*: In Phase 8 Locust testing, when 10 virtual users requested the same cold prompt concurrently, all cold callers bypassed Redis simultaneously and triggered upstream LLM calls (`~16.5–17.5 s` behind primary model failover) until the first response populated Redis.
   - *Fix*: Add per-cache-key Redis single-flight coalescing (`SET lock_key 1 NX PX 15000`) or an asyncio in-process request deduplication map so only 1 caller calls Gemini while concurrent waiters share the populated cache entry.

2. **Uncached Query Embeddings Dominate Semantic Search Latency (`1,600 ms` p50)**:
   - *Observed*: `GET /transactions/semantic-search` took `1,600 ms` median in Locust vs. `10 ms` for `GET /transactions`, almost entirely spent on the live Gemini `embed_content` call while `pgvector` itself took `<5 ms`.
   - *Fix*: Cache query embedding vectors in Redis (`financeos:emb_cache:<sha256(normalized_query)>`, 24h TTL) and add a SQL `tsvector` + keyword fast path for exact merchant searches.

3. **In-Process LangGraph Checkpointer (`MemorySaver`) & `MetricsStore`**:
   - *Limitation*: Both LangGraph conversation/approval state ([BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py#L850)) and `/metrics` / `/ops/cost` telemetry ([BE/observability.py](file:///home/daryl/AI_Engineering/finance-os/BE/observability.py)) live in Python process memory. Restarting `uvicorn` or running multiple API replicas wipes active approval threads and resets cost counters.
   - *Fix*: Switch LangGraph to `langgraph-checkpoint-postgres` (`AsyncPostgresSaver`) and persist AI token usage / cost records in a `ai_usage_logs` table (or export OpenTelemetry / Prometheus counters).

4. **Application-Level Tenant Filtering Instead of Postgres Row-Level Security (RLS)**:
   - *Limitation*: Every SQL and `pgvector` query relies on developers remembering `WHERE user_id = user.id` (verified across routes in Phase 10, but still enforceable only in application code).
   - *Fix*: Enable PostgreSQL Row-Level Security (`CREATE POLICY tenant_isolation ... USING (user_id = current_setting('app.current_user_id')::int)`) so missing `WHERE` clauses fail closed inside the database engine.

5. **Startup DDL (`Base.metadata.create_all` + `ALTER TABLE`) Instead of Versioned Migrations**:
   - *Limitation*: [BE/main.py](file:///home/daryl/AI_Engineering/finance-os/BE/main.py) runs idempotent `CREATE EXTENSION` / `ADD COLUMN IF NOT EXISTS` in `lifespan`, which works for additive changes in single-instance dev/small deploys but cannot manage multi-step backfills, column renames, or multi-replica schema locks.
   - *Fix*: Adopt **Alembic** migrations run as an explicit pre-deploy release job before app containers boot.

6. **Free-Tier LLM Quota Fragility (`429 RESOURCE_EXHAUSTED` & Intermittent `503`)**:
   - *Observed*: Under automated RAG evals and Phase 9 testing, `gemini-3.5-flash` repeatedly hit daily/per-minute Free Tier `429` limits or `12–15 s` timeouts before failing over to `gemini-3.5-flash-lite`.
   - *Fix*: Use paid-tier API quotas in production, route simple classification/tool calls directly to `flash-lite` / compact prompts, and configure circuit-breaker cooldowns on unhealthy primary models so requests skip known-throttled models immediately instead of waiting `12 s` per call.

7. **Simulated Scale vs. Real Production Traffic**:
   - *Honest caveat*: Our 15,000-row `EXPLAIN ANALYZE` lab, 10-user Locust run, and synthetic PDF/Redis outage drills prove real mechanics—not sustained multi-thousand-RPS real-world traffic with messy real bank PDFs across dozens of banks.
