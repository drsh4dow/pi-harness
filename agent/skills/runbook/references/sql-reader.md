# How runbook-check reads SQL, and where it misreads

The runbook reference for a `sql-column` problem you think is wrong. Read it before you rewrite the query or argue the problem in the review request.

`runbook-check` is a lint for an honest author's mistakes. It reads SQL with regular expressions, not a parser, so a query it misreads can pass. Its exit 0 is no proof that a read is safe, and the reviewer judges every printed column whatever it says.

It reads a file only when every comment is a `--` comment and no line holds a psql `\` command: a `/* … */` comment and a command such as `\set` or `\gset` each fail on their line. Write each comment as `-- <text>`, and pass values with `psql -v` in the bash block. It judges a statement only when it starts with `select`, `with`, `insert`, `update`, `delete` or `merge`, or with a statement that prints no rows: `begin`, `start`, `commit`, `end`, `rollback`, `savepoint`, `release`, `set`, `reset`, `lock`, `create`, `alter`, `drop`, `truncate`, `grant`, `revoke`, `comment`, `analyze` or `vacuum`. Any other statement fails as printing rows runbook-check cannot judge, such as `table`, `values`, `copy`, `do`, `call`, `execute`, `explain`, `fetch` or `show`, and so does a `values` list that no `insert` before it at the top level takes in. Print its columns through a select list.

It blanks `--` comments and the contents of string literals, splits each select and `returning` list at its top-level commas, and judges every name in each item. It reads these correctly: a plain string literal (`'…'`, with `''` for a quote inside it), `::type` casts, `at time zone` and `with time zone`, a case's `when … then` condition (tested, not printed), output aliases (`note as note` still prints note), a column after an operator (`'note=' || note`), a quoted name that spells a keyword (`"end"`), `left()` and `right()` of an id, `distinct on (…)`, which prints none of its columns, `extract(<field> from <column>)`, which prints only its column, a schema-qualified or double-quoted table name (`public.refund_reviews`, `"refund_reviews"`), a table or subquery after a comma in FROM, a CTE, a subquery inside a printed list, and an expression an idiom matches. [`scripts/runbook-check.test.ts`](../scripts/runbook-check.test.ts) holds a passing and a leaking query for each.

## Queries it fails that print nothing unsafe

`runbook-check` reports a column that does not print. Rewrite the query, or name the limit in the review request:

- `count(*) filter (where <column> …)`, a window's `over (partition by … order by …)`, and an aggregate's `order by` inside its call.
- The FROM and WHERE of a subquery inside the printed list, which are its tables and join columns.
- A subquery's or CTE's list is judged as printed even when the outer list hashes it. Hash inside the subquery (`md5(to_jsonb(i)::text)`), not around it.
- A column qualified by a subquery's, a CTE's or a function's alias (`s.decided_at`) is judged against every table the statement reads. An unqualified outer name that a subquery's list defines (`select h from (select md5(note) h …)`) is fine, since the subquery's list is judged.
- `cast(x as <type>)` and `::character varying` read right in a probe, but no test holds a claim for them.

## Queries it passes that print unsafe data

A leak in any of these shapes passes, so keep reads out of them where you can:

- SQL in no `.sql` file it reads: a `.py` or `.sh` helper, another client, psql run through a variable (`$PSQL -c …`), and a `.sql` file under `runs/`. A bash-block line naming `psql` fails unless it runs `-f <file>.sql` with no `-c`, heredoc or stdin, but other psql spellings pass: combined flags (`-Xc`), a shortened long option (`--comm=`), `-f -`, a `-c` on a continued line, and a second `-f` of a file with another extension.
- Text the lexer misreads: a dollar quote (`$$…$$`), an escape string that holds `\'` (`E'it\'s'`), a non-ASCII name, and a double-quoted name that holds `'`, `--`, `(` or a clause word such as `when` or `from`.
- Words it reads as SQL: `is distinct from` ends the list early, and a bare column named like a word it skips, such as `first`, `last` or `filter`, is never judged.
- Scoping: a CTE name or a subquery's column alias anywhere in the statement that matches a column's name hides that column.
- Queries it never judges: a query in parentheses that follows no `from`, `join`, `lateral`, `as` or comma, such as a union arm or `as materialized (…)`, and a `values` list inside parentheses.
- Whole rows and functions in FROM: a whole-row reference (`to_jsonb(s)`, or `s` alone) to a subquery or CTE that selects `*`, and a column of a function in FROM (`jsonb_array_elements(…) e`).
- SQL that a function runs, such as the body of `create function` or the text `query_to_xml` takes.
- psql variables (`:name`), which psql replaces before the query runs.
- A wrapper anywhere above a column passes it, even when the wrapper still prints it (`jsonb_object_keys(jsonb_build_object(note, 1))`).
- A case `when` condition prints one bit per branch: `case when note like '%x%' then 1 end`.
- `left(<id>, n)` and `right(<id>, n)` take any `n`. Keep it to 8 or fewer.
- `allow` and `json_allow` trust the value sets they cite. A writer outside those sources is unchecked.
