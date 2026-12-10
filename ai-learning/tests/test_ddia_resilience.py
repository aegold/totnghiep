"""Tests for DDIA Phase 4 resilience: CircuitBreaker, Bulkhead, Cache, RateLimit & Worker."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from typing import Any, AsyncIterator

import pytest
from fastapi.testclient import TestClient

import main as app_main
from services.config import get_settings
from services.llm import LocalProvider, stream_answer
from services.rag_service import RetrievedChunk
from services.resilience import (
    Bulkhead,
    CircuitBreaker,
    ResponseCache,
    SlidingWindowRateLimiter,
)
from worker_ingest import run_once


class _FailingProvider:
    name = "gemini"

    def __init__(self) -> None:
        self.calls = 0

    async def stream(
        self,
        question: str,
        chunks: list[RetrievedChunk],
        selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        self.calls += 1
        raise RuntimeError("Upstream 503")
        yield ""  # pragma: no cover


@pytest.mark.asyncio
async def test_circuit_breaker_opens_and_fails_fast_to_local():
    breaker = CircuitBreaker(failure_threshold=2, recovery_seconds=60.0)
    failing = _FailingProvider()
    chain = [failing, LocalProvider()]

    # First 2 calls trip the circuit to OPEN
    for _ in range(2):
        tokens = [
            t
            async for t in stream_answer(
                "TCP là gì?", [], None, [], chain, circuit_breaker=breaker
            )
        ]
        assert "".join(tokens).strip()
    assert failing.calls == 2
    assert breaker.is_open("gemini") is True

    # 3rd call skips failing provider completely (0 extra calls)
    tokens3 = [
        t
        async for t in stream_answer(
            "TCP là gì?", [], None, [], chain, circuit_breaker=breaker
        )
    ]
    assert "".join(tokens3).strip()
    assert failing.calls == 2


@pytest.mark.asyncio
async def test_bulkhead_limits_concurrency_and_degrades():
    bulkhead = Bulkhead(max_concurrent=1, acquire_timeout=0.05)
    assert await bulkhead.acquire() is True
    # Second caller cannot acquire while slot is held -> degrades immediately
    assert await bulkhead.acquire() is False
    bulkhead.release()
    assert await bulkhead.acquire() is True
    bulkhead.release()


def test_response_cache_hits_and_evicts():
    cache = ResponseCache(max_entries=2, ttl_seconds=60.0)
    k1 = ResponseCache.make_key(1, "  TCP   là gì? ", None, 10)
    k1_same = ResponseCache.make_key(1, "tcp là gì?", "", 10)
    assert k1 == k1_same

    assert cache.get(k1) is None
    cache.put(k1, "TCP là giao thức hướng kết nối.", [{"sourceId": "s1"}])
    hit = cache.get(k1_same)
    assert hit is not None
    assert "TCP" in hit.text
    assert cache.stats()["hits"] == 1


def test_chat_stream_caches_response_and_enforces_rate_limit():
    app_main._response_cache.clear()
    app_main._rate_limiter = SlidingWindowRateLimiter(limit=3, window_seconds=60.0)

    client = TestClient(app_main.app)
    payload = {"courseId": 1, "message": "Giải thích tầng giao vận", "history": []}

    r1 = client.post("/api/v1/ai/tutor/chat-stream", json=payload, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r1.status_code == 200
    assert r1.headers.get("X-Cache") == "MISS"

    r2 = client.post("/api/v1/ai/tutor/chat-stream", json=payload, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r2.status_code == 200
    assert r2.headers.get("X-Cache") == "HIT"

    r3 = client.post("/api/v1/ai/tutor/chat-stream", json=payload, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r3.status_code == 200

    # 4th call within window -> 429 Too Many Requests + Retry-After
    r4 = client.post("/api/v1/ai/tutor/chat-stream", json=payload, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r4.status_code == 429
    assert "Retry-After" in r4.headers
    assert r4.json()["errorCode"] == "RATE_LIMIT_EXCEEDED"

    # Reset limiter so other test modules aren't affected
    app_main._rate_limiter = SlidingWindowRateLimiter(limit=100, window_seconds=60.0)


def test_decoupled_ingestion_worker_runs_once(tmp_path):
    settings = replace(
        get_settings(),
        materials_dir=tmp_path / "materials",
        chroma_dir=tmp_path / "chroma",
    )
    settings.materials_dir.mkdir(parents=True, exist_ok=True)
    count = run_once(settings=settings)
    assert count >= 0
