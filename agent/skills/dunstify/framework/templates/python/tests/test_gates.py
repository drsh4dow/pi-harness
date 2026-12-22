import os
import re
import shutil
import subprocess
import sys
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

import pytest

if TYPE_CHECKING:
    from collections.abc import Generator, Mapping

REPO = Path(__file__).resolve().parents[1]
FIXTURES = REPO / "gate_fixtures"
BIN = Path(sys.executable).parent
PLACEHOLDER = "<fill-[a-z-]+>"
BAN = re.compile(r'^"(?P<key>[^"]+)"\.msg = "(?P<message>[^"]+)"$', re.MULTILINE)
NAMING = "is importable past its edge file"
TYPES_TARGET = "src/app/gate_fixture_types.py"
FILE_CAP_BYTES = 20_000
FOLDER_CAP = 20
ENV_WITHOUT_GITHUB_ACTIONS = {
    name: value for name, value in os.environ.items() if name != "GITHUB_ACTIONS"
}


@dataclass(frozen=True)
class Gate:
    name: str
    command: tuple[str, ...]
    messages: tuple[str, ...]
    files: Mapping[str, str] = field(default_factory=dict[str, str])


def program(name: str) -> str:
    found = shutil.which(name)
    assert found, f"{name} is not on PATH"
    return found


def tool(name: str, *arguments: str) -> tuple[str, ...]:
    return (str(BIN / name), *arguments)


