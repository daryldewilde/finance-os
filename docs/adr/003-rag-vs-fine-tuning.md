# ADR 003: RAG vs. Fine-Tuning for Uploaded Bank Statements

## Status
Accepted (Phase 7)

## Context
FinanceOS lets users upload personal bank statements (PDF/CSV/TXT) and ask natural-language questions about specific purchases, balances, and bank fee policies—requiring exact numbers and verifiable citations back to each statement. We need to decide whether to deliver this capability via **Retrieval-Augmented Generation (RAG)** or **model fine-tuning**.

## Options Considered
1. **RAG (`extract → chunk → embed → pgvector retrieve → cite`)**: Chunk statements into PostgreSQL + `pgvector`, retrieve only the top-$k$ user-scoped chunks at query time, and ground the prompt with strict citation rules.
2. **Fine-Tuning**: Train custom LoRA / model weights on statement data so the model internalizes financial statement facts directly in its weights.

## Trade-offs
- **RAG**:
  - **Pros**:
    - **Immediate freshness**: New PDFs/CSVs become searchable in seconds upon upload—zero GPU training pipeline or model redeployment needed.
    - **Strict multi-tenant isolation & deletion**: Statements are isolated by `WHERE user_id = $1`, and `DELETE /statements/{id}` removes every chunk cleanly via `ON DELETE CASCADE` (impossible once data is baked into shared model weights!).
    - **Verifiable attribution**: The model cites `[Statement: filename, Chunk #N]` directly from retrieved evidence, dramatically reducing hallucinated numbers.
    - **Lower total cost**: Pays only cheap embedding API calls per chunk + compact top-$k$ prompt tokens instead of stuffing entire multi-page statements or running fine-tuning jobs.
  - **Cons**:
    - Retrieval quality depends on clean PDF extraction, structure-aware chunking (`BE/rag.py`), and embedding/ranking accuracy.
    - Adds retrieval latency (~200–800 ms for query embedding + HNSW search) before generation starts.

- **Fine-Tuning**:
  - **Pros**:
    - Teaches consistent **style, tone, output format, or domain-specific classification conventions** without spending thousands of system-prompt tokens on examples every request.
    - Can let a smaller, cheaper model match larger-model behavior on narrow, static tasks.
  - **Cons**:
    - **Wrong tool for private, rapidly changing user facts**: Fine-tuning does not reliably memorize arbitrary per-user numbers/dates, cannot isolate User A from User B cleanly in shared weights, and cannot forget deleted statements without retraining.
    - Expensive operational loop (dataset curation, training runs, evals, weight hosting) for every update.

## Decision
We choose **Option 1 (RAG with `pgvector` + structure-aware chunking)** for answering questions about user statements.

## When Fine-Tuning Would Be the Right Call Instead
We would consider fine-tuning only for **behavioral/formatting tasks with static knowledge**—for example, training a fast small model (`flash-lite`) to categorize messy African/European bank merchant strings (`AMZN MKTP*2K91X`, `ENEO`, `ORANGE MONEY`) into FinanceOS categories with near-zero few-shot prompt tokens—**never** as a database of user-specific facts.
