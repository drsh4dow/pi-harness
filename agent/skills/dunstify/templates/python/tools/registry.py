import subprocess
import sys
from pathlib import Path

REGISTRY = Path("src/app/registry.py")
FEATURES = Path("src/app/features")
RESERVED_FILE = "_command.py"
ENTRY = "command"
REGISTRY_NAME = "COMMANDS"
WRITE_STEP = "uv run python tools/registry.py"
RUFF_FORMAT = (sys.executable, "-m", "ruff", "format", "--stdin-filename")


def features() -> list[str]:
    reserved = FEATURES.glob(f"*/{RESERVED_FILE}")
    return sorted(path.parent.name for path in reserved)


def render(names: list[str]) -> str:
    if not names:
        return f"{REGISTRY_NAME} = ()\n"
    imports = f"from app.features import {', '.join(names)}\n"
    entries = "".join(f"{name}.{ENTRY}," for name in names)
    return f"{imports}\n{REGISTRY_NAME} = ({entries})\n"


def formatted(text: str) -> str:
    command = [*RUFF_FORMAT, str(REGISTRY), "-"]
    done = subprocess.run(
        command,
        input=text,
        capture_output=True,
        text=True,
        check=True,
    )
    return done.stdout


def main(arguments: list[str]) -> int:
    expected = formatted(render(features()))
    if "--check" not in arguments:
        _ = REGISTRY.write_text(expected)
        return 0
    if REGISTRY.exists() and REGISTRY.read_text() == expected:
        return 0
    problem = (
        f"{REGISTRY} differs from the reserved files {FEATURES}/*/{RESERVED_FILE}."
    )
    fix = f"Add or remove a feature's {RESERVED_FILE}, then run {WRITE_STEP}."
    _ = sys.stderr.write(f"{problem} {fix} Never edit {REGISTRY} by hand.\n")
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
