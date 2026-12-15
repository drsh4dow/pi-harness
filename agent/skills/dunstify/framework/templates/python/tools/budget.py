import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from configparser import ConfigParser
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path

BUDGET = Path("budget.txt")
TYPES_BASELINE = Path(".basedpyright/baseline.json")
CONTRACTS = Path(".importlinter")
LIMITS = Path("size-limits.txt")
MAKEFILE = Path("Makefile")
PINS = Path("pins")
SOURCE_ROOT = "src"
STEP = "uv run python tools/budget.py"
BIN = Path(sys.executable).parent
FILE_CAP = 5000
FOLDER_CAP = 20
BOUNDARY_ROUNDS = 20
EMPTY_TYPES_BASELINE = '{"files":{}}'
IGNORES = "ignore_imports"
RAW_STEPS = "".join(
    f"\t{step}\n"
    for step in (
        "uv run ast-grep scan --rule rules/no-comments.yml src tests tools",
        "uv run ruff check .",
        "uv run lint-imports",
        "uv run vulture src --min-confidence 100",
        "uv run basedpyright",
    )
)
BUDGET_STEPS = f"\t{STEP}\n"
LINT_LINE = re.compile(r"^(?P<file>[^:]+):\d+:\d+: (?P<rule>[^\s:]+):? ")
SCAN_LINE = re.compile(r"^(?P<file>[^:]+):\d+:\d+: \w+\[(?P<rule>[^\]]+)\]: ")
DEAD_LINE = re.compile(r"^(?P<file>[^:]+):\d+: .* \(100% confidence\)$")
MEASURE_LINE = re.compile(
    r"^(?P<path>\S+) "
    + r"(?:holds (?P<entries>\d+) entries|is (?P<tokens>\d+) tokens)(?P<over>, over)?",
)
BUDGET_LINE = re.compile(r"^(?P<key>.+) (?P<count>\d+)$")
IMPORT_LINK = re.compile(r"(?P<link>\S+ -> \S+) \(l\.")


@dataclass(frozen=True)
class Run:
    code: int
    output: str


@dataclass(frozen=True)
class Measure:
    path: str
    count: int
    cap: int
    line: str
    over: bool


@dataclass(frozen=True)
class Drift:
    rises: tuple[str, ...]
    falls: tuple[str, ...]


@dataclass(frozen=True)
class Audit:
    counts: Counter[str]
    links: frozenset[tuple[str, str]]
    measures: tuple[Measure, ...]
    drift: Drift


def program(name: str) -> str:
    found = shutil.which(name)
    if found is None:
        message = f"{name} is not on PATH"
        raise FileNotFoundError(message)
    return found


def run(command: list[str]) -> Run:
    env = os.environ.copy()
    _ = env.pop("FORCE_COLOR", None)
    done = subprocess.run(
        command,
        capture_output=True,
        text=True,
        check=False,
        env=env,
    )
    return Run(code=done.returncode, output=f"{done.stdout}{done.stderr}")


def tool(name: str, *arguments: str) -> Run:
    return run([str(BIN / name), *arguments])


def read(path: Path) -> str:
    return path.read_text() if path.exists() else ""


def keys(pattern: re.Pattern[str], output: str, rule: str | None = None) -> list[str]:
    found = (pattern.match(line) for line in output.splitlines())
    return [f"{match['file']} {rule or match['rule']}" for match in found if match]


def counted() -> Counter[str]:
    lint = tool("ruff", "check", "--output-format", "concise", "--exit-zero", ".")
    scan = tool(
        "ast-grep",
        "scan",
        "--rule",
        "rules/no-comments.yml",
        "--report-style",
        "short",
        "src",
        "tests",
        "tools",
    )
    dead = tool("vulture", SOURCE_ROOT, "--min-confidence", "100")
    return Counter(
        [
            *keys(LINT_LINE, lint.output),
            *keys(SCAN_LINE, scan.output),
            *keys(DEAD_LINE, dead.output, "vulture"),
        ],
    )


def committed() -> Counter[str]:
    found = (BUDGET_LINE.match(line) for line in read(BUDGET).splitlines())
    return Counter({match["key"]: int(match["count"]) for match in found if match})


