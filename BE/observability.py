"""Phase 11: In-process operational metrics, reliability counters, and AI cost telemetry."""

from collections import defaultdict, deque
from datetime import datetime, timezone
import threading
from typing import Any


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 2)
    rank = (pct / 100.0) * (len(sorted_vals) - 1)
    low = int(rank)
    high = min(low + 1, len(sorted_vals) - 1)
    frac = rank - low
    val = sorted_vals[low] + (sorted_vals[high] - sorted_vals[low]) * frac
    return round(val, 2)


class MetricsStore:
    """Thread-safe telemetry store for latency percentiles, error rates, and AI spend."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.reset()

    def reset(self) -> None:
        with self._lock:
            self.started_at = datetime.now(timezone.utc)
            self.total_requests = 0
            self.status_buckets = {"2xx": 0, "4xx": 0, "5xx": 0}
            self.db_errors = 0
            self.route_latencies: dict[str, deque[float]] = defaultdict(
                lambda: deque(maxlen=500)
            )
            self.statements_processed = 0
            self.statements_failed = 0
            self.encoding_sanitized_count = 0
            self.encoding_chars_removed = 0
            self.calls_total = 0
            self.cache_hits = 0
            self.cache_misses = 0
            self.input_tokens = 0
            self.output_tokens = 0
            self.thoughts_tokens = 0
            self.total_cost_usd = 0.0
            self.by_model: dict[str, dict[str, Any]] = {}
            self.by_user: dict[int, dict[str, Any]] = {}

    def record_request(self, route: str, status_code: int, duration_ms: float) -> None:
        with self._lock:
            self.total_requests += 1
            if 200 <= status_code < 400:
                self.status_buckets["2xx"] += 1
            elif 400 <= status_code < 500:
                self.status_buckets["4xx"] += 1
            else:
                self.status_buckets["5xx"] += 1
            self.route_latencies[route].append(max(0.0, float(duration_ms)))

    def record_db_error(self) -> None:
        with self._lock:
            self.db_errors += 1

    def record_encoding_sanitized(self, char_count: int) -> None:
        with self._lock:
            self.encoding_sanitized_count += 1
            self.encoding_chars_removed += max(0, int(char_count))

    def record_statement_outcome(self, *, success: bool) -> None:
        with self._lock:
            if success:
                self.statements_processed += 1
            else:
                self.statements_failed += 1

    def record_ai_call(
        self,
        *,
        user_id: int,
        model: str,
        cache_hit: bool,
        input_tokens: int,
        output_tokens: int,
        thoughts_tokens: int,
        cost_usd: float,
    ) -> None:
        with self._lock:
            self.calls_total += 1
            if cache_hit:
                self.cache_hits += 1
            else:
                self.cache_misses += 1

            self.input_tokens += max(0, int(input_tokens))
            self.output_tokens += max(0, int(output_tokens))
            self.thoughts_tokens += max(0, int(thoughts_tokens))
            self.total_cost_usd += max(0.0, float(cost_usd))

            m_entry = self.by_model.setdefault(
                model,
                {"calls": 0, "cache_hits": 0, "tokens": 0, "cost_usd": 0.0},
            )
            m_entry["calls"] += 1
            if cache_hit:
                m_entry["cache_hits"] += 1
            m_entry["tokens"] += max(0, int(input_tokens + output_tokens + thoughts_tokens))
            m_entry["cost_usd"] += max(0.0, float(cost_usd))

            u_entry = self.by_user.setdefault(
                int(user_id),
                {"calls": 0, "cache_hits": 0, "tokens": 0, "cost_usd": 0.0},
            )
            u_entry["calls"] += 1
            if cache_hit:
                u_entry["cache_hits"] += 1
            u_entry["tokens"] += max(0, int(input_tokens + output_tokens + thoughts_tokens))
            u_entry["cost_usd"] += max(0.0, float(cost_usd))

    def get_metrics_snapshot(self) -> dict[str, Any]:
        with self._lock:
            uptime_seconds = round(
                (datetime.now(timezone.utc) - self.started_at).total_seconds(), 2
            )
            error_5xx = self.status_buckets["5xx"]
            error_rate_pct = (
                round((error_5xx / self.total_requests) * 100.0, 2)
                if self.total_requests > 0
                else 0.0
            )
            routes_summary: dict[str, dict[str, Any]] = {}
            all_latencies: list[float] = []
            for route, samples in self.route_latencies.items():
                vals = sorted(samples)
                if not vals:
                    continue
                all_latencies.extend(vals)
                routes_summary[route] = {
                    "count": len(vals),
                    "avg_ms": round(sum(vals) / len(vals), 2),
                    "p50_ms": _percentile(vals, 50),
                    "p95_ms": _percentile(vals, 95),
                }

            all_latencies.sort()
            global_p95_ms = _percentile(all_latencies, 95)

            cache_hit_rate = (
                round((self.cache_hits / self.calls_total) * 100.0, 2)
                if self.calls_total > 0
                else 0.0
            )
            total_tokens = self.input_tokens + self.output_tokens + self.thoughts_tokens
            formatted_models = {
                name: {
                    **vals,
                    "cost_usd": round(vals["cost_usd"], 6),
                }
                for name, vals in self.by_model.items()
            }
            return {
                "started_at": self.started_at.isoformat(),
                "uptime_seconds": uptime_seconds,
                "requests": {
                    "total": self.total_requests,
                    "error_rate_percent": error_rate_pct,
                    "global_p95_ms": global_p95_ms,
                    "status_buckets": dict(self.status_buckets),
                    "db_errors": self.db_errors,
                    "routes": routes_summary,
                },
                "statements": {
                    "processed": self.statements_processed,
                    "failed": self.statements_failed,
                    "encoding_sanitized_count": self.encoding_sanitized_count,
                    "encoding_chars_removed": self.encoding_chars_removed,
                },
                "ai": {
                    "calls_total": self.calls_total,
                    "cache_hits": self.cache_hits,
                    "cache_misses": self.cache_misses,
                    "cache_hit_rate_percent": cache_hit_rate,
                    "input_tokens": self.input_tokens,
                    "output_tokens": self.output_tokens,
                    "thoughts_tokens": self.thoughts_tokens,
                    "total_tokens": total_tokens,
                    "total_cost_usd": round(self.total_cost_usd, 6),
                    "by_model": formatted_models,
                },
            }

    def get_cost_dashboard(self, user_id: int) -> dict[str, Any]:
        snap = self.get_metrics_snapshot()
        with self._lock:
            u_raw = self.by_user.get(
                int(user_id),
                {"calls": 0, "cache_hits": 0, "tokens": 0, "cost_usd": 0.0},
            )
            user_stats = {
                "calls": u_raw["calls"],
                "cache_hits": u_raw["cache_hits"],
                "tokens": u_raw["tokens"],
                "cost_usd": round(float(u_raw["cost_usd"]), 6),
            }

        ai = snap["ai"]
        misses = int(ai["cache_misses"])
        baseline_mode = misses == 0
        avg_uncached = (
            (float(ai["total_cost_usd"]) / misses) if misses > 0 else 0.000282
        )
        hit_ratio = float(ai["cache_hit_rate_percent"]) / 100.0
        effective_per_call = avg_uncached * (1.0 - hit_ratio)

        # Projection baseline: 1,000 active users x 1 request/day = 30,000 monthly requests.
        projected_ai_usd = round(30_000 * effective_per_call, 2)
        fixed_infra_usd = 29.0  # Render Starter blueprint (FE + BE API + Worker + Managed Postgres + Redis)
        return {
            "user_id": user_id,
            "user_ai_usage": user_stats,
            "system_ai_usage": ai,
            "unit_economics": {
                "avg_cost_per_uncached_call_usd": round(avg_uncached, 6),
                "effective_cost_per_call_usd": round(effective_per_call, 6),
                "using_measured_baseline": not baseline_mode,
                "assumed_monthly_calls_at_1000_users": 30_000,
                "estimated_monthly_fixed_infra_usd": fixed_infra_usd,
                "projected_1000_users_monthly_ai_usd": projected_ai_usd,
                "projected_1000_users_monthly_total_usd": round(
                    fixed_infra_usd + projected_ai_usd, 2
                ),
            },
            "reliability": snap["requests"],
            "statements": snap["statements"],
        }


metrics = MetricsStore()
