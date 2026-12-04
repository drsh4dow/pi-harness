from typing import TYPE_CHECKING

from app.client.tallies import add_tally
from app.primitives.command import Command

if TYPE_CHECKING:
    from collections.abc import Sequence


def _run(arguments: Sequence[str]) -> str:
    (name,) = arguments
    return f"{name}: {add_tally(name)}"


command = Command(name="tally", run=_run)
