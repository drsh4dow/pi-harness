# How runbook-check reads SQL, and where it misreads

The runbook reference for a `sql-column` problem you think is wrong. Read it before you rewrite the query or argue the problem in the review request.

`runbook-check` is a regex reader, not a parser. It reads a file only when every comment is a `--` comment and no line holds a psql `\` command: a `/* … */` comment and a command such as `\set` or `\gset` each fail on their line. Write each comment as `-- <text>`, and pass values with `psql -v` in the bash block. It judges a statement only when it starts with `select`, `with`, `insert`, `update`, `delete` or `merge`, or with a statement that prints no rows: `begin`, `start`, `commit`, `end`, `rollback`, `savepoint`, `release`, `set`, `reset`, `lock`, `create`, `alter`, `drop`, `truncate`, `grant`, `revoke`, `comment`, `analyze` or `vacuum`. Any other statement fails as printing rows runbook-check cannot judge, such as `table`, `values`, `copy`, `do`, `call`, `execute`, `explain`, `fetch` or `show`, and so does a `values` list that no `insert` before it at the top level takes in. Print its columns through a select list.

It blanks `--` comments and the contents of string literals, splits each select and `returning` list at its top-level commas, and judges every name in each item. It reads these correctly: string literals, `::type` casts, `at time zone` and `with time zone`, a case's `when … then` condition (tested, not printed), output aliases (`note as note` still prints note), `left()` and `right()` of an id, `distinct on (…) *`, a subquery in FROM or after a comma, a CTE, a subquery inside a printed list, and an expression an idiom matches. [`scripts/runbook-check.test.ts`](../scripts/runbook-check.test.ts) holds a passing and a leaking query for each.

## Known limits that fail closed

`runbook-check` reports a column that does not print. Rewrite the query, or name the limit in the review request:

- `count(*) filter (where <column> …)`, a window's `over (partition by … order by …)`, an aggregate's `order by` inside its call, and the columns of `distinct on (…)`.
- The FROM and WHERE of a subquery inside the printed list, which are its tables and join columns.
- A subquery's or CTE's list is judged as printed even when the outer list hashes it. Hash inside the subquery (`md5(to_jsonb(i)::text)`), not around it.
- A column qualified by a subquery's, a CTE's or a function's alias (`s.decided_at`) is judged against every table the statement reads. An unqualified outer name that a subquery's list defines (`select h from (select md5(note) h …)`) is fine, since the subquery's list is judged.
- `cast(x as <type>)` and `::character varying` read right in a probe, but no test holds a claim for them.

## Known limits that fail open

A leak passes:

- SQL that is not in a `.sql` file and that no bash-block line naming `psql` runs, such as SQL inside a `.py` or `.sh` helper, another client, or psql run through a variable (`$PSQL -c …`). A bash-block line naming `psql` fails unless it runs `-f <file>.sql` with no `-c`, heredoc or stdin. Keep every read in a `.sql` file.
- A case `when` condition prints one bit per branch: `case when note like '%x%' then 1 end`.
- `left(<id>, n)` and `right(<id>, n)` take any `n`. Keep it to 8 or fewer.
- `allow` and `json_allow` trust the value sets they cite. A writer outside those sources is unchecked.