def compare(counts: Counter[str], budget: Counter[str]) -> Drift:
    def describe(key: str) -> str:
        return f"{key}: {counts[key]} found, {BUDGET} allows {budget[key]}."

    every = sorted({*counts, *budget})
    return Drift(
        rises=tuple(describe(key) for key in every if counts[key] > budget[key]),
        falls=tuple(describe(key) for key in every if counts[key] < budget[key]),
    )


def types() -> Drift:
    checked = tool("basedpyright", "--baselinemode=auto")
    diff = run(
        [program("git"), "diff", "--quiet", "--exit-code", "--", str(TYPES_BASELINE)],
    )
    rises = (checked.output.strip(),) if checked.code else ()
    falls = (f"basedpyright lowered {TYPES_BASELINE}.",) if diff.code else ()
    return Drift(rises=rises, falls=falls)


def contracts() -> ConfigParser:
    config = ConfigParser(interpolation=None)
    _ = config.read(CONTRACTS)
    return config


def section_names(config: ConfigParser) -> list[str]:
    return [name for name in config if name != config.default_section]


def ignored(config: ConfigParser) -> frozenset[tuple[str, str]]:
    return frozenset(
        (section, link)
        for section in section_names(config)
        for link in config[section].get(IGNORES, "").splitlines()
        if link
    )


def ini(config: ConfigParser) -> str:
    def entry(key: str, value: str) -> str:
        if value.startswith("\n"):
            return f"{key} =" + value.replace("\n", "\n\t")
        return f"{key} = {value}"

    def block(section: str) -> str:
        entries = (entry(key, value) for key, value in config[section].items())
        return "\n".join([f"[{section}]", *entries])

    return "\n\n".join(block(section) for section in section_names(config)) + "\n"


def with_ignores(
    config: ConfigParser,
    links: frozenset[tuple[str, str]],
) -> ConfigParser:
    updated = ConfigParser(interpolation=None)
    updated.read_string(ini(config))
    for section in section_names(updated):
        own = sorted(link for owner, link in links if owner == section)
        _ = updated.remove_option(section, IGNORES)
        if own:
            updated[section][IGNORES] = "".join(f"\n{link}" for link in own)
    return updated


def broken_links(config: ConfigParser, output: str) -> frozenset[tuple[str, str]]:
    owners = {
        config[section].get("name", ""): section for section in section_names(config)
    }
    owner = ""
    links: set[tuple[str, str]] = set()
    for line, underline in pairwise([*output.splitlines(), ""]):
        if line in owners and underline and set(underline) == {"-"}:
            owner = owners[line]
        link = IMPORT_LINK.search(line)
        if owner and link:
            links.add((owner, link["link"]))
    return frozenset(links)


def boundary_links() -> frozenset[tuple[str, str]]:
    config = contracts()
    found: frozenset[tuple[str, str]] = frozenset()
    with tempfile.TemporaryDirectory() as scratch:
        trial = Path(scratch) / "contracts.ini"
        for _ in range(BOUNDARY_ROUNDS):
            _ = trial.write_text(ini(with_ignores(config, found)))
            checked = tool("lint-imports", "--config", str(trial))
            if not checked.code:
                return found
            more = broken_links(config, checked.output)
            if more <= found:
                raise RuntimeError(checked.output)
            found |= more
    message = (
        f"lint-imports still fails after {BOUNDARY_ROUNDS} rounds of ignore_imports"
    )
    raise RuntimeError(message)


def boundaries(links: frozenset[tuple[str, str]]) -> Drift:
    baseline = ignored(contracts())
    return Drift(
        rises=tuple(
            f"{link} breaks contract {owner}."
            for owner, link in sorted(links - baseline)
        ),
        falls=tuple(
            f"{link} no longer breaks contract {owner}, which ignores it."
            for owner, link in sorted(baseline - links)
        ),
    )


def measured(command: list[str], cap: int) -> list[Measure]:
    found = (MEASURE_LINE.match(line) for line in run(command).output.splitlines())
    return [
        Measure(
            path=match["path"],
            count=int(match["entries"] or match["tokens"]),
            cap=cap,
            line=match[0],
            over=bool(match["over"]),
        )
        for match in found
        if match
    ]


