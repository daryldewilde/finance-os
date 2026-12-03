"""Phase 12 Realistic Failure Drill: Redis Outage Degradation & Zero-Restart Self-Healing."""

import json
from pathlib import Path
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from labs.phase7_chunking_comparison import build_multipage_pdf  # noqa: E402
from utils.security import create_access_token  # noqa: E402

BASE_URL = "http://127.0.0.1:8000"


def _req(
    method: str,
    path: str,
    *,
    token: str | None = None,
    payload: dict | None = None,
    timeout: int = 45,
) -> tuple[int, float, dict[str, str], str]:
    headers: dict[str, str] = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ms = round((time.perf_counter() - t0) * 1000, 2)
            return (
                resp.status,
                ms,
                {k.lower(): v for k, v in resp.headers.items()},
                resp.read().decode("utf-8"),
            )
    except urllib.error.HTTPError as err:
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return (
            err.code,
            ms,
            {k.lower(): v for k, v in err.headers.items()},
            err.read().decode("utf-8", errors="replace"),
        )


def _upload_bg(token: str, filename: str, pdf_bytes: bytes) -> tuple[int, float, str]:
    boundary = f"----Phase12Outage{uuid.uuid4().hex}"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: application/pdf\r\n\r\n"
    ).encode("utf-8") + pdf_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
    req = urllib.request.Request(
        f"{BASE_URL}/assistant/sessions/upload?background=true",
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, round((time.perf_counter() - t0) * 1000, 2), resp.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, round((time.perf_counter() - t0) * 1000, 2), err.read().decode("utf-8", errors="replace")


def main() -> int:
    token = create_access_token({"sub": "1"})
    test_filename = "phase12_redis_outage.pdf"
    pdf_bytes = build_multipage_pdf([["=== RECEIPTS ===", "2026-10-20 | OUTAGE TEST | Other | -100 FCFA"]])
    redis_stopped = False

    try:
        print("=== STEP A: BASELINE HEALTH ===")
        st_a, ms_a, _, body_a = _req("GET", "/health")
        h_a = json.loads(body_a)
        print(f"GET /health -> HTTP {st_a} in {ms_a}ms | status={h_a['status']} db={h_a['database']['status']} redis={h_a['redis']['status']}")
        assert st_a == 200 and h_a["status"] == "ok" and h_a["redis"]["status"] == "ok"

        print("\n=== STEP B: SIMULATE REDIS OUTAGE (`docker stop financeos-redis`) ===")
        subprocess.run(["docker", "stop", "financeos-redis"], check=True, capture_output=True, text=True)
        redis_stopped = True
        print("Stopped container financeos-redis.")

        print("\n=== STEP C: MEASURE GRACEFUL DEGRADATION (ZERO 500 CRASHES) ===")
        st_h, ms_h, _, body_h = _req("GET", "/health")
        h_deg = json.loads(body_h)
        print(f"GET /health -> HTTP {st_h} in {ms_h}ms | status={h_deg['status']} db={h_deg['database']['status']} redis={h_deg['redis']['status']}")
        assert st_h == 200 and h_deg["status"] == "degraded_cache" and h_deg["database"]["status"] == "ok" and h_deg["redis"]["status"] == "unreachable"

        st_tx, ms_tx, _, _ = _req("GET", "/transactions?limit=5", token=token)
        print(f"GET /transactions?limit=5 (rate-limit fallback) -> HTTP {st_tx} in {ms_tx}ms")
        assert st_tx == 200

        st_chat, ms_chat, hdr_chat, body_chat = _req(
            "POST",
            "/assistant/sessions/chat/stream",
            token=token,
            payload={"messages": [{"role": "user", "content": f"Outage drill {uuid.uuid4().hex[:4]}: reply OK briefly."}], "locale": "en"},
        )
        print(f"POST /assistant/sessions/chat/stream (fail-open cache) -> HTTP {st_chat} in {ms_chat}ms | cache_hdr={hdr_chat.get('x-finance-cache')} len={len(body_chat)}")
        assert st_chat == 200 and len(body_chat) > 0

        st_up, ms_up, body_up = _upload_bg(token, test_filename, pdf_bytes)
        print(f"POST /assistant/sessions/upload?background=true (fail-fast queue) -> HTTP {st_up} in {ms_up}ms | body={body_up}")
        assert st_up == 503

        st_list, _, _, raw_list = _req("GET", "/statements", token=token)
        assert st_list == 200
        created_rows = [s for s in json.loads(raw_list) if s["filename"] == test_filename]
        assert created_rows and created_rows[0]["status"] == "failed", f"Expected failed statement row, got {created_rows}"
        failed_id = int(created_rows[0]["id"])
        print(f"Verified failed status persisted cleanly (id={failed_id}, error={created_rows[0].get('error')!r})")

        del_st, _, _, _ = _req("DELETE", f"/assistant/sessions/statements/{failed_id}", token=token)
        assert del_st == 204
        print(f"Cleaned up failed test statement id={failed_id} (HTTP {del_st})")
    finally:
        if redis_stopped:
            print("\n=== STEP D: SELF-HEALING RECOVERY (`docker start financeos-redis`) ===")
            t_rec = time.perf_counter()
            subprocess.run(["docker", "start", "financeos-redis"], check=True, capture_output=True, text=True)
            recovered = False
            while time.perf_counter() - t_rec < 15.0:
                st_rec, _, _, raw_rec = _req("GET", "/health")
                h_rec = json.loads(raw_rec)
                if st_rec == 200 and h_rec.get("status") == "ok" and h_rec.get("redis", {}).get("status") == "ok":
                    rec_s = round(time.perf_counter() - t_rec, 2)
                    print(f"Recovered with ZERO FastAPI restart in {rec_s}s -> {json.dumps(h_rec)}")
                    recovered = True
                    break
                time.sleep(0.3)
            assert recovered, "Redis did not recover on /health within 15s"

    print("\nPHASE 12 REDIS OUTAGE & SELF-HEALING DRILL PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
