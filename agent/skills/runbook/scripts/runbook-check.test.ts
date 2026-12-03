import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const checker = join(import.meta.dir, "runbook-check");
const example = join(import.meta.dir, "example");
const columns = join(example, "columns.json");

interface Edit {
	readonly file: string;
	readonly from: string;
	readonly to: string;
}

const inScratch = <T>(body: (folder: string) => T): T => {
	const folder = mkdtempSync(join(tmpdir(), "runbook-check-"));
	try {
		return body(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
};

const check = (cwd: string, args: ReadonlyArray<string>) => {
	const run = spawnSync("python3", [checker, ...args], { cwd, encoding: "utf8" });
	return { status: run.status, stdout: run.stdout, stderr: run.stderr };
};

const rulesOf = (stdout: string) => Array.from(stdout.matchAll(/^\S+:\d+: ([a-z-]+): /gmu), (match) => match[1]);

const applyEdits = (folder: string, edits: ReadonlyArray<Edit>) => {
	for (const { file, from, to } of edits) {
		const path = join(folder, file);
		const text = readFileSync(path, "utf8");
		expect(text.split(from)).toHaveLength(2);
		writeFileSync(path, text.replace(from, to));
	}
};

const rehash = (folder: string) => {
	const path = join(folder, "runbook.md");
	const hashed = readFileSync(path, "utf8").replace(
		/^[0-9a-f]{64}( {2}(\S+))$/gmu,
		(_line, rest: string, file: string) =>
			createHash("sha256")
				.update(readFileSync(join(folder, file)))
				.digest("hex") + rest,
	);
	writeFileSync(path, hashed);
};

const checkEdited = (
	edits: ReadonlyArray<Edit>,
	{ hashes, map }: { readonly hashes: "kept" | "rehashed"; readonly map: "passed" | "none" },
) =>
	inScratch((folder) => {
		cpSync(example, folder, { recursive: true });
		applyEdits(folder, edits);
		if (hashes === "rehashed") {
			rehash(folder);
		}
		return check(folder, map === "passed" ? ["--columns", columns, "runbook.md"] : ["runbook.md"]);
	});

const inRunbook = (from: string, to: string): Edit => ({ file: "runbook.md", from, to });

const printNote: Edit = { file: "read.sql", from: "'note_len=' || coalesce(length(note), 0)", to: "note" };

const stepOneElses = `- Else, \`auto_refund | false\`: someone took the key off already. Go to step 3.
- Else, a \`holds\` or \`review\` line differs: a person or a job acted since this runbook was written. Stop and report the output.
- Else, \`exit=\` is not 0 or no \`auto_refund\` line: the session failed. Run step 1 again once, then stop and report.
`;

const mutations: ReadonlyArray<{
	readonly rule: string;
	readonly edits: ReadonlyArray<Edit>;
	readonly hashes: "kept" | "rehashed";
}> = [
	{ rule: "section", edits: [inRunbook("## Known after this\n", "")], hashes: "kept" },
	{ rule: "hash", edits: [{ file: "write.sql", from: " where name", to: " where  name" }], hashes: "kept" },
	{
		rule: "file-listed",
		edits: [inRunbook("f2bc2ffb1ffaad3cda44e3f3081200595cb428d4fd31203b5b103ecb4329ec0b  write.sql\n", "")],
		hashes: "kept",
	},
	{ rule: "sql-column", edits: [printNote], hashes: "rehashed" },
	{ rule: "fence", edits: [inRunbook("```expect from=runs/undo-readback.log", "```text")], hashes: "kept" },
	{
		rule: "expect-source",
		edits: [inRunbook("from=runs/undo-readback.log", "from=runs/missing.log")],
		hashes: "kept",
	},
	{
		rule: "expect-line",
		edits: [inRunbook("UPDATE 1\nexit=0\n```\n\nRead-back", '{"event": "switch_set"}\nexit=0\n```\n\nRead-back')],
		hashes: "kept",
	},
	{
		rule: "prose-expect",
		edits: [
			inRunbook(
				"Expect:\n\n```expect from=runs/1-gate.log",
				"It prints `auto_refund | true` first.\n\n```expect from=runs/1-gate.log",
			),
		],
		hashes: "kept",
	},
	{ rule: "else", edits: [inRunbook(stepOneElses, "")], hashes: "kept" },
	{
		rule: "expect-block",
		edits: [inRunbook("Expect:\n\n```expect from=runs/2-write.log\nUPDATE 1\nexit=0\n```\n", "")],
		hashes: "kept",
	},
	{ rule: "tag", edits: [inRunbook("### 1. Gate read [read]", "### 1. Gate read")], hashes: "kept" },
	{ rule: "read-back", edits: [inRunbook("Read-back: 3.\n", "")], hashes: "kept" },
	{
		rule: "nothing-written",
		edits: [
			inRunbook(
				"Report both outputs.\n",
				"Report both outputs.\n- Else, anything else: nothing was written. Report the output.\n",
			),
		],
		hashes: "kept",
	},
];

const passing: ReadonlyArray<{ readonly shape: string; readonly edits: ReadonlyArray<Edit> }> = [
	{
		shape: "a table row in a step",
		edits: [inRunbook("Read-back: 3.\n", "Read-back: 3.\n\n| Prints | `UPDATE 1` |\n")],
	},
	{
		shape: "prose on both sides of a block",
		edits: [
			inRunbook(
				"Expect:\n\n```expect from=runs/1-gate.log",
				"The read prints the key\n```expect from=runs/1-gate.log",
			),
			inRunbook(
				"exit=0\n```\n\n- Else, `auto_refund | false`",
				"exit=0\n```\n`auto_refund` comes first.\n\n- Else, `auto_refund | false`",
			),
		],
	},
	...["~~~", "````"].map((fence) => ({
		shape: `a ${fence} block that holds a \`\`\` line`,
		edits: [
			inRunbook(
				"```expect from=runs/2-write.log\nUPDATE 1\nexit=0\n```",
				`${fence}expect from=runs/2-write.log\nUPDATE 1\n\`\`\`\nexit=0\n${fence}`,
			),
			{ file: "runs/2-write.log", from: "UPDATE 1\n", to: "UPDATE 1\n```\n" },
		],
	})),
	{
		shape: "prose that names a SQL file a step runs by another path",
		edits: [inRunbook("Read-back: 3.\n", "Read-back: 3. It runs `cases/write.sql`.\n")],
	},
];

describe("the example runbook", () => {
	test("passes with its column map: exit 0, no output", () => {
		expect(check(example, ["--columns", columns, "runbook.md"])).toEqual({ status: 0, stdout: "", stderr: "" });
	});

	test.each(mutations)("a $rule mutation fails on that rule alone", ({ rule, edits, hashes }) => {
		const { status, stdout } = checkEdited(edits, { hashes, map: "passed" });
		expect(rulesOf(stdout)).toEqual([rule]);
		expect(stdout.trimEnd().split("\n").at(-1)).toBe("1 problems");
		expect(status).toBe(1);
	});

	test.each([
		{ shape: "an unnumbered heading", edits: [inRunbook("### 1. Gate read [read]", "### Gate. Gate read [read]")] },
		{ shape: "an unnumbered bold heading", edits: [inRunbook("### 1. Gate read [read]", "**Gate read [read]**")] },
		{ shape: "a four-hash heading", edits: [inRunbook("### 1. Gate read [read]", "#### 1. Gate read [read]")] },
		{ shape: "a heading with no space", edits: [inRunbook("### 1. Gate read [read]", "###1. Gate read [read]")] },
		{
			shape: "a write heading indented three spaces",
			edits: [inRunbook("### 2. Take", "   ### 2. Take"), inRunbook("Read-back: 3.\n", "")],
		},
		{
			shape: "a setext write heading",
			edits: [inRunbook("### 2. Take `auto_refund` off [write]", "2. Take `auto_refund` off\n---")],
		},
		{
			shape: "an HTML write heading",
			edits: [
				inRunbook("### 2. Take `auto_refund` off [write]", "<h3>2. Take `auto_refund` off</h3>"),
				inRunbook("Read-back: 3.\n", ""),
			],
		},
		{
			shape: "a write step written as a table row",
			edits: [
				inRunbook("### 2. Take `auto_refund` off [write]", "| 2. | Take `auto_refund` off [write] |"),
				inRunbook("Read-back: 3.\n", ""),
			],
		},
		{
			shape: "a write step written as a list item",
			edits: [inRunbook("### 2. Take", "2. Take"), inRunbook("Read-back: 3.\n", "")],
		},
	])("$shape under Steps fails step alone", ({ edits }) => {
		const { status, stdout } = checkEdited(edits, { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["step"]);
		expect(status).toBe(1);
	});

	test.each([
		{
			shape: "an indented Undo heading",
			edits: [inRunbook("## Undo", "   ## Undo")],
			needle: "`## Undo` is no section heading",
		},
		{
			shape: "a write step written as a section",
			edits: [inRunbook("### 2. Take", "## 2. Take"), inRunbook("Read-back: 3.\n", "")],
			needle: "`## 2. Take `auto_refund` off [write]` is no section of the template",
		},
	])("$shape fails section", ({ edits, needle }) => {
		const { status, stdout } = checkEdited(edits, { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toContain("section");
		expect(stdout).toContain(needle);
		expect(status).toBe(1);
	});

	test("Steps with no numbered step fails step on each heading and on the section", () => {
		const edits = [
			inRunbook("### 1. Gate read [read]", "### Gate. Gate read [read]"),
			inRunbook("### 2. Take", "### Flip. Take"),
			inRunbook("### 3. Read back [read]", "### Readback. Read back [read]"),
		];
		const { status, stdout } = checkEdited(edits, { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["step", "step", "step", "step"]);
		expect(stdout).toContain("Steps has no step");
		expect(status).toBe(1);
	});

	test("a ~~~sql block fails fence alone, like a ```sql one", () => {
		const pasted = inRunbook("Read-back: 3.\n", "Read-back: 3.\n\n~~~sql\nselect note from refund_reviews;\n~~~\n");
		const { status, stdout } = checkEdited([pasted], { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["fence"]);
		expect(status).toBe(1);
	});

	test.each([
		{
			shape: "a fence left open at the end of the file",
			rule: "fence",
			edits: [
				inRunbook(
					"the next flip erases it.\n",
					'the next flip erases it.\n\n```python\nprint("SYNTHETIC_PRIVATE_NOTE")\n',
				),
			],
		},
		{
			shape: "a no-write conclusion that cites the write step",
			rule: "nothing-written",
			edits: [
				inRunbook(
					"run step 2 again.\n",
					"run step 2 again.\n- Else, timeout: nothing was written (read: 2). Run step 2 again.\n",
				),
			],
		},
		{
			shape: "a step whose only Else is a bare `Else stop.`",
			rule: "else",
			edits: [inRunbook(stepOneElses, "Else stop.\n")],
		},
		{
			shape: "a step with Else only in its title",
			rule: "else",
			edits: [
				inRunbook("### 3. Read back [read]", "### 3. Read back, no Else line [read]"),
				inRunbook("- Else, `auto_refund | true`: the write did not commit (read: 3). Run step 2 again.\n", ""),
				inRunbook(
					"- Else, a `holds` or `review` line differs from step 1",
					"- A `holds` or `review` line differs from step 1",
				),
			],
		},
		{
			shape: "a Read-back line that goes on to quote the write's output",
			rule: "prose-expect",
			edits: [inRunbook("Read-back: 3.\n", "Read-back: 3. The write prints `UPDATE 1`.\n")],
		},
		{
			shape: "a Read-back line that quotes the read-back's output",
			rule: "prose-expect",
			edits: [inRunbook("Read-back: 3.\n", "Read-back: 3, which prints `auto_refund | false | lead.example`.\n")],
		},
	])("$shape fails $rule alone", ({ rule, edits }) => {
		const { status, stdout } = checkEdited(edits, { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual([rule]);
		expect(status).toBe(1);
	});

	test("a write that reads back with an earlier read fails read-back alone", () => {
		const { status, stdout } = checkEdited([inRunbook("Read-back: 3.\n", "Read-back: 1.\n")], {
			hashes: "kept",
			map: "passed",
		});
		expect(rulesOf(stdout)).toEqual(["read-back"]);
		expect(status).toBe(1);
	});

	test("a write that reads back with itself fails read-back alone", () => {
		const { status, stdout } = checkEdited([inRunbook("Read-back: 3.\n", "Read-back: 2.\n")], {
			hashes: "kept",
			map: "passed",
		});
		expect(rulesOf(stdout)).toEqual(["read-back"]);
		expect(status).toBe(1);
	});

	test("a failure that warns it proves no absence is no conclusion of one", () => {
		const warning = inRunbook("Run step 3 (read: 3).", "Run step 3.");
		expect(checkEdited([warning], { hashes: "kept", map: "passed" }).status).toBe(0);
	});

	test.each(passing)("$shape passes", ({ edits }) => {
		expect(checkEdited(edits, { hashes: "kept", map: "passed" })).toEqual({ status: 0, stdout: "", stderr: "" });
	});

	test("a SQL path Setup builds from an earlier variable resolves", () =>
		inScratch((folder) => {
			cpSync(example, folder, { recursive: true });
			mkdirSync(join(folder, "sql"));
			renameSync(join(folder, "write.sql"), join(folder, "sql", "write.sql"));
			applyEdits(folder, [
				inRunbook("X=$HOME/runbooks/ORD-0000\n", "X=$HOME/runbooks/ORD-0000\nR=.\nS=$R/sql\n"),
				inRunbook("-f $X/write.sql", "-f $S/write.sql"),
				inRunbook("  write.sql\n```", "  $S/write.sql\n```"),
			]);
			expect(check(folder, ["--columns", columns, "runbook.md"])).toEqual({ status: 0, stdout: "", stderr: "" });
		}));

	test("an expect line made only of placeholders fails expect-line", () => {
		const edits = [
			inRunbook(
				"exit=0\n```\n\n- Else, `auto_refund | false`",
				"<row>\n… <n>\nexit=0\n```\n\n- Else, `auto_refund | false`",
			),
		];
		const { status, stdout } = checkEdited(edits, { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["expect-line", "expect-line"]);
		expect(stdout).toContain("only placeholders");
		expect(status).toBe(1);
	});

	test("a step command that holds a shell variable matches the expanded command its log records", () => {
		const command = inRunbook(
			"rec $X/runs/2-write.prod.log flip false",
			"rec $X/runs/2-write.prod.log psql -X -v by=${BY} -f $X/write.sql",
		);
		const logged = (line: string): Edit => ({ file: "runs/2-write.log", from: "$ flip false", to: line });
		const expanded = logged("$ psql -X -v by=lead.example -f /home/ops/runbooks/ORD-0000/write.sql");
		expect(checkEdited([command, expanded], { hashes: "kept", map: "passed" })).toEqual({
			status: 0,
			stdout: "",
			stderr: "",
		});
		const other = logged("$ psql -X -v by=lead.example -f /home/ops/runbooks/ORD-0000/read.sql");
		const { status, stdout } = checkEdited([command, other], { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["expect-source"]);
		expect(status).toBe(1);
	});

	const withHelper = (ref: string, file: string, listed: boolean) =>
		inScratch((folder) => {
			cpSync(example, folder, { recursive: true });
			writeFileSync(join(folder, file), "#!/bin/sh\necho checked\n");
			applyEdits(folder, [inRunbook("state() { psql", `state() { ${ref}; psql`)]);
			if (listed) {
				applyEdits(folder, [inRunbook("  write.sql\n```", `  write.sql\n${"0".repeat(64)}  ${file}\n\`\`\``)]);
				rehash(folder);
			}
			return check(folder, ["--columns", columns, "runbook.md"]);
		});

	test.each([
		{ ref: "./read-helper.sh", file: "read-helper.sh" },
		{ ref: "python3 $X/check.py", file: "check.py" },
		{ ref: "bash helper", file: "helper" },
		{ ref: "python3 -m check", file: "check.py" },
	])("a helper Setup runs as $ref fails file-listed until the sha256 block lists it", ({ ref, file }) => {
		const unlisted = withHelper(ref, file, false);
		expect(rulesOf(unlisted.stdout)).toEqual(["file-listed"]);
		expect(unlisted.status).toBe(1);
		expect(withHelper(ref, file, true)).toEqual({ status: 0, stdout: "", stderr: "" });
	});

	test.each([
		{ shape: "psql -c", setup: "state() { psql -c 'select note from refund_reviews'; psql" },
		{ shape: "a heredoc", setup: "state() { psql <<'SQL'\nselect note from refund_reviews;\nSQL\npsql" },
		{ shape: "stdin", setup: "state() { psql < $X/notes.txt; psql" },
	])("SQL a bash block passes to psql through $shape fails sql-column", ({ setup }) => {
		const { status, stdout } = checkEdited([inRunbook("state() { psql", setup)], { hashes: "kept", map: "passed" });
		expect(rulesOf(stdout)).toEqual(["sql-column"]);
		expect(stdout).toContain("psql -f <file>.sql");
		expect(status).toBe(1);
	});

	test("without a column map, sql-column checks nothing and says so on stderr", () => {
		const notice = "runbook-check: sql-column was not checked: no --columns <map.json> given\n";
		expect(checkEdited([printNote], { hashes: "rehashed", map: "none" })).toEqual({
			status: 0,
			stdout: "",
			stderr: notice,
		});
		expect(check(example, ["read.sql"])).toEqual({ status: 0, stdout: "", stderr: notice });
	});
});

describe("the command line", () => {
	test("no runbook prints the usage and exits 2", () => {
		const { status, stderr } = check(example, []);
		expect(status).toBe(2);
		expect(stderr).toContain("Usage: runbook-check [--columns <map.json>] <runbook.md | file.sql>");
	});

	test("a map of the wrong shape exits 2 and names the key", () =>
		inScratch((folder) => {
			writeFileSync(join(folder, "map.json"), JSON.stringify({ tables: { orders: { note: "text" } } }));
			const { status, stderr } = check(example, ["--columns", join(folder, "map.json"), "runbook.md"]);
			expect(status).toBe(2);
			expect(stderr).toContain('"tables" maps each table');
		}));

	test.each(["", "x?", "\\b", "(?=note)", "n"])(
		"an idiom that can match fewer than two characters (%p) exits 2 and names the key",
		(idiom) =>
			inScratch((folder) => {
				const map = JSON.parse(readFileSync(columns, "utf8"));
				writeFileSync(join(folder, "map.json"), JSON.stringify({ ...map, idioms: [...map.idioms, idiom] }));
				const { status, stderr } = check(example, ["--columns", join(folder, "map.json"), "runbook.md"]);
				expect(stderr).toContain('"idioms"');
				expect(status).toBe(2);
			}),
	);
});

const shapes: ReadonlyArray<{
	readonly shape: string;
	readonly ok: string;
	readonly leak: string;
	readonly needles: ReadonlyArray<string>;
}> = [
	{
		shape: "wrapped",
		ok: "select 'r', length(note), md5(note), note is null from refund_reviews;",
		leak: "select 'r', note from refund_reviews;",
		needles: ["leak.sql:1: sql-column: prints `note` (refund_reviews)"],
	},
	{
		shape: "whole-id",
		ok: "select 'h', left(order_ref::text, 8) from order_holds;",
		leak: "select 'h', order_ref from order_holds;",
		needles: ["leak.sql:1: sql-column: prints the whole id `order_ref`"],
	},
	{
		shape: "unknown-table",
		ok: "select 'h', count(*) from order_holds;",
		leak: "select 'x', count(*) from ledger_entries;",
		needles: ["leak.sql:1: sql-column: reads ledger_entries, which the column map lacks"],
	},
	{
		shape: "at-time-zone",
		ok: "select 'r', left(r.id::text,8), r.decision, to_char(r.decided_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS'),\n       r.decided_at::timestamp with time zone\n  from refund_reviews r where r.order_ref = :'ref';",
		leak: "select 'hold', to_char(held_since at time zone 'UTC','HH24:MI'), time from order_holds;\nselect 'r', to_char(r.decided_at at time zone 'UTC','YYYY-MM-DD'), r.note from refund_reviews r;",
		needles: ["leak.sql:1: sql-column: prints `time`", "leak.sql:2: sql-column: prints `r.note`"],
	},
	{
		shape: "case-when",
		ok: "select 'r', case when r.note like '%refund%' then 'mentions' else 'none' end, r.decision from refund_reviews r;",
		leak: "select 'r', case when r.decision = 'approved' then r.note else '' end from refund_reviews r;",
		needles: ["leak.sql:1: sql-column: prints `r.note`"],
	},
	{
		shape: "id-suffix",
		ok: "select 'r', left(run_id,8)||'…'||right(run_id,4), right(order_ref::text,4) from refund_reviews;",
		leak: "select 'e', right(data::text, 40) from order_events;",
		needles: ["prints `data`"],
	},
	{
		shape: "idiom",
		ok: "select 'e', left(e.id::text,8), (select string_agg(f->>'name', ',') from jsonb_array_elements(e.data->'fields') f) field_names\n  from order_events e;",
		leak: "select 'e', (select string_agg(f->>'name' || '=' || f->>'value', ',') from jsonb_array_elements(e.data->'fields') f)\n  from order_events e;",
		needles: ["leak.sql:1: sql-column: prints `e.data`"],
	},
	{
		shape: "json-path",
		ok: "select 'e', e.kind, coalesce(e.source->>'origin',''), e.source ->> 'origin' from order_events e;",
		leak: "select 'e', e.kind, coalesce(e.source->>'reason','') from order_events e;\nselect 'e', e.source->>'origin''note' from order_events e;\nselect 'e', e.source->>'orig in' from order_events e;",
		needles: [
			"leak.sql:1: sql-column: prints `e.source`",
			"leak.sql:2: sql-column: prints `e.source`",
			"leak.sql:3: sql-column: prints `e.source`",
		],
	},
	{
		shape: "output-alias",
		ok: "select 'r', length(note) as note, left(md5(note),8) note_md5 from refund_reviews;",
		leak: "select 'r', note as note from refund_reviews;\nselect 'r', note n from refund_reviews;\nselect 'r', length(decision) as note, note from refund_reviews;\nselect distinct note from refund_reviews;",
		needles: [
			"leak.sql:1: sql-column: prints `note`",
			"leak.sql:2: sql-column: prints `note`",
			"leak.sql:3: sql-column: prints `note`",
			"leak.sql:4: sql-column: prints `note`",
		],
	},
	{
		shape: "operator",
		ok: "select 'r', 'note_len=' || length(note), decision || ' by ' || reviewer from refund_reviews;",
		leak: "select 'note=' || note from refund_reviews;\nselect reviewer || ' reviewed ' || order_ref from refund_reviews;\nupdate refund_reviews set decision = 'approved' returning 'old note=' || note;",
		needles: [
			"leak.sql:1: sql-column: prints `note`",
			"leak.sql:2: sql-column: prints the whole id `order_ref`",
			"leak.sql:3: sql-column: prints `note`",
		],
	},
	{
		shape: "quoted-keyword",
		ok: 'select \'r\', length("end"), "decision" from refund_reviews order by "desc";',
		leak: 'select "end" from refund_reviews;\nselect "desc", decision from refund_reviews;',
		needles: [
			'leak.sql:1: sql-column: prints `"end"` (refund_reviews)',
			'leak.sql:2: sql-column: prints `"desc"` (refund_reviews)',
		],
	},
	{
		shape: "string-literal",
		ok: "select 'r', 'note at time zone', length(note) from refund_reviews;",
		leak: "select 'r', 'note at time zone', note from refund_reviews;",
		needles: ["prints `note`"],
	},
	{
		shape: "derived-table",
		ok: "select 'newest', decision, left(run_id,8), to_char(decided_at at time zone 'UTC','YYYY-MM-DD HH24:MI')\n  from (select distinct on (decision) * from refund_reviews order by decision, decided_at desc) s order by 2;\nwith n as (select md5(note) h from refund_reviews) select 'note', left(h, 8) from n;\nselect 'r', s.decided_at from (select decided_at from refund_reviews) s;\nwith n as (select md5(note) h from refund_reviews) select 'note', n from n;",
		leak: "select 'r', x from (select note as x from refund_reviews) s;\nselect 'r', s.note from (select note from refund_reviews) s;\nwith n as (select * from refund_reviews) select 'r', n.note::text from n;\nselect 'r', note from (select note as note from refund_reviews) s;",
		needles: [
			"leak.sql:1: sql-column: prints `note`",
			"leak.sql:2: sql-column: prints `s.note`",
			"leak.sql:3: sql-column: prints `n.note`",
			"leak.sql:4: sql-column: prints `note`",
		],
	},
	{
		shape: "comma-join",
		ok: "select 'r', r.decided_at, h.reason from order_holds h, refund_reviews r where r.order_ref = h.order_ref order by r.decided_at, h.reason;",
		leak: "select p.id, r.decided_at from refund_reviews r, patients p where p.id = r.order_ref;\nselect r.note from order_holds h, refund_reviews r;",
		needles: [
			"leak.sql:1: sql-column: reads patients, which the column map lacks",
			"leak.sql:2: sql-column: prints `r.note` (refund_reviews)",
		],
	},
	{
		shape: "qualified-table",
		ok: 'select r.decision from public.refund_reviews r;\nselect r.decision from "refund_reviews" r;\nselect r.decision from "public"."refund_reviews" as r;',
		leak: 'select r.note from public.refund_reviews r;\nselect r.note from "refund_reviews" r;',
		needles: [
			"leak.sql:1: sql-column: prints `r.note` (refund_reviews)",
			"leak.sql:2: sql-column: prints `r.note` (refund_reviews)",
		],
	},
	{
		shape: "where-subquery",
		ok: "select 'r', decision from refund_reviews where order_ref in (select order_ref from order_holds);",
		leak: "select 'r', note from refund_reviews where order_ref in (select order_ref from order_holds);",
		needles: ["prints `note`"],
	},
	{
		shape: "comment",
		ok: "select 'r', length(note) -- the note itself stays hidden\n  from refund_reviews;",
		leak: "select 'r', note -- printed\n  from refund_reviews;",
		needles: ["prints `note`"],
	},
	{
		shape: "returning",
		ok: "update refund_reviews set decision = 'approved' returning left(order_ref::text, 8), decision;\ninsert into refund_reviews (order_ref, run_id, decision, reviewer) values ('a', 'b', 'approved', 'x') returning id;\nwith u as (delete from refund_reviews returning id) select 'deleted', count(*) from u;\nmerge into refund_reviews r using order_holds h on h.order_ref = r.order_ref when matched then update set decision = 'a' returning r.decision, h.reason;",
		leak: "update refund_reviews set note = note returning note;\ninsert into refund_reviews (order_ref, note) values ('a', 'b') returning note;\ndelete from refund_reviews returning *;\nwith u as (update refund_reviews set decision = 'approved' returning note) select 'u', count(*) from u;",
		needles: [
			"leak.sql:1: sql-column: prints `note`",
			"leak.sql:2: sql-column: prints `note`",
			"leak.sql:3: sql-column: selects *",
			"leak.sql:4: sql-column: prints `note`",
		],
	},
	{
		shape: "whole-rows",
		ok: "begin read only;\nset local statement_timeout = '5s';\nlock table refund_reviews in share mode;\nselect 'r', count(*) from refund_reviews;\nwith t as (select order_ref from order_holds) insert into order_holds (order_ref, reason) values ('x', 'y');\nrollback;",
		leak: "table refund_reviews;\nselect 'r', decision from refund_reviews union table refund_reviews;\nvalues ((select note from refund_reviews limit 1));\ncopy (select note from refund_reviews) to stdout;\ndo $$ begin raise notice '%', (select note from refund_reviews limit 1); end $$;\n(values ((select note from refund_reviews limit 1)));\nexplain analyze table refund_reviews;\nfetch all from reviews;\ncall print_reviews();\nexecute q;\nshow all;\ncopy order_holds from stdin;\nwith n as (select note from refund_reviews) values ((select note from n));\nwith v as (select 1) values (1), ((select note from refund_reviews limit 1));",
		needles: [
			"leak.sql:1: sql-column: `table` prints rows",
			"leak.sql:2: sql-column: `table` prints rows",
			"leak.sql:3: sql-column: `values` prints rows",
			"leak.sql:4: sql-column: `copy` prints rows",
			"leak.sql:5: sql-column: `do` prints rows",
			"leak.sql:6: sql-column: `values` prints rows",
			"leak.sql:7: sql-column: `explain` prints rows",
			"leak.sql:8: sql-column: `fetch` prints rows",
			"leak.sql:9: sql-column: `call` prints rows",
			"leak.sql:10: sql-column: `execute` prints rows",
			"leak.sql:11: sql-column: `show` prints rows",
			"leak.sql:12: sql-column: `copy` prints rows",
			"leak.sql:13: sql-column: `values` prints rows",
			"leak.sql:14: sql-column: `values` prints rows",
		],
	},
	{
		shape: "extract",
		ok: "select 'r', extract(epoch from decided_at), extract(year from r.decided_at) from refund_reviews r;",
		leak: "select 'r', extract(epoch from note::timestamp) from refund_reviews;",
		needles: ["leak.sql:1: sql-column: prints `note` (refund_reviews)"],
	},
	{
		shape: "distinct-on",
		ok: "select distinct on (decision) 'newest', decision, decided_at from refund_reviews order by decision, decided_at desc;",
		leak: "select distinct on (order_ref) * from refund_reviews;\nselect distinct on (id) note from refund_reviews;",
		needles: ["leak.sql:1: sql-column: selects *", "leak.sql:2: sql-column: prints `note`"],
	},
];

describe("sql-column", () => {
	test.each(shapes)("$shape: the safe form passes and the leak fails on each printed column", (shape) =>
		inScratch((folder) => {
			writeFileSync(join(folder, "ok.sql"), `${shape.ok}\n`);
			writeFileSync(join(folder, "leak.sql"), `${shape.leak}\n`);
			expect(check(folder, ["--columns", columns, "ok.sql"])).toEqual({ status: 0, stdout: "", stderr: "" });
			const leak = check(folder, ["--columns", columns, "leak.sql"]);
			expect(leak.status).toBe(1);
			for (const needle of shape.needles) {
				expect(leak.stdout).toContain(needle);
			}
			expect(leak.stdout).not.toMatch(/prints `(at|zone|when|then|as)`/u);
		}),
	);

	test.each([
		"/* gate read */ table refund_reviews;",
		"update refund_reviews set note=note returning /* id */ note;",
		"select length(note) /* a note length */ from refund_reviews;",
		"select 'r', length(note)\n  /* the note\n     stays hidden */\n  from refund_reviews;",
		"\\set q 'select note from refund_reviews'\n:q;",
	])("SQL the reader cannot read fails on one line naming what to write instead: %p", (sql) =>
		inScratch((folder) => {
			writeFileSync(join(folder, "read.sql"), `${sql}\n`);
			const { status, stdout } = check(folder, ["--columns", columns, "read.sql"]);
			expect(rulesOf(stdout)).toEqual(["sql-column"]);
			expect(stdout).toMatch(/write each comment as `-- <text>`|pass values with `psql -v`/u);
			expect(status).toBe(1);
		}),
	);
});
