---
name: runbook
description: "Writing or checking a runbook: steps a person or agent runs by hand against production, such as a one-off data fix, that a reviewer passes before anyone runs it."
---

# Runbook

A **runbook** is the procedure someone runs by hand against production, such as a one-off data fix. They run it only at the sha256 a reviewer's PASS names, so each fault the review finds costs a whole review round. Every expected output in it is pasted from the saved log of a real run, so the person who runs it compares against what the command printed, not against what its author remembered. `scripts/runbook-check` finds the mechanical faults before the review. `scripts/example/runbook.md` is a filled-in runbook that passes it.

## Fill it in

1. Copy the skeleton at the end into the case folder as `runbook.md`. Keep every `##` heading. Words after a heading's name are free, so `## Setup (every step)` counts as Setup.
2. Write each helper, such as a read's SQL or a script, into the case folder. A read prints only id prefixes, enum words, staff logins, times, hashes, booleans and lengths.
3. Run every command before you write what it prints. A read runs on production, read-only. A write, and each read that follows a write, runs on a local stack, such as a test database or a container seeded like `scripts/example/local-stack.sql`. Run each one as `rec <log> <command>` (Setup defines `rec`) so its log records the command, and keep the logs in `runs/` in the case folder.
4. Paste each expected output from its log into an `expect from=runs/<log>` block. Write each value that will differ in production as a placeholder, `<name>` for one value and `…` for elided text. Every other character stays as the log has it. An expected line written from memory or from reading the code is a guess, and the person running the runbook stops at the first line that differs.
5. A write that only production can make has no local run. Cite the log of the same write path run on other data, with Setup's variables pointed at that data so the log records this step's command. Call it a precedent in the step, and name the data it ran on.
6. Paste `sha256sum` of every helper and SQL file into the Preconditions `sha256` block.
7. Run `scripts/runbook-check --columns <map.json> runbook.md`. Fix what each problem line names, redo step 6 for each file you changed, and run it again. `scripts/runbook-check --columns <map.json> <file>.sql` checks one SQL file alone. Done when it prints nothing and exits 0. Put that command, its `exit=0` and the runbook's sha256 in the review request.

## Rules runbook-check enforces

Each problem line reads `<file>:<line>: <rule>: <problem>`, and the last line counts them. Usage errors exit 2.

| Rule              | The runbook                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `section`         | has the seven `##` sections of the skeleton                                                                                                                                                                                                                                                                                                                                                                          |
| `hash`            | lists every helper and SQL file in a `sha256` block under Preconditions, and each file matches its line                                                                                                                                                                                                                                                                                                              |
| `sql-listed`      | lists every `.sql` file that Setup or a step names. `$VAR/x.sql` is `x.sql` beside the runbook, else the path Setup's `VAR=…` lines give                                                                                                                                                                                                                                                                             |
| `sql-column`      | runs SQL that prints a text, JSON or personal-data column only through `length`, `octet_length`, `char_length`, `md5`, `sha256`, `count`, `jsonb_object_keys`, `jsonb_array_length` or an `is null` test, an id only as `left(<id>::text, n)` or `right(<id>::text, n)`, and any other column as it is only when the column map says it prints. A subquery or CTE that feeds the printed list is judged the same way |
| `fence`           | tags every fenced block `bash`, `sha256` or `expect from=<log>`                                                                                                                                                                                                                                                                                                                                                      |
| `expect-source`   | names for each expect block a log that exists and records `$ <command>` for a command in the same step's `bash` block                                                                                                                                                                                                                                                                                                |
| `expect-line`     | has each line of an expect block in its log, placeholders aside                                                                                                                                                                                                                                                                                                                                                      |
| `prose-expect`    | keeps expected output out of a step's prose: no `prints`, `shows` or `Expect` followed by a quoted value. An Else may quote the outcome it handles                                                                                                                                                                                                                                                                   |
| `else`            | gives every step at least one `- Else, <outcome>: <action>` line                                                                                                                                                                                                                                                                                                                                                     |
| `expect-block`    | gives every step at least one `expect from=<log>` block, since a read-back written as a prose list is still prose                                                                                                                                                                                                                                                                                                    |
| `tag`             | ends every step heading with `[read]` or `[write]`. A button press in a console and a person's approval are `[write]`                                                                                                                                                                                                                                                                                                |
| `read-back`       | gives every `[write]` step a line `Read-back: <step id>` naming the step that reads what it wrote                                                                                                                                                                                                                                                                                                                    |
| `nothing-written` | ends every step line that concludes no write happened (`nothing was written`, `wrote nothing`, `did not land`, `nothing reached`) with `(read: <step id>)`, the step whose read shows it. A failure or a catch-all Else proves no absence, so read first, then conclude                                                                                                                                              |

