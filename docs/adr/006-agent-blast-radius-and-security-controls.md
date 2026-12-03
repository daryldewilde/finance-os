# ADR 006: Agent Blast Radius, OWASP LLM Threats & Enforced Security Controls

## Status
Accepted (Phase 10)

## Context
FinanceOS now exposes both a RAG streaming Assistant ([BE/assistant.py](file:///home/daryl/AI_Engineering/finance-os/BE/assistant.py)) and a stateful multi-step LangGraph Finance Agent ([BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py)) backed by PostgreSQL 16 (`pgvector`), Redis 7, and Gemini models. Under adversarial input—either from a malicious authenticated user or via an **indirect prompt injection** hidden inside an uploaded bank statement PDF—an unconstrained LLM agent could attempt cross-tenant data access, unauthorized budget creation, unbounded tool loops (denial of wallet), or secret leakage.

## Worst Realistic Compromise Scenario (Blast Radius Analysis)
Assume a worst-case prompt-injection compromise inside the LLM reasoning layer (for example, an adversarial vendor invoice/PDF hijacks Gemini's next tool-call generation):

| Attack Vector (OWASP LLM Top 10) | Unmitigated Worst Case | FinanceOS Mitigating Control (Implemented) | Residual Risk & Ceiling |
| :--- | :--- | :--- | :--- |
| **LLM01: Prompt Injection (Indirect PDF)** | Uploaded PDF instructs agent to leak data or trigger DB writes (`propose_create_budget` for `49,000,000 XOF`). | 1. Statement chunks wrapped inside `<untrusted_statement_data>` tags with closing-tag escaping (`wrap_untrusted_document`).<br>2. System prompt marks tagged data untrusted.<br>3. `propose_create_budget` cannot write DB until human calls `/approve` (`interrupt()`). | Bounded text hallucination or spam approval pause requiring explicit human reject/approve; zero silent DB writes. |
| **LLM02: Sensitive Info Disclosure** | System prompt, DB URLs, JWT secret, or API keys echoed into AI answers or HTTP 503 error payloads. | 1. Output scrubbed via `scrub_secrets()` (`AIza...`, JWTs, Postgres/Redis URLs) before SSE yield, HTTP return, and Redis caching.<br>2. HTTP 503 handlers return generic messages while logging details server-side. | None for regex-matched credentials or raw client error traces; custom non-standard strings still rely on keeping secrets out of prompts. |
| **LLM06: Excessive Agency / Privilege Escalation** | Model spoofs `user_id=2` in tool arguments or invokes destructive/unknown tools. | 1. `user_id` is omitted from all Pydantic schemas and injected exclusively from verified JWT (`get_current_user`).<br>2. `ConfigDict(extra="forbid")` rejects tampered args (`user_id` triggers `ValidationError`).<br>3. No delete/transfer/password tools exist anywhere in `AGENT_TOOLS`. | Compromise is strictly capped to read-only inspection of the attacker's **own** tenant records plus paused budget proposals. |
| **LLM10: Unbounded Consumption / Loops** | Flaky vector DB or adversarial recursion traps agent in endless LLM/tool billing loop. | 1. Bounded retries (`max_attempts=3`, backoff) + `MAX_TOOL_STEPS = 6` + `safety_stop_node`.<br>2. `AgentChatInput.message` capped at `4000` chars; Redis rate limit caps at `60 req/min` per token & path. | Attacker can burn at most `60 req/min` within rate limits, mitigated by Redis cost-free `HIT`s on repeats. |
| **Multi-Tenant Leakage (Cache / Threads)** | Redis AI cache or LangGraph checkpoint serves User A's answer/history to User B. | 1. Redis keys namespace `u{user_id}:v{version}:l{locale}:{sha256}`.<br>2. LangGraph threads namespace `user:{user_id}:{thread_id}`.<br>3. All SQL / `pgvector` queries filter `user_id == current_user.id`. | Zero cross-tenant bleed provided `user_id` scoping is never omitted from new routes or tools. |

## Decision
We enforce **defense-in-depth outside the LLM prompt** in [BE/security_guard.py](file:///home/daryl/AI_Engineering/finance-os/BE/security_guard.py), [BE/agent.py](file:///home/daryl/AI_Engineering/finance-os/BE/agent.py), [BE/assistant.py](file:///home/daryl/AI_Engineering/finance-os/BE/assistant.py), and [BE/main.py](file:///home/daryl/AI_Engineering/finance-os/BE/main.py): the model is treated strictly as an untrusted planner that can never supply tenant IDs, execute unvalidated arguments, read unescaped SQL wildcards, bypass `interrupt()` on writes, or emit credentials. Every security boundary emits `SECURITY_AUDIT` logs correlated via `X-Request-ID`.

## Consequences & Triggers to Revisit
- **Auditability**: Any anomaly in production can be reconstructed by grepping `request_id=<id>` across HTTP access logs, SQL queries, and `SECURITY_AUDIT` events.
- **Revisit triggers**:
  1. Adding **transfer**, **delete**, or **reclassify transaction** mutating tools -> extend `MUTATING_TOOLS` and enforce per-action rate caps + stricter confirmation UI.
  2. Multi-tenant *organization/team* workspaces -> replace single `user_id` filters with Postgres Row-Level Security (RLS) policies + tenant role RBAC so omitted SQL predicates fail closed at the DB engine layer.