def audit() -> Audit:
    sh = program("sh")
    measures = (
        *measured([sh, "tools/width.sh", str(LIMITS), SOURCE_ROOT], FOLDER_CAP),
        *measured([sh, "tools/file-size.sh", str(LIMITS)], FILE_CAP),
    )
    counts = counted()
    links = boundary_links()
    parts = (
        compare(counts, committed()),
        boundaries(links),
        types(),
        Drift(
            rises=tuple(measure.line for measure in measures if measure.over),
            falls=tuple(measure.line for measure in measures if not measure.over),
        ),
    )
    return Audit(
        counts=counts,
        links=links,
        measures=measures,
        drift=Drift(
            rises=tuple(line for part in parts for line in part.rises),
            falls=tuple(line for part in parts for line in part.falls),
        ),
    )


def report(problems: tuple[str, ...], hint: str) -> bool:
    if problems:
        _ = sys.stderr.write("".join(f"{problem}\n" for problem in (*problems, hint)))
    return bool(problems)


def checked_makefile(expected: str) -> str:
    makefile = MAKEFILE.read_text()
    if f"\n{expected}" not in makefile:
        message = f"Restore the gate block in {MAKEFILE}:\n{expected}"
        raise ValueError(message)
    return makefile


def switch_steps(old: str, new: str) -> None:
    makefile = checked_makefile(old)
    _ = MAKEFILE.write_text(makefile.replace(f"\n{old}", f"\n{new}"))


def limits_after(measures: tuple[Measure, ...]) -> str:
    reported = {measure.path for measure in measures}
    kept = [
        line for line in read(LIMITS).splitlines() if line.split(" ")[0] not in reported
    ]
    baselines = [
        f"{measure.path} {measure.count} baseline"
        for measure in measures
        if measure.count > measure.cap
    ]
    return "".join(f"{line}\n" for line in [*kept, *baselines])


def check() -> int:
    found = audit().drift
    rose = report(found.rises, "Fix each new violation above.")
    fell = report(
        found.falls,
        f"Counts fell below the baseline. Run {STEP} record and commit the lower one.",
    )
    return int(rose or fell)


def record() -> int:
    has_baseline = BUDGET.exists()
    _ = checked_makefile(BUDGET_STEPS if has_baseline else RAW_STEPS)
    found = audit()
    refused = has_baseline and report(
        found.drift.rises,
        f"{STEP} record only lowers the baseline, so it wrote nothing. "
        + "Fix each violation above, then run it again.",
    )
    if refused:
        return 1
    _ = tool("basedpyright", "--writebaseline")
    _ = CONTRACTS.write_text(ini(with_ignores(contracts(), found.links)))
    _ = LIMITS.write_text(limits_after(found.measures))
    if not has_baseline:
        switch_steps(RAW_STEPS, BUDGET_STEPS)
    _ = BUDGET.write_text(
        "".join(f"{key} {count}\n" for key, count in sorted(found.counts.items())),
    )
    return 0


def left() -> list[str]:
    problems = [
        f"{CONTRACTS} ignores {link} in {owner}."
        for owner, link in sorted(ignored(contracts()))
    ]
    problems += [
        line for line in read(LIMITS).splitlines() if line.endswith(" baseline")
    ]
    if "".join(read(TYPES_BASELINE).split()) not in {"", EMPTY_TYPES_BASELINE}:
        problems.append(f"{TYPES_BASELINE} still holds errors.")
    return problems


def finish() -> int:
    _ = checked_makefile(BUDGET_STEPS)
    found = audit()
    remaining = (
        *found.drift.rises,
        *found.drift.falls,
        *(f"{key}: {count} left." for key, count in sorted(found.counts.items())),
        *left(),
    )
    blocked = report(
        remaining,
        f"{STEP} finish needs every count at zero. "
        + f"Fix what is left, run {STEP} record, then finish again.",
    )
    if blocked:
        return 1
    switch_steps(BUDGET_STEPS, RAW_STEPS)
    BUDGET.unlink(missing_ok=True)
    shutil.rmtree(TYPES_BASELINE.parent, ignore_errors=True)
    shutil.rmtree(PINS, ignore_errors=True)
    Path(__file__).unlink()
    return 0


VERBS = {"check": check, "record": record, "finish": finish}


def main(arguments: list[str]) -> int:
    verb = VERBS.get(arguments[0] if arguments else "check")
    if verb is None:
        _ = sys.stderr.write(f"usage: {STEP} [record | finish]\n")
        return 2
    return verb()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
