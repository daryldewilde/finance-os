"""Phase 9 Verification A: Live tests for LangGraph Finance Agent, HITL, Isolation & Retry/Backoff."""

import asyncio
import json
from pathlib import Path
import sys
import urllib.error
import urllib.request
import uuid

from langchain_core.messages import HumanMessage, ToolMessage
from pydantic import ValidationError

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from agent import (  # noqa: E402
    AGENT_TOOLS,
    MAX_TOOL_STEPS,
    ProposeCreateBudgetArgs,
    SearchTransactionsArgs,
    TOOL_SCHEMAS,
    extract_ai_text,
    finance_agent_graph,
)
from db import ACTIVE_DATABASE_URL, AsyncSessionLocal, engine  # noqa: E402
from labs.phase7_chunking_comparison import STATEMENT_PAGES, build_multipage_pdf  # noqa: E402
from utils.security import create_access_token  # noqa: E402

BASE_URL = "http://127.0.0.1:8000"


def _http_json(
    token: str,
    method: str,
    path: str,
    payload: dict | None = None,
    *,
    timeout: int = 90,
) -> tuple[int, dict | list | None]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Authorization": f"Bearer {token}"}
    if payload is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return resp.status, json.loads(raw) if raw else None


def _upload_pdf(token: str, filename: str, pdf_bytes: bytes) -> dict:
    boundary = f"----Phase9Boundary{uuid.uuid4().hex}"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: application/pdf\r\n\r\n"
    ).encode("utf-8") + pdf_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
    req = urllib.request.Request(
        f"{BASE_URL}/assistant/sessions/upload",
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def test_4_validation_and_schema_isolation() -> None:
    print("\n=== TEST 4: SERVER-SIDE VALIDATION & SCHEMA ISOLATION ===")
    for name, schema_cls in TOOL_SCHEMAS.items():
        schema = schema_cls.model_json_schema()
        props = schema.get("properties", {})
        assert "user_id" not in props, f"Leak: user_id found in {name} schema"
        assert "user_id" not in json.dumps(schema).lower(), f"Leak: user_id referenced in {name}"
    for t in AGENT_TOOLS:
        assert "user_id" not in str(t.args_schema.model_json_schema()).lower()

    for bad_payload, schema_cls in (
        ({"name": "Bad", "category_name": "Dining", "limit_amount": -100, "currency": "XOF"}, ProposeCreateBudgetArgs),
        ({"name": "Bad", "category_name": "Dining", "limit_amount": 5000, "currency": "BTC"}, ProposeCreateBudgetArgs),
        ({"limit": 999}, SearchTransactionsArgs),
    ):
        raised = False
        try:
            schema_cls.model_validate(bad_payload)
        except ValidationError:
            raised = True
        assert raised, f"Expected ValidationError for {bad_payload}"

    print("PASS: All 4 tool schemas omit `user_id` and invalid payloads raise Pydantic ValidationError.")


async def test_5_flaky_tool_recovery_and_bound(token_u1: str) -> None:
    print("\n=== TEST 5: FLAKY TOOL RETRY/BACKOFF & ANTI-LOOP TEST ===")
    assert ACTIVE_DATABASE_URL.startswith("postgresql"), f"Expected Postgres, got {ACTIVE_DATABASE_URL}"
    pdf_bytes = build_multipage_pdf(STATEMENT_PAGES)
    uploaded = _upload_pdf(token_u1, "phase9_flaky_eval.pdf", pdf_bytes)
    stmt_id = int(uploaded["id"])
    print(f"Uploaded temp statement_id={stmt_id} (chunks_indexed={uploaded['chunks_indexed']})")

    try:
        async with AsyncSessionLocal() as db:
            # 5a: Transient flake (fails 2 times, succeeds on attempt 3)
            flaky_ok = {"remaining_failures": 2, "failures_triggered": 0}
            cfg_5a = {
                "recursion_limit": 14,
                "configurable": {
                    "thread_id": f"user:1:p9-flaky-ok-{uuid.uuid4().hex[:8]}",
                    "user_id": 1,
                    "db": db,
                    "locale": "en",
                    "flaky_state": flaky_ok,
                },
            }
            res_5a = await finance_agent_graph.ainvoke(
                {
                    "messages": [
                        HumanMessage(
                            content="Use lookup_statement to find how much I spent on Air France flights in my uploaded October statement."
                        )
                    ],
                    "tool_calls_count": 0,
                },
                config=cfg_5a,
            )
            tool_msgs_5a = [
                json.loads(str(m.content))
                for m in res_5a["messages"]
                if isinstance(m, ToolMessage) and m.name == "lookup_statement"
            ]
            assert tool_msgs_5a, "Expected lookup_statement call in Test 5a"
            last_5a = tool_msgs_5a[-1]
            answer_5a = extract_ai_text(res_5a["messages"][-1].content)
            print(
                f"5a Transient Recovery -> ok={last_5a['ok']} attempts={last_5a['attempts']} "
                f"failures_triggered={flaky_ok['failures_triggered']} answer={answer_5a[:120]}..."
            )
            assert last_5a["ok"] is True
            assert last_5a["attempts"] == 3
            assert flaky_ok["failures_triggered"] == 2
            assert "385,000" in answer_5a or "385000" in answer_5a

            # 5b: Permanent outage (fails all 3 attempts, bounded retry & honest refusal)
            flaky_down = {"remaining_failures": 99, "failures_triggered": 0}
            cfg_5b = {
                "recursion_limit": 14,
                "configurable": {
                    "thread_id": f"user:1:p9-flaky-down-{uuid.uuid4().hex[:8]}",
                    "user_id": 1,
                    "db": db,
                    "locale": "en",
                    "flaky_state": flaky_down,
                },
            }
            res_5b = await finance_agent_graph.ainvoke(
                {
                    "messages": [
                        HumanMessage(
                            content="Use lookup_statement to look up my Air France flight spend in my uploaded statement. If the lookup fails permanently, do not guess any number."
                        )
                    ],
                    "tool_calls_count": 0,
                },
                config=cfg_5b,
            )
            tool_msgs_5b = [
                json.loads(str(m.content))
                for m in res_5b["messages"]
                if isinstance(m, ToolMessage) and m.name == "lookup_statement"
            ]
            assert tool_msgs_5b, "Expected lookup_statement call in Test 5b"
            last_5b = tool_msgs_5b[-1]
            answer_5b = extract_ai_text(res_5b["messages"][-1].content)
            print(
                f"5b Permanent Failure -> ok={last_5b['ok']} attempts={last_5b['attempts']} "
                f"tool_steps={res_5b['tool_calls_count']}/{MAX_TOOL_STEPS} answer={answer_5b[:140]}..."
            )
            assert last_5b["ok"] is False
            assert last_5b["attempts"] == 3
            assert res_5b["tool_calls_count"] < MAX_TOOL_STEPS
            assert "385,000" not in answer_5b and "385000" not in answer_5b
    finally:
        await engine.dispose()
        _http_json(token_u1, "DELETE", f"/assistant/sessions/statements/{stmt_id}")
        print(f"Cleaned up temp statement_id={stmt_id}")


def main() -> int:
    token_u1 = create_access_token({"sub": "1"})
    token_u2 = create_access_token({"sub": "2"})

    # Test 1: Multi-tool read + SQL total + conversation memory + cross-tenant isolation
    print("=== TEST 1: MULTI-TOOL READ, MEMORY & CROSS-TENANT THREAD ISOLATION ===")
    mem_thread = f"p9-mem-{uuid.uuid4().hex[:8]}"
    st1, r1 = _http_json(
        token_u1,
        "POST",
        "/agent/chat",
        {
            "thread_id": mem_thread,
            "locale": "en",
            "message": "Look up my recorded expense transactions and compute my exact total expense spending and transaction count.",
        },
    )
    assert st1 == 200 and isinstance(r1, dict)
    assert r1["status"] == "completed"
    used_tools_1 = [t["tool"] for t in r1["tool_trace"]]
    print(f"Turn 1 status={r1['status']} tools={used_tools_1} answer={str(r1['answer'])[:140]}...")
    assert any(t in ("search_transactions", "calculate_spending_total") for t in used_tools_1)

    st1b, r1b = _http_json(
        token_u1,
        "POST",
        "/agent/chat",
        {
            "thread_id": mem_thread,
            "locale": "en",
            "message": "In one short sentence without calling write tools, what expense total did you find for me in the previous turn?",
        },
    )
    assert st1b == 200 and isinstance(r1b, dict) and r1b["status"] == "completed"
    print(f"Turn 2 memory recall answer={r1b['answer']}")

    _, hist_u1 = _http_json(token_u1, "GET", f"/agent/threads/{mem_thread}/history")
    _, hist_u2 = _http_json(token_u2, "GET", f"/agent/threads/{mem_thread}/history")
    assert isinstance(hist_u1, dict) and hist_u1["message_count"] >= 4
    assert isinstance(hist_u2, dict) and hist_u2["message_count"] == 0
    print(f"Thread isolation verified: u1 messages={hist_u1['message_count']}, u2 messages={hist_u2['message_count']}")

    # Test 2: HITL Approval — Reject Path
    print("\n=== TEST 2: HITL APPROVAL GATE — REJECT PATH ===")
    rej_name = "Phase 9 Rejected Travel Budget"
    rej_thread = f"p9-rej-{uuid.uuid4().hex[:8]}"
    st2, r2 = _http_json(
        token_u1,
        "POST",
        "/agent/chat",
        {
            "thread_id": rej_thread,
            "locale": "en",
            "message": f"Create a monthly budget named '{rej_name}' for category Travel with a limit of 150000 XOF.",
        },
    )
    assert st2 == 200 and isinstance(r2, dict)
    print(f"Pause state -> status={r2['status']} pending_action={json.dumps(r2['pending_action'])[:180]}")
    assert r2["status"] == "awaiting_approval"
    assert r2["pending_action"]["type"] == "budget_creation_approval"

    _, budgets_mid = _http_json(token_u1, "GET", "/budgets")
    assert isinstance(budgets_mid, list)
    assert not any(b["name"] == rej_name for b in budgets_mid), "Budget must not exist before approval"

    st2b, r2b = _http_json(
        token_u1,
        "POST",
        f"/agent/threads/{rej_thread}/approve",
        {"approved": False, "reason": "Too expensive right now"},
    )
    assert st2b == 200 and isinstance(r2b, dict)
    print(
        f"Resumed reject -> decision={r2b['decision']} action={r2b['executed_actions'][0]['status']} "
        f"answer={str(r2b['answer'])[:120]}..."
    )
    assert r2b["decision"] == "rejected"
    assert r2b["executed_actions"][0]["status"] == "rejected_by_user"

    _, budgets_after_rej = _http_json(token_u1, "GET", "/budgets")
    assert isinstance(budgets_after_rej, list)
    assert not any(b["name"] == rej_name for b in budgets_after_rej)

    # Test 3: HITL Approval — Approve Path + Cleanup
    print("\n=== TEST 3: HITL APPROVAL GATE — APPROVE PATH & CLEANUP ===")
    app_name = "Phase 9 Approved Coffee Budget"
    app_thread = f"p9-app-{uuid.uuid4().hex[:8]}"
    created_budget_id: int | None = None
    try:
        st3, r3 = _http_json(
            token_u1,
            "POST",
            "/agent/chat",
            {
                "thread_id": app_thread,
                "locale": "en",
                "message": f"Create a monthly budget named '{app_name}' for category Dining with a limit of 25000 XOF.",
            },
        )
        assert st3 == 200 and isinstance(r3, dict) and r3["status"] == "awaiting_approval"

        st3b, r3b = _http_json(
            token_u1,
            "POST",
            f"/agent/threads/{app_thread}/approve",
            {"approved": True, "reason": "Approved coffee cap"},
        )
        assert st3b == 200 and isinstance(r3b, dict)
        assert r3b["decision"] == "approved"
        assert r3b["executed_actions"][0]["status"] == "created"
        created_budget_id = int(r3b["executed_actions"][0]["budget_id"])

        _, budgets_after_app = _http_json(token_u1, "GET", "/budgets")
        assert isinstance(budgets_after_app, list)
        matched = [b for b in budgets_after_app if b["id"] == created_budget_id]
        assert len(matched) == 1 and matched[0]["limit_amount"] == 25000.0
        print(
            f"Approved budget persisted -> id={created_budget_id} name='{matched[0]['name']}' "
            f"limit={matched[0]['limit_amount']} {matched[0]['currency']}"
        )
    finally:
        if created_budget_id is not None:
            del_st, _ = _http_json(token_u1, "DELETE", f"/budgets/{created_budget_id}")
            assert del_st == 204
            print(f"Cleaned up approved budget id={created_budget_id} (HTTP {del_st})")

    # Test 4: Server-side Validation & Schema Isolation
    test_4_validation_and_schema_isolation()

    # Test 5: Flaky Tool Retry/Backoff
    asyncio.run(test_5_flaky_tool_recovery_and_bound(token_u1))

    print("\nALL 5 PHASE 9 LANGGRAPH AGENT VERIFICATION TESTS PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
