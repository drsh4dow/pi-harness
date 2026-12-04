# Pins

A **pin** proves that a change keeps every value the program stores, sends or prints. [`scripts/pin.ts`](../scripts/pin.ts) runs a scenario against the program, records what each step returns, and compares a later run to that record byte for byte. It needs only bun, so it pins a program in any language.

## The two commands

Run both from the repo's root. The scenario's path, each relative path in it, and each `serve` and `run` command resolve from there.

- `bun <this skill>/scripts/pin.ts record pins/links.scenario` runs the scenario and writes `pins/links.pin`. Run it before your first edit.
- `bun <this skill>/scripts/pin.ts compare pins/links.scenario` runs the scenario again and exits 0 when the output matches the pin. On any differing byte it exits 1 and prints the first differing line of the pin, its column and its step. Find what changed the program's output and restore the recorded value. Run `record` again only for a change the user approved.

A scenario file's name ends in `.scenario`, and its pin takes the same name with `.pin`. Keep both in `pins/` at the repo's root. Write no pin by hand. Commit each scenario with its pin, so `compare` reruns on the merged tip. The finish command deletes `pins/` with the baseline.

## The scenario

A scenario holds one line per setting or step, and runs its steps in order. Blank lines are skipped. Any other line fails the run with its file and line number.

| Line                             | What it does                                                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `env NAME=value`                 | sets a variable for the serve command and each `run` step                                                                                |
| `serve <url> <command>`          | starts the program once as `exec <command>`, waits up to 10 seconds until `<url>` answers, and stops it after the last step. At most one |
| `header <name>`                  | a response header that each `http` step pins, or pins as `absent`                                                                        |
| `mask <regex>`                   | turns each match in a pinned value into `{masked}`                                                                                       |
| `http <METHOD> </path> [<body>]` | sends a request to the serve URL, and pins its status, the `header` names and its body                                                   |
| `run <command>`                  | runs the command with `sh -c`, and pins its exit code and stdout. Its stderr goes to the terminal, unpinned                              |
| `read <path>`                    | pins the file's bytes, or `missing`                                                                                                      |

A scenario needs at least one step, and an `http` step needs a `serve` line. Pin a value the program keeps elsewhere, such as in a database, with a `run` step that prints it, such as `run sqlite3 {dir}/app.db 'select * from links'`.

`{dir}` in an `env`, `serve`, `http`, `run` or `read` line becomes a fresh empty folder for each run, and `{port}` a free port. Point every file the program writes into `{dir}`. A value that is not UTF-8 stops the run. A scenario for a links service:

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

Each mask is a JavaScript regular expression, run with the `u` flag. The tool joins every mask into one pattern and replaces each match after it writes `{dir}` and `{port}` back. Masks apply to header values, bodies, stdout and file bytes, and never to a status or an exit code.

## The pin

The pin holds `step <n>: <scenario line>` for each step, then that step's `status`, `header`, `body`, `exit`, `stdout`, `bytes` or `missing` lines, each pinned value one JSON string. The line and column that `compare` prints count in this file.
