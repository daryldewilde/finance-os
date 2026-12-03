import asyncio
from functools import partial
import queue
import socket
import sqlite3
import sys
import threading
from pathlib import Path
from types import ModuleType
from urllib.parse import urlparse

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from config import settings

_SQLITE_DB_PATH = (Path(__file__).resolve().parent / "finance_os.db").as_posix()


def _register_stdlib_aiosqlite_shim() -> None:
    if "aiosqlite" in sys.modules:
        return
    try:
        __import__("aiosqlite")
        return
    except ImportError:
        pass

    class _AsyncCursor:
        def __init__(self, conn: "_AsyncConnection", raw_cursor: sqlite3.Cursor) -> None:
            self._conn = conn
            self._cursor = raw_cursor

        @property
        def description(self):
            return self._cursor.description

        @property
        def rowcount(self) -> int:
            return self._cursor.rowcount

        @property
        def lastrowid(self) -> int | None:
            return self._cursor.lastrowid

        async def execute(self, sql: str, parameters=None):
            if parameters is None:
                await self._conn._run(self._cursor.execute, sql)
            else:
                await self._conn._run(self._cursor.execute, sql, parameters)
            return self

        async def executemany(self, sql: str, seq_of_parameters):
            await self._conn._run(self._cursor.executemany, sql, seq_of_parameters)
            return self

        async def fetchall(self):
            return await self._conn._run(self._cursor.fetchall)

        async def fetchone(self):
            return await self._conn._run(self._cursor.fetchone)

        async def fetchmany(self, size: int | None = None):
            if size is None:
                return await self._conn._run(self._cursor.fetchmany)
            return await self._conn._run(self._cursor.fetchmany, size)

        async def close(self) -> None:
            await self._conn._run(self._cursor.close)

    class _AsyncConnection:
        def __init__(self, args: tuple, kwargs: dict) -> None:
            self._args = args
            self._kwargs = dict(kwargs)
            self._kwargs.setdefault("check_same_thread", False)
            self._conn: sqlite3.Connection | None = None
            self._tx: queue.Queue = queue.Queue()
            self._running = True
            self._thread = threading.Thread(target=self._worker, daemon=True)

        def _worker(self) -> None:
            while self._running:
                item = self._tx.get()
                if item is None:
                    break
                future, func = item
                try:
                    result = func()
                except BaseException as exc:
                    future.get_loop().call_soon_threadsafe(future.set_exception, exc)
                else:
                    future.get_loop().call_soon_threadsafe(future.set_result, result)

        def _run(self, func, *args, **kwargs):
            loop = asyncio.get_running_loop()
            future = loop.create_future()
            self._tx.put_nowait((future, partial(func, *args, **kwargs)))
            return future

        def __await__(self):
            async def _connect():
                if not self._thread.is_alive():
                    self._thread.start()
                self._conn = await self._run(sqlite3.connect, *self._args, **self._kwargs)
                return self

            return _connect().__await__()

        @property
        def isolation_level(self) -> str | None:
            return self._conn.isolation_level if self._conn else None

        @isolation_level.setter
        def isolation_level(self, value: str | None) -> None:
            if self._conn is not None:
                self._conn.isolation_level = value

        async def cursor(self) -> _AsyncCursor:
            assert self._conn is not None
            raw = await self._run(self._conn.cursor)
            return _AsyncCursor(self, raw)

        async def execute(self, sql: str, parameters=None) -> _AsyncCursor:
            cur = await self.cursor()
            await cur.execute(sql, parameters)
            return cur

        async def commit(self) -> None:
            assert self._conn is not None
            await self._run(self._conn.commit)

        async def rollback(self) -> None:
            assert self._conn is not None
            await self._run(self._conn.rollback)

        async def create_function(self, *args, **kwargs) -> None:
            assert self._conn is not None
            await self._run(self._conn.create_function, *args, **kwargs)

        async def close(self) -> None:
            if not self._running:
                return
            if self._conn is not None:
                await self._run(self._conn.close)
            self._running = False
            self._tx.put_nowait(None)

        def stop(self) -> None:
            self._running = False
            self._tx.put_nowait(None)

    shim = ModuleType("aiosqlite")
    shim.Connection = _AsyncConnection  # type: ignore[attr-defined]
    shim.connect = lambda *args, **kwargs: _AsyncConnection(args, kwargs)  # type: ignore[attr-defined]
    for attr in (
        "DatabaseError",
        "Error",
        "IntegrityError",
        "NotSupportedError",
        "OperationalError",
        "ProgrammingError",
        "sqlite_version",
        "sqlite_version_info",
    ):
        setattr(shim, attr, getattr(sqlite3, attr))
    sys.modules["aiosqlite"] = shim


def _resolve_database_url(configured_url: str) -> str:
    if configured_url.startswith("sqlite"):
        _register_stdlib_aiosqlite_shim()
        return configured_url

    if settings.ENVIRONMENT == "development":
        parsed = urlparse(configured_url)
        host = parsed.hostname or "localhost"
        port = parsed.port or 5432
        if host in {"localhost", "127.0.0.1"}:
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(0.5)
            try:
                sock.connect((host, port))
            except OSError:
                _register_stdlib_aiosqlite_shim()
                return f"sqlite+aiosqlite:///{_SQLITE_DB_PATH}"
            finally:
                sock.close()

    return configured_url


ACTIVE_DATABASE_URL = _resolve_database_url(settings.DATABASE_URL)

engine = create_async_engine(
    ACTIVE_DATABASE_URL,
    echo=settings.ENVIRONMENT == "development",
    hide_parameters=True,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_async_db():
    async with AsyncSessionLocal() as session:
        yield session
