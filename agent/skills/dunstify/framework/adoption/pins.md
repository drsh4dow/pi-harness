# Pins

Use [behavior pins](../SPECIFICATION.md#adoption-mechanisms) to detect changes in values a program stores, sends or prints. [`scripts/pin.ts`](../scripts/pin.ts) uses Bun to run scenarios against programs in any language. A pin covers only the observed steps. Include error paths and previously stored data as well as successful requests.

Scenarios execute shell commands with your environment. Review them before running, use isolated test data, and keep secrets out of both the commands and the recorded outputs.

## The two commands

Run both from the repo's root. The scenario's path, each relative path in it, and each `serve` and `run` command resolve from there.

- `bun /path/to/dunst/scripts/pin.ts record pins/links.scenario` runs the scenario and writes `pins/links.pin`. Run it before your first edit.
- `bun /path/to/dunst/scripts/pin.ts compare pins/links.scenario` runs the scenario again and exits 0 when the output matches the pin. On any differing byte it exits 1 and prints the first differing line of the pin, its column and its step. Find what changed the program's output and restore the recorded value. Run `record` again only for a change the user approved.

A scenario file's name ends in `.scenario`, and its pin takes the same name with `.pin`. Run `compare` immediately on unchanged code to catch nondeterminism. Commit each scenario with its generated pin and rerun `compare` after the changes are combined. Reserve `pins/` for migration artifacts: the kits' [budget cleanup](gates.md#the-baseline) deletes the entire directory.

## The scenario

Use one line per setting or step. Settings apply to the entire scenario; steps run in order. Empty lines are skipped. An invalid line fails the run with its file and line number.

| Line                             | What it does                                                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env NAME=value`                 | sets a variable for the serve command and each `run` step                                                                                          |
| `serve <url> <command>`          | starts the program once as `exec <command>`, polls `<url>` for a response (10-second startup deadline), then stops it after the steps. At most one |
| `header <name>`                  | a response header that each `http` step pins, or pins as `absent`                                                                                  |
| `mask <regex>`                   | turns each match in a pinned value into `{masked}`                                                                                                 |
| `http <METHOD> </path> [<body>]` | sends a request to the serve URL, and pins its status, the `header` names and its body                                                             |
| `run <command>`                  | runs the command with `sh -c`, and pins its exit code and stdout. Its stderr goes to the terminal, unpinned                                        |
| `read <path>`                    | pins the file's bytes, or `missing`                                                                                                                |

A scenario needs at least one step, and an `http` step needs a `serve` line. Pin a value the program keeps elsewhere, such as in a database, with a `run` step that prints it, such as `run sqlite3 "{dir}/app.db" 'select * from links order by id'`.

`{dir}` in an `env`, `serve`, `http`, `run` or `read` line becomes a fresh empty folder for each run, and `{port}` a free port. Point every file the program writes into `{dir}`. The tool removes the folder afterward. A value that is not UTF-8 stops the run. Example for a service that accepts a text request body containing JSON:

```text
env PORT={port}
env LINKS_FILE={dir}/links.json
serve http://localhost:{port} ./bin/links-server
header content-type
mask [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
http POST /links {"url":"http://localhost:{port}/health"}
http GET /links
run ./bin/links export
read {dir}/links.json
```

## Masks

The tool writes `{dir}` and `{port}` back into each pinned value, and normalizes nothing else. A `mask` line covers each other value that changes between two runs of unchanged code. Mask only generated ids and clock times, since a masked byte is a byte `compare` never checks.

Each mask is a JavaScript regular expression. The combined expression runs with the `gu` flags. The tool joins every mask into one pattern and replaces each match after it writes `{dir}` and `{port}` back. Masks apply to header values, bodies, stdout and file bytes, and never to a status or an exit code.

## The pin

The pin holds `step <n>: <scenario line>` for each step, then that step's `status`, `header`, `body`, `exit`, `stdout`, `bytes` or `missing` lines, each pinned value one JSON string. The line and column that `compare` prints count in this file.
