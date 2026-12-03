# The column map

The runbook reference for writing a project's column map, or adding a column or table to one. `sql-column` judges each printed column against it.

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

- `tables` names every table a read touches, in lowercase and without its schema, and the kind of each column that may print. A read of `public.refund_reviews` or `"refund_reviews"` is looked up as `refund_reviews`. A `printable` column, such as a time, a count, a boolean or a key that points at no person, prints as it is. An `id` column, one that points at a person or an account, prints only as a fragment. A column the map leaves out is unsafe, and `sql-column` reports a table the map leaves out.
- `allow` names each text column that prints as it is, keyed `<table>.<column>`. Its value is the source of the column's closed value set, such as an enum's type or CHECK, or the code that sets a staff login from the signed-in session.
- `json_allow` names each JSON path that prints as it is, keyed `<table>.<column>` followed by the path as the SQL writes it with the spaces outside its quoted keys removed. Its value is the source of the path's value set.
- `idioms` lists Python regular expressions, matched without case against the SQL. Each matches a whole expression that prints only safe parts of an unsafe column, and `sql-column` skips what it matches. An idiom that can match fewer than 2 characters, such as an empty string or a lone `\b`, stops the run with exit 2. The one above prints the names of a JSON array's fields and never their values.

To print one more column as it is, add it to `allow` with the source line that proves its value set, in the same change as the runbook, so the review sees both. [`scripts/example/columns.json`](../scripts/example/columns.json) is the example's map.
