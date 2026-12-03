"""Phase 8 Part B: Locust Load Test across authenticated FinanceOS endpoints."""

import sys
import threading
from pathlib import Path

from locust import HttpUser, between, task

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from utils.security import create_access_token  # noqa: E402

WARM_PROMPT = "Give me a brief 2-sentence summary of my recent spending."

_STATE_LOCK = threading.Lock()
_USER_COUNTER = 0
_WARMED_USERS: set[int] = set()
_TOKENS = {
    1: create_access_token({"sub": "1"}),
    2: create_access_token({"sub": "2"}),
}


class FinanceOSUser(HttpUser):
    wait_time = between(0.4, 1.0)

    def on_start(self) -> None:
        global _USER_COUNTER
        with _STATE_LOCK:
            _USER_COUNTER += 1
            self.user_id = 1 if _USER_COUNTER % 2 == 1 else 2
        self.token = _TOKENS[self.user_id]
        self.headers = {"Authorization": f"Bearer {self.token}"}

        should_warm = False
        with _STATE_LOCK:
            if self.user_id not in _WARMED_USERS:
                _WARMED_USERS.add(self.user_id)
                should_warm = True

        if should_warm:
            # Prime Redis AI cache once per user so load tasks benchmark cache HIT throughput.
            self.client.post(
                "/assistant/sessions/chat/stream",
                json={"messages": [{"role": "user", "content": WARM_PROMPT}], "locale": "en"},
                headers=self.headers,
                name="POST /assistant/sessions/chat/stream (warm)",
            )

    @task(5)
    def list_transactions(self) -> None:
        self.client.get(
            "/transactions?limit=25",
            headers=self.headers,
            name="GET /transactions?limit=25",
        )

    @task(3)
    def list_budgets(self) -> None:
        self.client.get(
            "/budgets",
            headers=self.headers,
            name="GET /budgets",
        )

    @task(3)
    def cached_ai_chat(self) -> None:
        self.client.post(
            "/assistant/sessions/chat/stream",
            json={"messages": [{"role": "user", "content": WARM_PROMPT}], "locale": "en"},
            headers=self.headers,
            name="POST /assistant/sessions/chat/stream (cached)",
        )

    @task(1)
    def semantic_search(self) -> None:
        self.client.get(
            "/transactions/semantic-search?q=morning+caffeine&limit=3",
            headers=self.headers,
            name="GET /transactions/semantic-search",
        )
