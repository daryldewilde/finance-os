"""Async Redis client for O(1)-invalidated AI response caching and distributed rate limiting."""

import hashlib
import json
import logging
from time import perf_counter, time
from typing import Any

import redis.asyncio as redis_async

from config import settings

logger = logging.getLogger("finance_os.cache")

_redis_client: redis_async.Redis | None = None


def _get_redis() -> redis_async.Redis | None:
    global _redis_client
    if not settings.REDIS_URL:
        return None
    if _redis_client is None:
        _redis_client = redis_async.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=0.5,
            socket_timeout=0.5,
        )
    return _redis_client


async def close_redis() -> None:
    """Close the shared Redis client cleanly on application shutdown."""
    global _redis_client
    if _redis_client is not None:
        try:
            await _redis_client.aclose()
        except Exception:
            pass
        _redis_client = None


def _user_version_key(user_id: int) -> str:
    return f"financeos:user_ver:{user_id}"


async def get_user_cache_version(user_id: int) -> int:
    """Read the user's current cache epoch version (defaults to 0 so first INCR -> 1)."""
    client = _get_redis()
    if client is None:
        return 0
    try:
        raw = await client.get(_user_version_key(user_id))
        return int(raw) if raw is not None else 0
    except Exception as exc:
        logger.warning("Redis cache version read failed (degrading cleanly): %s", exc)
        return 0


async def bump_user_cache_version(user_id: int) -> int | None:
    """O(1) invalidation of all cached AI answers for `user_id` on any mutation."""
    client = _get_redis()
    if client is None:
        return None
    try:
        new_ver = await client.incr(_user_version_key(user_id))
        logger.info("Bumped AI cache version | user_id=%s new_version=%s", user_id, new_ver)
        return int(new_ver)
    except Exception as exc:
        logger.warning("Redis cache version bump failed (continuing cleanly): %s", exc)
        return None


def _normalize_messages(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    return [
        {
            "role": m.get("role", "user").strip().lower(),
            "content": " ".join(m.get("content", "").split()).strip(),
        }
        for m in messages
    ]


def build_ai_cache_key(
    user_id: int,
    version: int,
    locale: str,
    messages: list[dict[str, str]],
) -> str:
    normalized = json.dumps(_normalize_messages(messages), ensure_ascii=False, separators=(",", ":"))
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:24]
    return f"financeos:ai_cache:u{user_id}:v{version}:l{locale}:{digest}"


async def get_cached_ai_response(
    user_id: int,
    locale: str,
    messages: list[dict[str, str]],
) -> dict[str, Any] | None:
    """Fetch a cached AI answer for this user/version/prompt tuple, or None on miss/error."""
    client = _get_redis()
    if client is None:
        return None
    try:
        version = await get_user_cache_version(user_id)
        key = build_ai_cache_key(user_id, version, locale, messages)
        raw = await client.get(key)
        if not raw:
            return None
        parsed = json.loads(raw)
        if isinstance(parsed, dict) and isinstance(parsed.get("text"), str):
            return parsed
        return None
    except Exception as exc:
        logger.warning("Redis AI cache get failed (falling through to LLM): %s", exc)
        return None


async def set_cached_ai_response(
    user_id: int,
    locale: str,
    messages: list[dict[str, str]],
    payload: dict[str, Any],
    ttl_seconds: int | None = None,
) -> None:
    """Persist an AI answer under the user's current version key with TTL."""
    client = _get_redis()
    if client is None:
        return
    try:
        version = await get_user_cache_version(user_id)
        key = build_ai_cache_key(user_id, version, locale, messages)
        ttl = ttl_seconds if ttl_seconds is not None else settings.AI_CACHE_TTL_SECONDS
        await client.set(key, json.dumps(payload), ex=max(1, ttl))
    except Exception as exc:
        logger.warning("Redis AI cache set failed (continuing cleanly): %s", exc)


async def check_redis_rate_limit(
    client_key: str,
    path: str,
    max_requests: int,
    window_seconds: int,
) -> bool | None:
    """
    Fixed-window distributed rate limit in Redis.
    Returns True if allowed, False if exceeded, or None if Redis is unavailable.
    """
    client = _get_redis()
    if client is None:
        return None
    try:
        window_bucket = int(time() // window_seconds)
        key_hash = hashlib.sha256(f"{client_key}:{path}".encode("utf-8")).hexdigest()[:20]
        rl_key = f"financeos:rl:{key_hash}:{window_bucket}"
        count = await client.incr(rl_key)
        if count == 1:
            await client.expire(rl_key, window_seconds + 5)
        return count <= max_requests
    except Exception as exc:
        logger.warning("Redis rate limiter failed (falling back to in-memory): %s", exc)
        return None


async def ping_redis() -> tuple[bool, float | None]:
    """Check Redis connectivity and measure ping latency in milliseconds."""
    client = _get_redis()
    if client is None:
        return (False, None)
    start = perf_counter()
    try:
        pong = await client.ping()
        latency_ms = round((perf_counter() - start) * 1000, 2)
        return (bool(pong), latency_ms if pong else None)
    except Exception as exc:
        logger.warning("Redis health ping failed: %s", exc)
        return (False, None)
