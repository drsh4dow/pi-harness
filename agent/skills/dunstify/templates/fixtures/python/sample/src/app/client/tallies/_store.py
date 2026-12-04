from pathlib import Path

_TALLIES = Path("tallies.txt")


def _read() -> dict[str, int]:
    if not _TALLIES.exists():
        return {}
    lines = _TALLIES.read_text().splitlines()
    return {
        name: int(count) for name, _, count in (line.rpartition(" ") for line in lines)
    }


def add_tally(name: str) -> int:
    tallies = _read()
    tallies[name] = tallies.get(name, 0) + 1
    _ = _TALLIES.write_text(
        "".join(f"{key} {count}\n" for key, count in tallies.items()),
    )
    return tallies[name]
