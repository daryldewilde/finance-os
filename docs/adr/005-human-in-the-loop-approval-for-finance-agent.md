# ADR 005: Human-in-the-Loop (HITL) Approval for State-Mutating Agent Actions

## Status
Accepted (Phase 9)

## Context
FinanceOS's Phase 9 LangGraph Finance Agent can both **read** financial telemetry (`search_transactions`, `lookup_statement`, `calculate_spending_total`) and **mutate** persistent account state (`propose_create_budget`, with future extensions such as transaction reclassification or budget updates). Unlike read-only RAG chat, an autonomous agent loop invokes tools multi-step from natural language prompts, where ambiguous phrasing, unit/currency misunderstandings (`45,000 XOF` vs `45,000 USD`), or prompt injection inside an uploaded PDF could cause the model to emit unwanted database writes without an explicit checkpoint.

## Options Considered
1. **Fully Autonomous Execution**: Let the agent call write tools directly as soon as the LLM emits a tool call, relying solely on prompt instructions (`"Ask the user in text first before calling..."`).
2. **Hard Graph Interrupt Before Mutating Tools (`LangGraph interrupt()` + Pydantic Validation Gate)**:
   Partition tools into **read-only** tools (auto-executed with strict server-side `user_id` scoping and retry/backoff) and **state-mutating** tools (`MUTATING_TOOLS`). When the agent emits a mutating tool call, validate the payload with Pydantic, pause execution natively at `human_approval_node` via LangGraph `interrupt(...)`, persist checkpointed state under a tenant-namespaced `thread_id`, and perform DB commits **only** after the user resumes via `POST /agent/threads/{thread_id}/approve`.
3. **Rule-Based Chat Only (No Write Tools in Agent)**: Ban all state-mutating tools from the agent and force the user to click through CRUD forms manually.

## Trade-offs
- **Option 2 (LangGraph `interrupt()` Gate)** vs. **Option 1 (Fully Autonomous)**:
  - **Cost of being wrong vs. friction of asking**: Asking for one explicit approval click/POST adds ~2–5 seconds of user interaction latency, whereas an erroneous automatic budget or transaction mutation corrupts real financial tracking, alters dashboard alerts, invalidates Redis caches, and silently violates user trust—or triggers unintended writes from indirect prompt injection (addressed in Phase 10).
  - **Framework enforcement vs. prompt hope**: Prompts like *"ask first in text"* fail probabilistically under ambiguous inputs or jailbreaks. Routing `propose_create_budget` through a dedicated `human_approval_node` enforces the pause at the state-machine boundary; zero SQL `INSERT` code runs prior to `decision.get("approved") is True`.
  - **Replay safety caveat**: LangGraph re-executes node code *prior* to `interrupt()` on `Command(resume=...)`. Keeping pre-interrupt logic strictly pure (Pydantic validation only) avoids duplicate writes on resume.
- **Option 2** vs. **Option 3 (Read-Only Chat)**:
  - Preserves high-leverage agent ergonomics ("Analyze my October Coffee spend and set a matching monthly budget")—the agent computes exact figures and drafts all parameters for a single one-tap confirm/reject, rather than making the user re-type fields across pages.

## Decision
We choose **Option 2 (Strict Read vs. Mutating Tool Split with LangGraph `interrupt()` Human Approval)** in [BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py). All read-only lookups execute autonomously under JWT-injected `user_id` ownership and bounded retries, while any write tool pauses inside `human_approval_node` until explicit confirmation (`approved: true`) resumes the graph thread.

## Consequences & Triggers to Revisit
- **Safety guarantee**: Verified in `phase9_agent_verification.py` that rejecting an interrupted `propose_create_budget` call leaves `0` rows written, while approving commits cleanly and updates the user's conversation checkpoint + Redis cache version.
- **Persistence caveat**: `MemorySaver` stores checkpoints in-process for single-worker dev/demo use. **Trigger to switch**: Before running multi-worker Uvicorn or cloud containers in Phase 11, replace `MemorySaver` with `langgraph-checkpoint-postgres` (`AsyncPostgresSaver`) so interrupted approval threads survive server restarts and load-balanced replicas.
- **Workflow complexity trigger**: If future write actions remain single-step CRUD confirmation without multi-turn planning, compare whether deterministic UI confirmation dialogs beat an autonomous agent loop per workflow.
