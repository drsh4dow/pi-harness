import sys

from app.registry import COMMANDS

USAGE_EXIT = 2


def main(arguments: list[str]) -> int:
    commands = {command.name: command for command in COMMANDS}
    match arguments:
        case [name, *rest] if name in commands:
            _ = sys.stdout.write(f"{commands[name].run(rest)}\n")
            return 0
        case _:
            _ = sys.stderr.write(f"usage: python -m app {{{','.join(commands)}}} ...\n")
            return USAGE_EXIT


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