def tree(case: str) -> dict[str, str]:
    root = FIXTURES / case
    return {
        str(path.relative_to(root)): path.read_text()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def naming_gate() -> tuple[str, ...]:
    makefile = (REPO / "Makefile").read_text().splitlines()
    line = next(line for line in makefile if NAMING in line)
    return (program("sh"), "-c", line.strip().replace("$$", "$"))


def ban_gate(key: str, message: str) -> Gate:
    fixture = f"gate_fixtures/bans/{key}.py"
    spellings = (REPO / fixture).read_text().splitlines()
    return Gate(
        name=f"the ban on {key} rejects each spelling",
        command=tool(
            "ruff",
            "check",
            "--select",
            "TID251",
            "--output-format",
            "concise",
            fixture,
        ),
        messages=(f"`{key}` is banned: {message}",) * len(spellings),
    )


BANS = tuple(BAN.finditer((REPO / "pyproject.toml").read_text()))

GATES = (
    Gate(
        name="the formatter rejects unformatted code",
        command=tool("ruff", "format", "--check", "gate_fixtures/format.py"),
        messages=("1 file would be reformatted",),
    ),
    Gate(
        name="the ceiling rejects a ruff rule",
        command=tool(
            "ruff",
            "check",
            "--output-format",
            "concise",
            "gate_fixtures/lint.py",
        ),
        messages=("T100",),
    ),
    Gate(
        name="the type checker rejects a type error",
        command=tool("basedpyright", TYPES_TARGET),
        messages=("(reportAssignmentType)",),
        files={TYPES_TARGET: (FIXTURES / "types.py").read_text()},
    ),
    Gate(
        name="boundaries reject an import past an edge file",
        command=tool("lint-imports"),
        messages=(
            "Private modules may only be imported from within their parent package",
        ),
        files=tree("past-edge"),
    ),
    Gate(
        name="boundaries reject a layer importing a layer above it",
        command=tool("lint-imports"),
        messages=("app.primitives is not allowed to import app.features",),
        files=tree("layers"),
    ),
    Gate(
        name="features cannot reach back into the registry",
        command=tool("lint-imports"),
        messages=("app.features is not allowed to import app.registry",),
        files=tree("registry"),
    ),
    Gate(
        name="the naming gate rejects a plain name inside a feature",
        command=naming_gate(),
        messages=(NAMING,),
        files=tree("naming"),
    ),
    *(ban_gate(match["key"], match["message"]) for match in BANS),
    Gate(
        name="the comment check rejects a comment, a docstring and each directive",
        command=tool(
            "ast-grep",
            "scan",
            "--rule",
            "rules/no-comments.yml",
            "gate_fixtures/comments.py",
        ),
        messages=("Delete this comment.",) * 4,
    ),
    Gate(
        name="the dead code gate rejects an unused argument and unreachable code",
        command=tool("vulture", "gate_fixtures/dead.py", "--min-confidence", "100"),
        messages=("(100% confidence)",) * 2,
    ),
    Gate(
        name="the file size gate rejects a file over 5000 tokens",
        command=(
            program("sh"),
            "tools/file-size.sh",
            "size-limits.txt",
            "gate_fixture.txt",
        ),
        messages=("is 5001 tokens, over the cap of 5000. Apply the folder rule",),
        files={"gate_fixture.txt": "x" * (FILE_CAP_BYTES + 1)},
    ),
    Gate(
        name="the width gate rejects a folder over 20 entries",
        command=(program("sh"), "tools/width.sh", "size-limits.txt", "src"),
        messages=("src/gate_fixture holds 21 entries, over 20. Folder rule:",),
        files={
            f"src/gate_fixture/entry_{index}.txt": "" for index in range(FOLDER_CAP + 1)
        },
    ),
    Gate(
        name="the registry check rejects a reserved file missing from the registry",
        command=(sys.executable, "tools/registry.py", "--check"),
        messages=("differs from the reserved files src/app/features/*/_command.py",),
        files=tree("reserved"),
    ),
    Gate(
        name="expiry rejects an exception past its date",
        command=(program("sh"), "tools/expiry.sh", "gate_fixtures/expired-limits.txt"),
        messages=("expired on 2020-01-01",),
    ),
    Gate(
        name="expiry rejects an exception more than 90 days out",
        command=(program("sh"), "tools/expiry.sh", "gate_fixtures/far-limits.txt"),
        messages=("An exception lasts at most 90 days",),
    ),
    Gate(
        name="the markdown gate rejects a stray markdown file",
        command=(program("sh"), "tools/markdown.sh", "markdown-paths.txt"),
        messages=("gate_fixture.md is markdown outside markdown-paths.txt",),
        files={"gate_fixture.md": "# stray\n"},
    ),
    Gate(
        name="the test run rejects a failing test",
        command=tool(
            "pytest",
            "-q",
            "-p",
            "no:cacheprovider",
            "gate_fixtures/test_failing.py",
        ),
        messages=("1 failed",),
    ),
)


@contextmanager
def placed(files: Mapping[str, str]) -> Generator[None]:
    targets = [REPO / name for name in files]
    roots = {
        next(path for path in (*reversed(target.parents), target) if not path.exists())
        for target in targets
    }
    for target, text in zip(targets, files.values(), strict=True):
        target.parent.mkdir(parents=True, exist_ok=True)
        _ = target.write_text(text)
    try:
        yield
    finally:
        for root in roots:
            if root.is_dir():
                shutil.rmtree(root)
            else:
                root.unlink()


@pytest.mark.parametrize("gate", GATES, ids=[gate.name for gate in GATES])
def test_each_gate_fails_on_its_fixture_with_its_message(gate: Gate) -> None:
    with placed(gate.files):
        done = subprocess.run(
            gate.command,
            cwd=REPO,
            env=ENV_WITHOUT_GITHUB_ACTIONS,
            capture_output=True,
            text=True,
            check=False,
        )
    lines = f"{done.stdout}{done.stderr}".splitlines()
    found = {
        message: sum(message in line for line in lines) for message in gate.messages
    }
    expected = {message: gate.messages.count(message) for message in gate.messages}
    assert (done.returncode != 0, found) == (True, expected), "\n".join(lines)


def test_every_placeholder_from_the_kit_is_filled() -> None:
    grep = [program("git"), "grep", "--untracked", "-n", "-o", "-E", PLACEHOLDER]
    found = subprocess.run(grep, cwd=REPO, capture_output=True, text=True, check=False)
    unfilled = [
        f"{line}: replace it with the repo's own value from the layout map"
        for line in found.stdout.splitlines()
    ]
    assert unfilled == []
