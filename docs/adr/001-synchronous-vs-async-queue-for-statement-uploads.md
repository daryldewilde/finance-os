# ADR 001: Direct HTTP vs Task Queue for Statement Ingestion

## Status
Accepted

## Context
FinanceOS allows users to upload bank statements (CSV/PDF) to import transactions. We need to decide how to process these uploads between the frontend and backend.

## Options Considered
1. **Direct Synchronous HTTP**: The web server processes the file within the standard request-response lifecycle.
2. **Asynchronous Background Task Queue (e.g., Redis + Celery/RQ)**: The web server enqueues a processing job, responds immediately with a job ID, and workers process the file in the background.

## Trade-offs
- **Direct Synchronous HTTP**:
  - **Pros**:
    - Immediate user feedback: The client receives the final status (success count or parsing errors) directly within the same HTTP request.
    - Simplified error handling: Returns standard HTTP status codes (`400 Bad Request` or `5xx`) on failure without needing complex status tracking.
    - Minimal infrastructure overhead: Requires no external services (no message broker like Redis or separate worker processes), keeping deployment and local development lightweight.
  - **Cons**:
    - Thread exhaustion risk: Heavy concurrent uploads or large files can saturate available worker threads, blocking subsequent user requests.
    - Gateway timeouts: Long-running statement extractions (e.g., multi-page PDFs) risk hitting proxy or browser HTTP timeouts (`504 Gateway Timeout`).
    - Fragile to network drops: If the client disconnects or loses connectivity before the response finishes, the work can be lost or left in an inconsistent state.

- **Asynchronous Task Queue**:
  - **Pros**:
    - High resilience: Upload requests return immediately (`202 Accepted`) with a job ID; network drops during processing do not abort the job.
    - Non-blocking scalability: Heavy parsing and OCR tasks are isolated to background worker pools, keeping the main HTTP web server fast and responsive for all users.
    - Flexible notification: Enables polling or real-time progress updates (via WebSockets/SSE) as large files process.
  - **Cons**:
    - Higher operational complexity: Requires provisioning, monitoring, and maintaining a message broker (Redis/RabbitMQ) and worker processes.
    - Asynchronous UX overhead: The client cannot display immediate completion; it must implement polling or subscriptions to wait for the job status.

## Decision
We choose **Option 1 (Direct Synchronous HTTP)** for the current stage.

## Consequences & Triggers to Revisit
- **Current State**: We accept the limitation of synchronous processing because current statement sizes are small, the user base is in development, and avoiding extra infrastructure allows faster iteration.
- **Triggers to Revisit and Migrate to a Queue**:
  1. Average statement processing latency consistently exceeds **3 to 5 seconds** (e.g., introduction of large multi-page PDFs or OCR).
  2. Concurrent user upload volume begins to degrade response times for other HTTP endpoints due to worker thread contention.
