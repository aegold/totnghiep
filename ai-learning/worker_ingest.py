"""Decoupled PDF ingestion worker (DDIA Phase 4).

Runs document parsing, chunking, embedding and Vector Store indexing outside
the FastAPI SSE web process so heavy PDF ingestion never degrades chat tail
latency.

Usage:
    python worker_ingest.py --once          # index once and exit
    python worker_ingest.py --watch 30      # poll materials manifest every 30s
"""

from __future__ import annotations

import argparse
import logging
import time

from services.config import Settings, get_settings
from services.rag_service import RagService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(name)s  %(message)s",
)
logger = logging.getLogger("ai-ingestion-worker")


def run_once(settings: Settings | None = None) -> int:
    rag = RagService(settings=settings or get_settings())
    chunks = rag.ensure_indexed()
    logger.info("Ingestion worker synchronized %d chunks", chunks)
    return chunks


def main() -> None:
    parser = argparse.ArgumentParser(description="Decoupled PDF ingestion worker")
    parser.add_argument(
        "--watch",
        type=float,
        default=0.0,
        help="Polling interval in seconds (0 = run once and exit)",
    )
    args = parser.parse_args()

    if args.watch <= 0:
        run_once()
        return

    logger.info("Starting ingestion worker watch loop (interval=%.1fs)", args.watch)
    while True:
        try:
            run_once()
        except Exception as exc:  # pragma: no cover
            logger.exception("Ingestion worker iteration failed: %s", exc)
        time.sleep(args.watch)


if __name__ == "__main__":  # pragma: no cover
    main()