## The column map

`sql-column` judges each printed column against the project's column map, the JSON file `--columns` names. Without one it checks nothing, so a project whose reads touch personal data passes its map on every run. The map describes one project's schema, so it lives in that project, beside its runbooks.

```json
{
	"tables": { "refund_reviews": { "id": "printable", "order_ref": "id", "decided_at": "printable" } },
	"allow": { "refund_reviews.decision": "approved or dismissed, a CHECK on the column" },
	"json_allow": { "feature_switch.configs->>'auto_refund'": "a boolean switch key" },
	"idioms": [
		"\\(\\s*select\\s+string_agg\\(\\s*(\\w+)\\s*->>\\s*'name'\\s*,\\s*'[^']*'\\s*\\)\\s+from\\s+jsonb_array_elements\\(\\s*\\w+\\s*\\.\\s*data\\s*->\\s*'fields'\\s*\\)\\s+\\1\\s*\\)"
	]
}
```

- `tables` names every table a read touches, in lowercase, and the kind of each column that may print. A `printable` column, such as a time, a count, a boolean or a key that points at no person, prints as it is. An `id` column, one that points at a person or an account, prints only as a fragment. A column the map leaves out is unsafe, and a table it leaves out is reported, so a new column fails closed.
- `allow` names each text column that prints as it is, keyed `<table>.<column>`. Its value is the source of the column's closed value set, such as an enum's type or CHECK, or the code that sets a staff login from the signed-in session.
- `json_allow` names each JSON path that prints as it is, keyed `<table>.<column>` followed by the path as the SQL writes it with spaces removed. Its value is the source of the path's value set.
- `idioms` lists Python regular expressions, matched without case against the SQL. Each matches a whole expression that prints only safe parts of an unsafe column, and `sql-column` skips what it matches. The one above prints the names of a JSON array's fields and never their values.

To print one more column as it is, add it to `allow` with the source line that proves its value set, in the same change as the runbook, so the review sees both. `scripts/example/columns.json` is the example's map.

## How runbook-check reads SQL, and where it misreads

It is a regex reader, not a parser. It blanks comments and the contents of string literals, splits each select list at its top-level commas, and judges every name in each item. It reads these correctly: string literals, `::type` casts, `at time zone` and `with time zone`, a case's `when … then` condition (tested, not printed), output aliases (`note as note` still prints note), `left()` and `right()` of an id, `distinct on (…) *`, a subquery in FROM or after a comma, a CTE, a subquery inside a printed list, and an expression an idiom matches. `scripts/runbook-check.test.ts` holds a passing and a leaking query for each.

Known limits. These fail closed, so runbook-check reports a column that does not print. Rewrite the query, or name the limit in the review request:

- `count(*) filter (where <column> …)`, a window's `over (partition by … order by …)`, an aggregate's `order by` inside its call, and the columns of `distinct on (…)`.
- The FROM and WHERE of a subquery inside the printed list, which are its tables and join columns.
- A subquery's or CTE's list is judged as printed even when the outer list hashes it. Hash inside the subquery (`md5(to_jsonb(i)::text)`), not around it.
- A column qualified by a subquery's, a CTE's or a function's alias (`s.decided_at`) is judged against every table the statement reads. An unqualified outer name that a subquery's list defines (`select h from (select md5(note) h …)`) is fine, since the subquery's list is judged.
- `cast(x as <type>)` and `::character varying` read right in a probe, but no test holds a claim for them.

