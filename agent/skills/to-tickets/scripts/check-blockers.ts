import { readFileSync } from "node:fs";
import { basename } from "node:path";

function fail(message: string): never {
	console.error(`check-blockers: ${message}`);
	process.exit(1);
}

const files = process.argv.slice(2);
if (!files.length) fail("pass the approved drafts in numbered order");

const ancestors = new Map<string, Set<string>>();
let previous = 0;
for (const file of files) {
	const id = basename(file, ".md");
	const number = Number(/^(\d{2,})-[a-z0-9-]+$/.exec(id)?.[1]);
	if (!file.endsWith(".md") || !number || number <= previous) {
		fail(`${file}: use distinct NN-slug.md files in increasing order`);
	}
	previous = number;

	const body = readFileSync(file, "utf8");
	const lines = body.match(/^Blocked by:.*$/gm);
	if (lines?.length !== 1 || !body.startsWith(lines[0])) fail(`${id}: start with one Blocked by: line`);
	const list = lines[0].slice("Blocked by:".length).trim();
	const blockers = list === "none" ? [] : list.split(/,\s*/);
	const inherited = new Set<string>();
	for (const blocker of blockers) {
		const upstream = ancestors.get(blocker);
		if (!upstream) fail(`${id}: ${blocker} must be an earlier draft. Check for a missing file or cycle.`);
		for (const item of upstream) inherited.add(item);
	}
	for (const blocker of blockers) {
		if (inherited.has(blocker)) fail(`${id}: remove redundant blocker ${blocker}`);
		inherited.add(blocker);
	}
	ancestors.set(id, inherited);
}
