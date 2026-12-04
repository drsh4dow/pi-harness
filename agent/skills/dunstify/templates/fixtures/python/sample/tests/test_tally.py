from typing import TYPE_CHECKING

from app.__main__ import main

if TYPE_CHECKING:
    from pathlib import Path

    import pytest


def test_tally_counts_each_name_apart_across_runs(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.chdir(tmp_path)
    codes = [main(["tally", name]) for name in ["red apples", "pears", "red apples"]]
    printed = capsys.readouterr().out
    assert (codes, printed) == ([0, 0, 0], "red apples: 1\npears: 1\nred apples: 2\n")
