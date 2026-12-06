---
name: runbook
description: "Writing or checking a runbook: steps a person or agent runs by hand against production, such as a one-off data fix, that a reviewer passes before anyone runs it."
---

# Runbook

A **runbook** is the procedure someone runs by hand against production, such as a one-off data fix. They run it only at the sha256 a reviewer's PASS names, so each fault the review finds costs a whole review round. Every expected output in it is pasted from the saved log of a real run, so the person who runs it compares against what the command printed, not against what its author remembered. `scripts/runbook-check` is a lint for an honest author's mistakes, run before the review. It reads SQL and Markdown with regular expressions, not a parser, so input it misreads can pass. Its exit 0 is no proof that a read is safe, and the reviewer judges every printed column and every step whatever it says. `scripts/example/runbook.md` is a filled-in runbook that passes it.

## Fill it in

1. Copy [`templates/runbook.md`](templates/runbook.md) into the case folder as `runbook.md`. Keep every `##` heading and add none. Words after a heading's name are free, so `## Setup (every step)` counts as Setup.
2. Write each helper, such as a read's SQL or a script, into the case folder. A read prints only id prefixes, enum words, staff logins, times, hashes, booleans and lengths.
3. Run every command before you write what it prints. A read runs on production, read-only. A write, and each read that follows a write, runs on a local stack, such as a test database or a container seeded like `scripts/example/local-stack.sql`. Run each one as `rec <log> <command>` (Setup defines `rec`) so its log records the command, and keep the logs in `runs/` in the case folder.
4. Paste each expected output from its log into an `expect from=runs/<log>` block, a log other than the one the step's `rec` line writes in production (`runs/1-gate.log`, not `runs/1-gate.prod.log`), since `rec` overwrites its log. Write each value that will differ in production as a placeholder, `<name>` for one value and `…` for elided text. Every other character stays as the log has it. An expected line written from memory or from reading the code is a guess, and the person running the runbook stops at the first line that differs.
5. A write that only production can make has no local run. Cite the log of the same write path run on other data, with Setup's variables pointed at that data so the log records this step's command. Call it a precedent in the step, and name the data it ran on.
6. Paste `sha256sum` of every file in the case folder and its subfolders, `runbook.md` and `runs/` aside, into the Preconditions `sha256` block.
7. Run `scripts/runbook-check --columns <map.json> runbook.md`, which needs Python 3.10 or later. Fix what each problem line names, redo step 6 for each file you changed, and run it again. `scripts/runbook-check --columns <map.json> <file>.sql` checks one SQL file alone. Done when it prints nothing and exits 0. Put that command, its `exit=0` and the runbook's sha256 in the review request.

## Fix what runbook-check prints

Each problem line reads `<file>:<line>: <rule>: <problem>` and names its fix. It cannot tell that a button press in a console or a person's approval is a write, so tag those steps `[write]` yourself. When a `sql-column` problem names a column you think does not print, read [`references/sql-reader.md`](references/sql-reader.md) before you rewrite the query.

## The column map

`sql-column` judges each printed column against the project's column map, the JSON file `--columns` names. Without one it checks nothing, prints `sql-column was not checked` to stderr and still exits 0, so a project whose reads touch personal data passes its map on every run. The map describes one project's schema, so it lives in that project, beside its runbooks. Before you write a project's first map, or when a read prints a column or table the map leaves out, read [`references/column-map.md`](references/column-map.md) for its shape and how to add one.

## What the review still judges

`runbook-check` reads text. Settle these yourself before the review:

- **What a view shows.** The code can filter a row out of a view, such as a queue whose default view leaves paused records out. Read the view's query for each row you expect, or save the page's text from a local run and cite it like any log.
- **Which receipts a write leaves.** Each write path leaves its own rows. An automated write and a button in a console that change the same value can leave different audit rows. Take a write's expected rows from a local run of that write path.
- **What runbook-check misreads.** It lists only the files in the case folder, and judges SQL only in `.sql` files and in bash lines that name `psql`. Keep every file a step runs in the case folder, and run every query as `psql -f <file>.sql`. [`references/sql-reader.md`](references/sql-reader.md) names the SQL it misreads. In Markdown it misses a heading inside a blockquote or a list item, a fence line indented four or more spaces, an HTML comment, a step outside Steps, a repeated section, an empty expect block, expect lines out of the log's order, and expected output or a no-write conclusion written in a table row, in other quotes or in other words.
- **That a log is the run it says.** `rec` records the command, so the reviewer can rerun it.
- **What an expect block leaves out.** `expect-line` checks only that each line of the block is in its log. Compare each block with its whole log, the rows the block leaves out and the log's `exit=` line included.
- **Every write that follows the action without a person.** A press, an approval or a new job sets off writes nobody runs by hand, such as ledger and history rows, a note sent to another system, or values a sync sends again. List each one in "What is written", and read each to a final state in a read step after it. A row still `pending` is not final. Give the read step a branch for each outcome the code can reach, a failed send and a missing result included.
