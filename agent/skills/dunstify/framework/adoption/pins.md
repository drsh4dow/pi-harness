# Pin observable behavior

[Behavior pins](../SPECIFICATION.md#adoption-mechanisms) detect changes in stored, sent or printed output. Bun runs [`scripts/pin.ts`](../scripts/pin.ts) against any language. Only scripted steps count: include failures and previously stored data alongside successes.

**Review scenarios first.** They execute shell commands with your environment. Isolate test data; keep secrets out of commands and output. Reserve `pins/` for migration: [budget cleanup](gates.md#the-baseline) deletes the entire directory.

## The two commands

Set `DUNST` to the absolute path of a Dunst checkout, verified snapshot or installed `dunstify` skill's `framework/`. No kit required.

Write a [scenario](#the-scenario) such as `pins/links.scenario`. From the project root **before editing**:

```sh
bun "$DUNST/scripts/pin.ts" record pins/links.scenario
bun "$DUNST/scripts/pin.ts" compare pins/links.scenario
```

`record` writes `pins/links.pin`, replacing the required `.scenario` suffix with `.pin`. Compare immediately to catch nondeterminism. Commit both files. Rerun `compare` after combining changes.

- **Exit 0:** byte-for-byte match.
- **Exit 1 on a difference:** use the first differing line, column and step in [the pin](#the-pin) to restore behavior. **Record again only for a user-approved change.**

## The scenario

Example service accepting JSON in a text body:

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

One setting or step per line. Empty lines are skipped; syntax errors name file and line. Relative paths (including the scenario), `serve` and `run` resolve from the repository root.

**Settings** apply throughout:

- `env NAME=value` sets a variable for `serve` and every `run`.
- `serve <url> <command>` starts `exec <command>` once, polls for a response (10-second deadline) and stops the program afterward. At most one `serve` line.
- `header <name>` records that response header or `absent` per `http` step.
- `mask <regex>` replaces matches with `{masked}`. See [Masks](#masks).

**Steps** run in order. Include at least one:

- `http <METHOD> </path> [<body>]` requires `serve`. Records status, selected headers and body.
- `run <command>` uses `sh -c`, recording exit code and stdout. Stderr goes to the terminal, unpinned. Database example: `run sqlite3 "{dir}/app.db" 'select * from links order by id'`.
- `read <path>` records file bytes or `missing`.

In `env`, `serve`, `http`, `run` and `read`, `{port}` becomes a free port and `{dir}` a fresh empty directory. Write only to `{dir}`; the tool removes it afterward. Non-UTF-8 output stops the run.

## Masks

By default only `{dir}` and `{port}` are restored in pinned values. If unchanged code still varies, mask only generated IDs and clock times. `compare` skips masked bytes.

After restoring placeholders, the tool applies all masks as one JavaScript regular expression with flags `gu` to header values, bodies, stdout and file bytes, never statuses or exit codes.

## The pin

Each `step <n>: <scenario line>` precedes its `status`, `header`, `body`, `exit`, `stdout`, `bytes` or `missing` lines. Text values are JSON strings. `compare` reports positions in this file.
