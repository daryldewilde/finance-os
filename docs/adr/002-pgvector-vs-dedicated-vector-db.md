# ADR 002: pgvector (Inside PostgreSQL) vs. Dedicated Vector Database (Pinecone / Qdrant)

## Status
Accepted (Phase 6 — to be revisited in Phase 12)

## Context
FinanceOS needs per-user semantic search over financial transactions (and upcoming statement chunks in Phase 7) alongside structured relational data (`users`, `categories`, `budgets`, `transactions`). Every vector query must enforce strict tenant isolation (`user_id = current_user.id`) and return rich relational metadata without cross-user leakage or stale deleted records.

## Options Considered
1. **`pgvector` extension inside our existing PostgreSQL 16 database** (using an HNSW cosine index + native SQL `WHERE user_id = $1` filtering).
2. **Dedicated Managed Vector Database (Pinecone or Qdrant)** running alongside PostgreSQL, with dual-writes or CDC syncing vectors between Postgres and the vector store.

## Trade-offs
- **`pgvector` in PostgreSQL 16**:
  - **Pros**:
    - **ACID transactional consistency**: When a transaction is created, edited, or deleted in Postgres, its vector updates or deletes in the exact same SQL transaction—zero stale vectors or orphaned IDs.
    - **Native tenant-scoped joins & filtering**: `WHERE user_id = $1 ORDER BY embedding <=> $2 LIMIT 10` joins cleanly with `categories`, `budgets`, and `accounts` in a single database round-trip.
    - **Zero extra infrastructure**: One database container/service to provision, back up, monitor, and deploy, with no extra network hop or second paid vendor bill.
  - **Cons**:
    - **Shared compute & memory**: At very high scale (millions+ of 768-dim vectors), HNSW index memory and similarity scans compete with OLTP transaction writes/reads on the same database server.
    - **HNSW pre-filtering limits**: When a user has very few rows inside an ultra-large multi-tenant HNSW index (`LIMIT 10`), Postgres HNSW iterative scanning (or selective composite partitioning) requires tuning at massive scale.

- **Dedicated Vector Database (Pinecone / Qdrant)**:
  - **Pros**:
    - **Horizontal ANN scale**: Built specifically for tens of millions to billions of vectors with dedicated vector RAM and sharding.
    - **Workload isolation**: Heavy similarity searches never degrade relational OLTP Postgres queries.
    - **Built-in hybrid search**: Out-of-the-box BM25 sparse + dense vector fusion and payload-indexed metadata filtering.
  - **Cons**:
    - **Dual-write synchronization complexity**: Every create/update/delete in Postgres must be synced reliably to Pinecone/Qdrant; partial failures cause silent drift or stale financial results.
    - **Operational & network cost**: Extra cloud dependency, credentials, billing tier, and an extra network round-trip before hydrating full SQL rows from Postgres.

## Decision
We choose **Option 1 (`pgvector` inside PostgreSQL 16)** for FinanceOS at this stage.

## Consequences & Triggers to Revisit (Phase 12)
- **Current State**: All transaction embeddings (`vector(768)`) live directly on `transactions` in PostgreSQL 16 with an HNSW `vector_cosine_ops` index and strict SQL `user_id` filtering, keeping backups, migrations, and ACID consistency unified.
- **Triggers to Revisit (Phase 12)**:
  1. Total stored vectors grow beyond **1M–5M rows** or HNSW index RAM threatens OLTP buffer cache hit rates.
  2. Vector search p95 latency consistently exceeds **100 ms** under concurrent load even after HNSW tuning / table partitioning by `user_id`.
  3. We require large-scale cross-table hybrid sparse+dense retrieval that strains single-node PostgreSQL resources.
