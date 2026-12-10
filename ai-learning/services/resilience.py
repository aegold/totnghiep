"""DDIA Phase 4 resilience & tail-latency primitives for the AI Tutor service.

Provides:
- CircuitBreaker: fails fast to LocalHeuristicStreamer when an external LLM
  provider experiences consecutive errors, avoiding per-request timeout stalls.
- Bulkhead: bounds concurrent in-flight external LLM streams via asyncio.Semaphore.
- ResponseCache: TTL LRU cache for repeated single-turn course questions.
- SlidingWindowRateLimiter: protects the SSE chat endpoint from burst abuse.
"""

from __future__ import annotations

import asyncio
import hashlib
import threading
import time
from collections import OrderedDict, deque
from dataclasses import dataclass
from typing import Any


class CircuitBreaker:
    """Per-provider circuit breaker (CLOSED -> OPEN -> HALF_OPEN)."""

    def __init__(
        self, failure_threshold: int = 3, recovery_seconds: float = 60.0
    ) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_seconds = recovery_seconds
        self._lock = threading.Lock()
        self._failures: dict[str, int] = {}
        self._opened_at: dict[str, float] = {}

    def is_open(self, provider_name: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        with self._lock:
            opened_at = self._opened_at.get(provider_name)
            if opened_at is None:
                return False
            if now - opened_at >= self.recovery_seconds:
                # Half-open probe: allow one attempt through.
                return False
            return True

    def record_success(self, provider_name: str) -> None:
        with self._lock:
            self._failures.pop(provider_name, None)
            self._opened_at.pop(provider_name, None)

    def record_failure(self, provider_name: str, now: float | None = None) -> bool:
        """Record a failure; returns True if the circuit is now OPEN."""
        now = time.monotonic() if now is None else now
        with self._lock:
            count = self._failures.get(provider_name, 0) + 1
            self._failures[provider_name] = count
            if count >= self.failure_threshold:
                self._opened_at[provider_name] = now
                return True
            return False

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()
            self._opened_at.clear()

    def snapshot(self) -> dict[str, str]:
        now = time.monotonic()
        with self._lock:
            out: dict[str, str] = {}
            for name in set(self._failures) | set(self._opened_at):
                opened_at = self._opened_at.get(name)
                if opened_at is None:
                    out[name] = "CLOSED"
                elif now - opened_at >= self.recovery_seconds:
                    out[name] = "HALF_OPEN"
                else:
                    out[name] = "OPEN"
            return out


class Bulkhead:
    """Bounds concurrent external LLM calls to prevent event-loop starvation."""

    def __init__(self, max_concurrent: int = 20, acquire_timeout: float = 2.0) -> None:
        self.max_concurrent = max_concurrent
        self.acquire_timeout = acquire_timeout
        self._sem = asyncio.Semaphore(max_concurrent)

    async def acquire(self) -> bool:
        try:
            await asyncio.wait_for(self._sem.acquire(), timeout=self.acquire_timeout)
            return True
        except asyncio.TimeoutError:
            return False

    def release(self) -> None:
        self._sem.release()


@dataclass(frozen=True)
class CachedAnswer:
    text: str
    citations: list[dict[str, Any]]
    stored_at: float


class ResponseCache:
    """Thread-safe TTL + LRU cache for repeated grounded questions."""

    def __init__(self, max_entries: int = 512, ttl_seconds: float = 6 * 3600) -> None:
        self.max_entries = max_entries
        self.ttl_seconds = ttl_seconds
        self._lock = threading.Lock()
        self._store: OrderedDict[str, CachedAnswer] = OrderedDict()
        self.hits = 0
        self.misses = 0

    @staticmethod
    def make_key(
        course_id: int,
        message: str,
        selected_text: str | None,
        chunk_count: int,
    ) -> str:
        norm_msg = " ".join(message.strip().lower().split())
        norm_sel = " ".join((selected_text or "").strip().lower().split())
        raw = f"{course_id}|{chunk_count}|{norm_msg}|{norm_sel}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(self, key: str, now: float | None = None) -> CachedAnswer | None:
        now = time.monotonic() if now is None else now
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self.misses += 1
                return None
            if now - entry.stored_at > self.ttl_seconds:
                self._store.pop(key, None)
                self.misses += 1
                return None
            self._store.move_to_end(key)
            self.hits += 1
            return entry

    def put(
        self,
        key: str,
        text: str,
        citations: list[dict[str, Any]],
        now: float | None = None,
    ) -> None:
        if not text.strip():
            return
        now = time.monotonic() if now is None else now
        with self._lock:
            self._store[key] = CachedAnswer(text=text, citations=citations, stored_at=now)
            self._store.move_to_end(key)
            while len(self._store) > self.max_entries:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self.hits = 0
            self.misses = 0

    def stats(self) -> dict[str, int]:
        with self._lock:
            return {"size": len(self._store), "hits": self.hits, "misses": self.misses}


class SlidingWindowRateLimiter:
    """Per-client sliding-window limiter for chat-stream burst protection."""

    def __init__(self, limit: int = 30, window_seconds: float = 60.0) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}

    def allow(self, key: str, now: float | None = None) -> tuple[bool, int, int]:
        """Returns (allowed, remaining, retry_after_seconds)."""
        now = time.monotonic() if now is None else now
        cutoff = now - self.window_seconds
        with self._lock:
            dq = self._hits.setdefault(key, deque())
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= self.limit:
                retry = max(1, int(self.window_seconds - (now - dq[0]) + 0.999))
                return False, 0, retry
            dq.append(now)
            return True, max(0, self.limit - len(dq)), 0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
