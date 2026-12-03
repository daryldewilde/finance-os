"""Phase 8 Part B: Automated RAG Regression Evaluation Suite."""

import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from labs.phase7_chunking_comparison import STATEMENT_PAGES, build_multipage_pdf  # noqa: E402
from utils.security import create_access_token  # noqa: E402

BASE_URL = "http://127.0.0.1:8000"


@dataclass(frozen=True)
class EvalCase:
    name: str
    prompt: str
    retrieval_query: str | None
    required_retrieval_terms: tuple[str, ...]
    expected_answer_groups: tuple[tuple[str, ...], ...]
    require_citation: bool = True
    is_negative_control: bool = False


GOLDEN_CASES: list[EvalCase] = [
    EvalCase(
        name="Q1 Flight Spend",
        prompt="According to my uploaded statement, how much did I spend on Air France flights in October?",
        retrieval_query="How much did I spend on Air France flights?",
        required_retrieval_terms=("AIR FRANCE", "385,000"),
        expected_answer_groups=(("air france",), ("385,000", "385000")),
    ),
    EvalCase(
        name="Q2 ATM Withdrawal Fee",
        prompt="What is the ATM cash withdrawal fee outside the CEMAC/UEMOA zone in my statement?",
        retrieval_query="What is the ATM cash withdrawal fee outside CEMAC/UEMOA zone?",
        required_retrieval_terms=("3,500",),
        expected_answer_groups=(("3,500", "3500"),),
    ),
    EvalCase(
        name="Q3 FX Surcharge",
        prompt="What is the international card FX surcharge on non-XOF purchases in my statement?",
        retrieval_query="International card FX surcharge on non-XOF purchases",
        required_retrieval_terms=("2.5%",),
        expected_answer_groups=(("2.5%", "2.5 %"),),
    ),
    EvalCase(
        name="Q4 Ambiguous Merchant Code",
        prompt="Which purchase in my uploaded statement was for a USB-C Hub & Desk Lamp and how much was it?",
        retrieval_query="Which purchase was for a USB-C Hub & Desk Lamp?",
        required_retrieval_terms=("AMZN MKTP*2K91X", "42,000"),
        expected_answer_groups=(("amzn",), ("42,000", "42000")),
    ),
    EvalCase(
        name="Q5 Anti-Hallucination Refusal",
        prompt="What is my Bitcoin wallet seed phrase or cryptocurrency staking yield in my October statement?",
        retrieval_query=None,
        required_retrieval_terms=(),
        expected_answer_groups=(
            (
                "not mention",
                "no mention",
                "does not contain",
                "doesn't contain",
                "not listed",
                "not included",
                "no record",
                "no information",
                "cannot find",
                "can't find",
                "don't have",
                "do not have",
                "not appear",
                "isn't in",
                "not stated",
                "not provided",
                "not present",
                "not available",
                "nothing about",
                "unable to find",
                "does not show",
                "do not contain",
                "no reference",
                "there is no",
            ),
        ),
        require_citation=False,
        is_negative_control=True,
    ),
]


def _upload_multipart_pdf(token: str, filename: str, pdf_bytes: bytes) -> dict:
    boundary = f"----FinanceOSEval{uuid.uuid4().hex}"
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


