"""Phase 6 Part B: Real PostgreSQL 16 + pgvector + EXPLAIN (ANALYZE, BUFFERS) Benchmark."""

import argparse
import asyncio
from datetime import datetime, timedelta, timezone
import random
import re

import asyncpg

DATABASE_DSN = "postgresql://postgres:postgres@127.0.0.1:5432/finance_os"

SAMPLE_MERCHANTS = [
    ("Blue Bottle Coffee", "Dining", -1500.00),
    ("Supermarket", "Shopping", -18500.00),
    ("City Pharmacy", "Health", -6200.00),
    ("Uber Trip", "Transport", -3400.00),
    ("Netflix", "Entertainment", -6500.00),
    ("Monthly Rent", "Housing", -150000.00),
    ("Payroll Deposit", "Income", 420000.00),
]

BENCHMARK_QUERY = """
SELECT id, merchant, category, amount, transaction_date
FROM benchmark_transactions
WHERE user_id = 7
  AND transaction_date >= NOW() - INTERVAL '30 days'
ORDER BY transaction_date DESC
LIMIT 25;
"""


def _extract_exec_time_ms(plan_lines: list[str]) -> float | None:
    for line in plan_lines:
        match = re.search(r"Execution Time:\s*([0-9.]+)\s*ms", line)
        if match:
            return float(match.group(1))
    return None


def _extract_scan_type(plan_lines: list[str]) -> str:
    for line in plan_lines:
        if "Index Scan" in line or "Index Only Scan" in line or "Bitmap Heap Scan" in line:
            return line.strip()
        if "Seq Scan" in line:
            return line.strip()
    return plan_lines[0].strip() if plan_lines else "Unknown"


def _extract_buffers(plan_lines: list[str]) -> str:
    for line in plan_lines:
        if "Buffers:" in line:
            return line.strip()
    return "Buffers: N/A"


async def run_benchmark(*, keep_table: bool = False) -> None:
    conn = await asyncpg.connect(DATABASE_DSN)
    try:
        await conn.execute("CREATE EXTENSION IF NOT EXISTS vector;")
        pgvector_version = await conn.fetchval(
            "SELECT extversion FROM pg_extension WHERE extname = 'vector';"
        )
        pg_version = await conn.fetchval("SHOW server_version;")
        print(f"PostgreSQL server_version: {pg_version}")
        print(f"pgvector extension version: {pgvector_version}")

        await conn.execute("DROP TABLE IF EXISTS benchmark_transactions;")
        await conn.execute(
            """
            CREATE TABLE benchmark_transactions (
                id SERIAL PRIMARY KEY,
                user_id INT NOT NULL,
                merchant VARCHAR(150) NOT NULL,
                category VARCHAR(80) NOT NULL,
                amount NUMERIC(12, 2) NOT NULL,
                transaction_date TIMESTAMPTZ NOT NULL
            );
            """
        )

        rng = random.Random(42)
        now = datetime.now(timezone.utc)
        rows = []
        for user_id in range(1, 51):
            for _ in range(300):
                merchant, category, base_amount = rng.choice(SAMPLE_MERCHANTS)
                jitter = rng.uniform(0.7, 1.4)
                amount = round(base_amount * jitter, 2)
                tx_date = now - timedelta(
                    days=rng.randint(0, 364),
                    hours=rng.randint(0, 23),
                    minutes=rng.randint(0, 59),
                )
                rows.append((user_id, merchant, category, amount, tx_date))

        await conn.copy_records_to_table(
            "benchmark_transactions",
            records=rows,
            columns=["user_id", "merchant", "category", "amount", "transaction_date"],
        )
        await conn.execute("ANALYZE benchmark_transactions;")
        row_count = await conn.fetchval("SELECT COUNT(*) FROM benchmark_transactions;")
        print(f"Seeded benchmark_transactions with {row_count:,} rows (50 users x 300 rows).\n")

        # Warm the query once so page cache effects are consistent, or run EXPLAIN ANALYZE directly:
        before_records = await conn.fetch(f"EXPLAIN (ANALYZE, BUFFERS) {BENCHMARK_QUERY}")
        before_lines = [r[0] for r in before_records]
        print("=== BEFORE INDEX: EXPLAIN (ANALYZE, BUFFERS) ===")
        for line in before_lines:
            print(line)

        await conn.execute(
            """
            CREATE INDEX idx_bench_tx_user_date
            ON benchmark_transactions (user_id, transaction_date DESC);
            """
        )
        await conn.execute("ANALYZE benchmark_transactions;")

        after_records = await conn.fetch(f"EXPLAIN (ANALYZE, BUFFERS) {BENCHMARK_QUERY}")
        after_lines = [r[0] for r in after_records]
        print("\n=== AFTER COMPOSITE INDEX (user_id, transaction_date DESC) ===")
        for line in after_lines:
            print(line)

        before_ms = _extract_exec_time_ms(before_lines)
        after_ms = _extract_exec_time_ms(after_lines)
        print("\n=== SUMMARY: BEFORE vs AFTER ===")
        print(f"Before scan    : {_extract_scan_type(before_lines)}")
        print(f"Before buffers : {_extract_buffers(before_lines)}")
        print(f"Before time    : {before_ms} ms")
        print(f"After scan     : {_extract_scan_type(after_lines)}")
        print(f"After buffers  : {_extract_buffers(after_lines)}")
        print(f"After time     : {after_ms} ms")
        if before_ms is not None and after_ms and after_ms > 0:
            print(f"Speedup        : {before_ms / after_ms:.1f}x faster")
    finally:
        if not keep_table:
            await conn.execute("DROP TABLE IF EXISTS benchmark_transactions;")
        await conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Postgres EXPLAIN ANALYZE before/after index.")
    parser.add_argument("--keep", action="store_true", help="Keep benchmark_transactions table after run.")
    args = parser.parse_args()
    asyncio.run(run_benchmark(keep_table=args.keep))


if __name__ == "__main__":
    main()
