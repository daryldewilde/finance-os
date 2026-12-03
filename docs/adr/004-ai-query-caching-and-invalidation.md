# ADR 004: AI Query Caching and O(1) Versioned Invalidation

## Status
Accepted (Phase 8)

## Context
FinanceOS's AI Assistant injects live user transactions, budgets, and retrieved `pgvector` statement chunks into every LLM prompt. When a user refreshes, asks the same question twice, or triggers repeated analytical prompts while their underlying financial records have not changed, re-running DB queries + embedding lookups + Gemini generation wastes both latency and money. At the same time, financial accuracy is non-negotiable: **a user who just added a transaction or uploaded a statement must NEVER receive a stale cached balance or summary.**

## Options Considered
1. **No Cache**: Hit PostgreSQL + `pgvector` + Gemini on every request (`$0.000282` and `~1,018 ms` TTFT per request on `gemini-3.5-flash-lite`, or `~3.8 s` on `gemini-3.5-flash`).
2. **Redis Exact-Prompt Response Cache with TTL + O(1) Per-User Version Epoch Invalidation**:
   Cache completed AI answers in Redis under keys scoped by `user_id`, `user_cache_version`, `locale`, and a SHA-256 hash of normalized conversation turns (`EX = 600s`). On any financial mutation (`POST`/`DELETE /transactions`, `POST`/`DELETE /budgets`, `upload`/`delete` statements), call `INCR financeos:user_ver:{user_id}`.
3. **Redis Pattern Scan (`KEYS` / `SCAN` + `DEL`) Invalidation on Mutation**: Scan and delete matching cache keys per user when records change.

## Trade-offs
- **Option 2 (Redis Versioned Epoch Cache)** vs. **Option 1 (No Cache)**:
  - **Measured Latency & Cost Trade-off**:
    - **Cache MISS**: `1,018.68 ms` TTFT (`2,606 ms` total) | `1,642` tokens | **`$0.000282`**
    - **Cache HIT**: **`0.73 ms` TTFT** (`3.51 ms` total) | `0` tokens | **`$0.000000`** (**1,395x faster TTFT, 100% LLM cost eliminated**)
  - **Pros**: Sub-millisecond repeat responses, zero wasted Gemini tokens on repeats, strict tenant isolation (`u{user_id}` in key), and automatic fail-open degradation (if Redis is down, `BE/cache.py` logs a warning and falls through cleanly to Postgres + Gemini).
  - **Cons**: Requires Redis (`redis:7-alpine`), an extra Redis `GET` (~0.5 ms) per chat call, and discipline to place `bump_user_cache_version(user.id)` on **every** endpoint that mutates transactions, budgets, or statements.

- **Option 2 (`O(1)` Version Epoch `INCR`)** vs. **Option 3 (`SCAN` + `DEL`)**:
  - `SCAN`/`DEL` grows `O(N)` with keyspace size and risks race conditions during concurrent writes.
  - Incrementing `financeos:user_ver:{user_id}` is a single atomic **`O(1)`** Redis operation; older version keys (`v0`, `v1`, ...) naturally expire via their `600s` TTL with zero sweep overhead.
  - *Implementation lesson learned*: Uninitialized `get_user_cache_version()` must default to **`0`**, matching Redis `INCR`'s `0 -> 1` initial transition, so the very first mutation (`0 -> 1`) never collides with `v1`.

## Decision
We choose **Option 2 (Redis AI Query Cache with `600s` TTL and `O(1)` Per-User Versioned Invalidation)**.

## Consequences & Triggers to Revisit
- Exact repeated prompts within a user's session/dashboard drop from `~1.0 s` TTFT (`$0.000282`) to `< 1 ms` (`$0.000000`) while guaranteeing immediate invalidation as soon as any transaction, budget, or statement changes.
- **Future Trigger (Semantic Cache)**: If analytics show high repetition of *differently worded* identical questions (e.g., `"How much did I spend on food?"` vs `"What is my dining total?"`), we can layer a per-user `pgvector` semantic similarity check (`similarity > 0.96`) on top of this versioned invalidation epoch.