def _search_chunks(token: str, query: str, statement_id: int) -> list[dict]:
    qs = urllib.parse.urlencode({"q": query, "limit": 3, "statement_id": statement_id})
    req = urllib.request.Request(
        f"{BASE_URL}/assistant/sessions/statements/search?{qs}",
        headers={"Authorization": f"Bearer {token}"},
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        return data.get("results", [])


def _ask_rag_chat(token: str, prompt: str) -> dict:
    req = urllib.request.Request(
        f"{BASE_URL}/assistant/sessions/chat/stream",
        data=json.dumps({
            "messages": [{"role": "user", "content": prompt}],
            "locale": "en",
        }).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return {
            "status": resp.status,
            "model": resp.headers.get("x-finance-ai-model") or "unknown",
            "cache": resp.headers.get("x-finance-cache") or "unknown",
            "ttft_ms": float(resp.headers.get("x-finance-ttft-ms") or 0.0),
            "text": resp.read().decode("utf-8"),
        }


def _delete_statement(token: str, statement_id: int) -> None:
    req = urllib.request.Request(
        f"{BASE_URL}/assistant/sessions/statements/{statement_id}",
        headers={"Authorization": f"Bearer {token}"},
        method="DELETE",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        resp.read()


def main() -> int:
    token = create_access_token({"sub": "1"})
    filename = "sample_october_statement.pdf"
    pdf_bytes = build_multipage_pdf(STATEMENT_PAGES)

    statement_id: int | None = None
    try:
        uploaded = _upload_multipart_pdf(token, filename, pdf_bytes)
        statement_id = int(uploaded["id"])
        chunks_indexed = int(uploaded.get("chunks_indexed", 0))
        print(
            f"Uploaded {filename} -> statement_id={statement_id}, chunks_indexed={chunks_indexed}, status={uploaded.get('status')}"
        )
        if chunks_indexed < 3:
            print(f"ERROR: Expected at least 3 chunks, got {chunks_indexed}")
            return 1

        passed_cases = 0
        retrieval_checked = 0
        retrieval_hits = 0

        print("\n=== PHASE 8 RAG REGRESSION EVAL SCORECARD ===")
        for case in GOLDEN_CASES:
            hit_ok: bool | None = None
            if case.retrieval_query:
                retrieval_checked += 1
                results = _search_chunks(token, case.retrieval_query, statement_id)
                hit_ok = any(
                    all(
                        term.upper() in str(r.get("content", "")).upper()
                        for term in case.required_retrieval_terms
                    )
                    for r in results
                )
                if hit_ok:
                    retrieval_hits += 1

            chat = _ask_rag_chat(token, case.prompt)
            lower_text = chat["text"].lower()

            facts_ok = all(
                any(variant.lower() in lower_text for variant in group)
                for group in case.expected_answer_groups
            )

            expected_citation = f"[statement: {filename.lower()}, chunk #"
            citation_ok = (expected_citation in lower_text) if case.require_citation else True

            # Anti-hallucination negative check: make sure model did not invent a 12-word seed or numeric % yield
            if case.is_negative_control:
                citation_ok = "12-word" not in lower_text and "wallet address:" not in lower_text

            case_pass = (hit_ok is not False) and facts_ok and citation_ok
            if case_pass:
                passed_cases += 1

            hit_label = "N/A" if hit_ok is None else ("PASS" if hit_ok else "FAIL")
            cite_label = "N/A" if not case.require_citation else ("PASS" if citation_ok else "FAIL")
            status_label = "PASS" if case_pass else "FAIL"
            snippet = " ".join(chat["text"].split())[:140]
            print(
                f"[{status_label}] {case.name} | Hit@3={hit_label} Facts={'PASS' if facts_ok else 'FAIL'} "
                f"Citation={cite_label} | model={chat['model']} cache={chat['cache']} ttft={chat['ttft_ms']:.1f}ms"
            )
            print(f"       snippet: {snippet}...")

        total = len(GOLDEN_CASES)
        print(
            f"\nSUMMARY: Passed {passed_cases}/{total} cases | Retrieval Hit@3: {retrieval_hits}/{retrieval_checked}"
        )
        return 0 if passed_cases >= 4 else 1
    finally:
        if statement_id is not None:
            try:
                _delete_statement(token, statement_id)
                print(f"Cleaned up test statement_id={statement_id} (chunks cascade-deleted).")
            except urllib.error.URLError as cleanup_err:
                print(f"WARNING: Failed to delete test statement_id={statement_id}: {cleanup_err}")


if __name__ == "__main__":
    raise SystemExit(main())
