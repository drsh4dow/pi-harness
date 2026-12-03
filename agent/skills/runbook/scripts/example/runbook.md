# ORD-0000: take `auto_refund` off so held orders wait for a person

The example of the runbook skill, filled in, on synthetic data. Its stack is a local Postgres
(`local-stack.sql`, container `runbook-example`), and every expected output below is pasted from a
run of that exact command on it, recorded by `rec` in `runs/`. A production runbook differs in one
Setup line, named there. `columns.json` is its column map.

## What is written, and nothing else

Step 2 writes one row: `feature_switch` `refunds`, its `configs.auto_refund` from true to false,
with `updated_by` and `updated_at`, through `write.sql`. No other row changes.

## Setup

```bash
X=$HOME/runbooks/ORD-0000
REF=ORD-0000 BY=lead.example
# The local stack starts with docker run -d --rm --name runbook-example -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1::5432 postgres:16-alpine.
# In production this line opens a read-only session the project's way.
export PGHOST=127.0.0.1 PGPORT=$(docker port runbook-example 5432/tcp | cut -d: -f2) PGUSER=postgres PGDATABASE=postgres
# The local stack is seeded once, on the connection above, with psql -f $X/local-stack.sql.
state() { psql -X -At -F' | ' -v ref=$REF -f $X/read.sql; }
flip()  { psql -X -v value=$1 -v by=$BY -f $X/write.sql; }
rec()   { local log=$1; shift; { echo "\$ $*"; "$@"; echo "exit=$?"; } 2>&1 | tee "$log"; }
```

`state` prints enum words, staff logins, times, id prefixes and a note's length. `flip <true|false>`
merges the one key. `rec <log> <command>` runs the command, saves `$ <command>`, its output and
`exit=<n>` to the log, and prints them.

## Preconditions

- A reviewer's PASS names this file's sha256. Else stop.
- `(cd $X && sha256sum columns.json local-stack.sql read.sql write.sql)` prints this block. Else stop: a file changed after review.

```sha256
7b835a9779994ea413033d59e81d92a2de30a99c0bbf44a8124f60977eff09b2  columns.json
33729fdb182667fa49fef1bc690042768e0a36070b7abfdcf615ae229e753b5a  local-stack.sql
ec36080f37e9299a00ba522920bc150988c03f8f4697674af69ea54bf9386f39  read.sql
f2bc2ffb1ffaad3cda44e3f3081200595cb428d4fd31203b5b103ecb4329ec0b  write.sql
```

## Steps

### 1. Gate read [read]

```bash
rec $X/runs/1-gate.prod.log state
```

Expect:

```expect from=runs/1-gate.log
auto_refund | true | ops.alice | <updated_at>
holds | awaiting_stock | 2
holds | fraud_check | 1
review | 5f2c81aa | dismissed | note_len=<n> | ops.bob
exit=0
```

- Else, `auto_refund | false`: someone took the key off already. Go to step 3.
- Else, a `holds` or `review` line differs: a person or a job acted since this runbook was written. Stop and report the output.
- Else, `exit=` is not 0 or no `auto_refund` line: the session failed. Run step 1 again once, then stop and report.

### 2. Take `auto_refund` off [write]

```bash
rec $X/runs/2-write.prod.log flip false
```

Expect:

```expect from=runs/2-write.log
UPDATE 1
exit=0
```

Read-back: 3.

- Else, `UPDATE 0`: no switch row matched. Stop and report.
- Else, an error or no `UPDATE` line: a failure does not prove that nothing was written. Run step 3 (read: 3). `false` means the write committed: go on. `true` means it did not: run step 2 again.

### 3. Read back [read]

```bash
rec $X/runs/3-readback.prod.log state
```

Expect:

```expect from=runs/3-readback.log
auto_refund | false | lead.example | <updated_at>
holds | awaiting_stock | 2
holds | fraud_check | 1
review | 5f2c81aa | dismissed | note_len=<n> | ops.bob
exit=0
```

- Else, `auto_refund | true`: the write did not commit (read: 3). Run step 2 again.
- Else, a `holds` or `review` line differs from step 1: something else changed in between. Report both outputs.

## Undo

Only on the word of whoever asked for the fix. Put the key back, then read it:

```bash
rec $X/runs/undo.prod.log flip true
rec $X/runs/undo-readback.prod.log state
```

Expect:

```expect from=runs/undo-readback.log
auto_refund | true | lead.example | <updated_at>
```

## Safe to rerun after a crash

| Crash during | State left                | Rerun                                                                                       |
| ------------ | ------------------------- | ------------------------------------------------------------------------------------------- |
| 1            | nothing, a read           | step 1                                                                                      |
| 2            | the key `true` or `false` | step 3 tells which. Step 2 writes the same row again (`runs/2-write-rerun.log`: `UPDATE 1`) |
| 3            | the key as set            | step 3                                                                                      |

## Known after this

- While the key is off, every held order waits for a person, so refunds slow down until the key is back on.
- `updated_by` names whoever flipped the key last; the next flip erases it.
