import asyncio
from typing import TYPE_CHECKING, Protocol

from app.client import db
from app.client.tallies import add_tally

if TYPE_CHECKING:
    from pathlib import Path

    import pytest


class _Counter(Protocol):
    def __call__(self, name: str, /) -> int: ...


async def _record(counter: _Counter, name: str) -> int:
    async with asyncio.TaskGroup() as group:
        vote = group.create_task(asyncio.to_thread(counter, name))
    return vote.result()


def test_public_database_operations() -> None:
    assert set(db.__all__) == {"query"}


def test_tallies_share_one_count(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.chdir(tmp_path)
    first = asyncio.run(_record(add_tally, "red apples"))
    assert (first, db.query("red apples")) == (1, 2)
