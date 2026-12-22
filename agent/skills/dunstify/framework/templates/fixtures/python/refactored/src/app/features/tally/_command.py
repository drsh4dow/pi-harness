from dataclasses import dataclass
from typing import TYPE_CHECKING

import app.primitives.command
from app.client.tallies import add_tally

if TYPE_CHECKING:
    from collections.abc import Sequence


@dataclass(frozen=True, slots=True)
class _Tally:
    name: str
    count: int


def _render(tally: _Tally) -> str:
    return f"{tally.name}: {tally.count}"


def _increment(arguments: Sequence[str]) -> str:
    (name,) = arguments
    return _render(_Tally(name, add_tally(name)))


command = app.primitives.command.Command(run=_increment, name="tally")
