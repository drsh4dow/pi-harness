import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const skills = join(import.meta.dir, "../..");
const template = join(skills, "to-spec/SKILL.md");
const title = "exports: rows lack store names";
const spec = `## Problem Statement
A clerk sees only the store ID on each exported order.
## Solution
A clerk sees the store name on each exported order.
## User Stories
1. As a clerk, I want store names so that I can identify orders.
## Acceptance criteria
- [ ] **The CSV names each store.** Check: export a North order and read North in the store column.
## Constraints
Keep the store ID.
## Implementation Decisions
Use the order's store ID.
## Testing Decisions
Check exported rows through the public exporter.
## Out of Scope
Filtering by store.
## Open decisions
None.
## Further Notes
None.
`;
const body = `## Problem
A clerk reports that exporting a North order gives only its store ID. Reported, not reproduced.
## Done when
- [ ] **The CSV names each store.** Check: export a North order and read North in the store column.
`;

function drafts(files: Record<string, string>, check: (...paths: string[]) => void) {
	const dir = mkdtempSync(join(tmpdir(), "tickets-"));
	try {
		const paths = Object.entries(files).map(([id, text]) => {
			const path = join(dir, `${id}.md`);
			writeFileSync(path, text);
			return path;
		});
		check(...paths);
	} finally {
		rmSync(dir, { recursive: true });
	}
}

const checkBody = (path: string, ...args: string[]) =>
	Bun.spawnSync([
		process.execPath,
		join(skills, "writing-good-tickets/scripts/check-body.ts"),
		path,
		"--title",
		title,
		...args,
	]).exitCode;
const checkBlockers = (...paths: string[]) =>
	Bun.spawnSync([process.execPath, join(import.meta.dir, "check-blockers.ts"), ...paths]);
const ticket = (blockers: string) => `Blocked by: ${blockers}\n\n${body}`;

test("the spec needs its own template, while child tickets use the local body rules", () => {
	const upstream =
		"## What to build\nExport names.\n## Acceptance criteria\n- [ ] CSV names stores\n## Blocked by\nNone";
	drafts({ spec, "01-column": ticket("none"), upstream }, (parent, child, other) => {
		expect(checkBody(parent)).toBe(1);
		expect(checkBody(parent, "--template", template)).toBe(0);
		drafts({ incomplete: spec.replace("## User Stories", "") }, (missing) => {
			expect(checkBody(missing, "--template", template)).toBe(1);
		});
		expect(checkBody(child)).toBe(0);
		expect(checkBody(other)).toBe(1);
	});
});

test("the blocker line also fits a repository issue template", () => {
	drafts(
		{ template: "## Impact\n", "01-column": "Blocked by: none\n\n## Impact\nClerks cannot identify stores." },
		(form, draft) => {
			expect(checkBody(draft, "--template", form)).toBe(0);
			expect(checkBlockers(draft).exitCode).toBe(0);
		},
	);
});

test("a plausible blocker can pass the body check without a matching draft", () => {
	drafts({ "02-filter": ticket("01-index") }, (path) => {
		expect(checkBody(path)).toBe(0);
		const result = checkBlockers(path);
		expect(result.exitCode).toBe(1);
		expect(result.stderr.toString()).toContain("01-index");
	});
});

test("independent batches can share a prerequisite and both block removal", () => {
	drafts(
		{
			"01-expand": ticket("none"),
			"02-web": ticket("01-expand"),
			"03-cli": ticket("01-expand"),
			"04-remove": ticket("02-web, 03-cli"),
		},
		(...paths) => {
			for (const path of paths) expect(checkBody(path)).toBe(0);
			expect(checkBlockers(...paths).exitCode).toBe(0);
		},
	);
});

test("duplicate numbers cannot identify a publication order", () => {
	drafts({ "01-web": ticket("none"), "01-cli": ticket("none") }, (...paths) => {
		expect(checkBlockers(...paths).exitCode).toBe(1);
	});
});

test.each([
	["a cycle", ticket("03-c"), ticket("01-a"), ticket("02-b")],
	["a self edge", ticket("01-a"), ticket("none"), ticket("none")],
	["a redundant edge", ticket("none"), ticket("01-a"), ticket("01-a, 02-b")],
	["a repeated edge", ticket("none"), ticket("01-a, 01-a"), ticket("none")],
	["an absent declaration", ticket("none"), body, ticket("none")],
	["a second declaration", ticket("none"), `Blocked by: none\n${ticket("03-c")}`, ticket("none")],
])("rejects %s", (_, first, second, third) => {
	drafts({ "01-a": first, "02-b": second, "03-c": third }, (...paths) => {
		const result = checkBlockers(...paths);
		expect(result.exitCode).toBe(1);
		expect(result.stderr.toString()).toStartWith("check-blockers:");
	});
});