These can fail open, so a leak passes:

- SQL that is not in a `.sql` file the steps run, such as a psql variable holding SQL (`\set q '…'`, then `:q`), or SQL inside a `.py` or `.sh` helper. Keep every read in a `.sql` file.
- A case `when` condition prints one bit per branch: `case when note like '%x%' then 1 end`.
- `left(<id>, n)` and `right(<id>, n)` take any `n`. Keep it to 8 or fewer.
- `allow` and `json_allow` trust the value sets they cite. A writer outside those sources is unchecked.

## What the review still judges

`runbook-check` reads text. Settle these yourself before the review:

- **What a view shows.** The code can filter a row out of a view, such as a queue whose default view leaves paused records out. Read the view's query for each row you expect, or save the page's text from a local run and cite it like any log.
- **Which receipts a write leaves.** Each write path leaves its own rows. An automated write and a button in a console that change the same value can leave different audit rows. Take a write's expected rows from a local run of that write path.
- **That a log is the run it says.** `rec` records the command, so the reviewer can rerun it.
- **Every write that follows the action without a person.** A press, an approval or a new job sets off writes nobody runs by hand, such as ledger and history rows, a note sent to another system, or values a sync sends again. List each one in "What is written", and read each to a final state in a read step after it. A row still `pending` is not final. Give the read step a branch for each outcome the code can reach, a failed send and a missing result included.

## Skeleton

````markdown
# <Case id>: <what the fix does, in one line>

<Who asked, with the source of their word. Who prepared this runbook, when, read-only, on which
commit and build. The evidence files in this folder.>

## What is written, and nothing else

<Each write: the store, the table or action, how many rows, the product writer that makes it, and
the step that runs it. Then: nothing else is written.>

## Setup

```bash
X=<this runbook's folder>
CASE=<case id>
state() { (<open a read-only session the project's way> && psql -X -At -F' | ' -v case=$CASE -f $X/read.sql); }
rec() { local log=$1; shift; { echo "\$ $*"; "$@"; echo "exit=$?"; } 2>&1 | tee "$log"; }
```

<One line per helper: what it opens and what it prints.>

## Preconditions

- A reviewer's PASS names this file's sha256. Else stop.
- `(cd $X && sha256sum read.sql <helpers>)` prints this block. Else stop: a file changed after review.

```sha256
<sha256>  read.sql
```

## Steps

### 1. Gate read [read]

```bash
rec $X/runs/1-gate.prod.log state
```

Expect:

```expect from=runs/1-gate.log
<the log's lines, each value that will differ as <name>>
exit=0
```

- Else, <another outcome>: <what to do>.

### 2. <The write> [write]

```bash
rec $X/runs/2-write.prod.log <command>
```

Expect:

```expect from=runs/2-write.log
<the lines of the local-stack run, or of the precedent>
```

Read-back: 3.

- Else, an error or no output: a failure does not prove that nothing was written. Run step 3 (read: 3) and take its Else.

### 3. Read back [read]

```bash
rec $X/runs/3-readback.prod.log state
```

Expect:

```expect from=runs/3-readback.log
<the lines of the local-stack read after the write>
```

- Else, <the write's old value>: the write did not commit (read: 3). <Rerun step 2, or stop.>

## Undo

<How each write is put back: the writer, the command, and the read that shows it. Or why it
stays, and who decides.>

## Safe to rerun after a crash

| Crash during | State left               | Rerun                                                     |
| ------------ | ------------------------ | --------------------------------------------------------- |
| 1            | nothing, a read          | step 1                                                    |
| 2            | <the write, done or not> | <the read that tells which, and what a second run writes> |
| 3            | the write as it landed   | step 3                                                    |

## Known after this

<What stays wrong or changes later, and who owns it.>
````
