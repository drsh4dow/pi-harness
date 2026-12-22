import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { capacity } from "./capacity.ts";
import { wave } from "./wave.ts";
import { frameworkVersion, git, revision } from "./repo.ts";

const phases = ["Survey", "Design", "Baseline", "Cut", "Exemplars", "Move", "Close", "Probe", "Done"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const readFacts = (state: string) => {
	const fields = new Map<string, string>();
	for (const line of readFileSync(join(state, "facts.md"), "utf8").split(/\r?\n/)) {
		const match = /^Migration (\w+): (.+)$/.exec(line);
		if (!match) continue;
		const [, name = "", value = ""] = match;
		if (fields.has(name)) throw new Error(`Duplicate Migration ${name} in facts.md`);
		fields.set(name, value);
	}
	const field = (key: string, choices?: string[]) => {
		const value = fields.get(key);
		if (!value || (choices && !choices.includes(value)))
			throw new Error(`Invalid or missing Migration ${key} in facts.md`);
		return value;
	};
	const count = (key: string) => {
		const value = field(key);
		if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
			throw new Error(`Invalid Migration ${key} in facts.md`);
		return Number(value);
	};
	return {
		phase: field("phase", phases),
		commit: field("commit"),
		framework: field("framework"),
		survey: field("survey"),
		ci: fields.get("ci") ?? null,
		pins: field("pins", ["unknown", "passing", "failing"]),
		check: field("check", ["unknown", "passed", "failed"]),
		baseline: field("baseline") === "unknown" ? null : count("baseline"),
		activeBuilders: count("active"),
		builderSlots: count("slots"),
		modules: count("modules"),
		places: count("places"),
	};
};

function progress(path: string, expected: number) {
	const rows = existsSync(path) ? readFileSync(path, "utf8").trimEnd().split(/\r?\n/) : [];
	const header = rows.shift();
	if (header !== undefined && !/^id\tstate\tbranch(?:\t|$)/.test(header)) throw new Error(`Invalid header in ${path}`);
	const counts = { pending: 0, active: 0, completed: 0, verified: 0, blocked: 0 };
	const ids = new Set<string>();
	const remaining: string[] = [];
	for (const row of rows) {
		const [id, status, branch] = row.split("\t");
		if (!id || !branch || ids.has(id)) throw new Error(`Missing or repeated work in ${path}: ${row}`);
		ids.add(id);
		switch (status) {
			case "pending":
			case "active":
			case "completed":
			case "verified":
			case "blocked":
				counts[status]++;
				if (status !== "verified") remaining.push(id);
				break;
			default:
				throw new Error(`Unknown state in ${path}: ${row}`);
		}
	}
	if (ids.size !== expected) throw new Error(`Expected ${expected} records in ${path}, found ${ids.size}`);
	return { total: ids.size, ...counts, remaining };
}

function checkInventory(repo: string, state: string, facts: ReturnType<typeof readFacts>) {
	const before: unknown = JSON.parse(readFileSync(join(state, "before.json"), "utf8"));
	if (
		!isRecord(before) ||
		before.framework !== facts.framework ||
		!isRecord(before.inventory) ||
		!isRecord(before.revision) ||
		before.revision.clean !== true ||
		typeof before.revision.commit !== "string" ||
		!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(before.revision.commit) ||
		!Array.isArray(before.modules) ||
		before.revision.commit !== facts.survey ||
		!Array.isArray(before.runs) ||
		(before.runs.length < 2 && facts.ci !== facts.survey) ||
		before.runs.some((run) => !isRecord(run) || run.exitCode !== 0)
	) {
		throw new Error("Cannot reuse before.json: missing, dirty, failed or incompatible survey");
	}
	git(repo, ["merge-base", "--is-ancestor", before.revision.commit, "HEAD"]);
	if (["Survey", "Design"].includes(facts.phase) && facts.commit !== facts.survey) {
		throw new Error("Survey no longer matches the untouched commit");
	}
}

function status(repo: string, state: string, resume: boolean) {
	const facts = readFacts(state);
	const { commit, clean } = revision(repo);
	if (frameworkVersion() !== facts.framework) throw new Error("Framework VERSION drift");
	if (commit !== facts.commit || !clean) throw new Error("Repository drift: check HEAD and uncommitted work");
	checkInventory(repo, state, facts);
	const modules = progress(join(state, "modules.tsv"), facts.modules);
	const places = progress(join(state, "places.tsv"), facts.places);
	if (resume && phases.indexOf(facts.phase) > phases.indexOf("Cut") && (!modules.total || modules.remaining.length)) {
		throw new Error("Reconcile unverified modules before resuming after Cut");
	}
	if (resume && phases.indexOf(facts.phase) > phases.indexOf("Move") && (!places.total || places.remaining.length)) {
		throw new Error("Reconcile unverified places before resuming after Move");
	}
	if (facts.activeBuilders > facts.builderSlots) throw new Error("Active builders exceed the recorded capacity");
	if (resume && (modules.active || places.active || facts.activeBuilders)) {
		throw new Error("Reconcile active work before resume");
	}
	return { ...facts, modules, places };
}

function main([command, first, second, ...extra]: string[]) {
	if (command === "wave" && first && !extra.length) return wave(first, Number(second ?? "2"));
	if (command === "capacity" && second === undefined) return capacity(Number(first ?? "2"));
	if ((command === "status" || command === "resume") && first && second && !extra.length) {
		return status(first, second, command === "resume");
	}
	throw new Error("usage: bun survey/index.ts capacity [threads] | wave <queue.tsv> [threads] | (status|resume) <repo> <state>");
}

if (import.meta.main) {
	try {
		process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)), null, 2)}\n`);
	} catch (error) {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	}
}
