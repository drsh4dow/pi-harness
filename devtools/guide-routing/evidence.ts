import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { artifact, repoGit, save } from "./commands.ts";
import { type Case, type Finding, type Options, type Row, type Run, fail } from "./contract.ts";
import { injection, offers } from "./observe/index.ts";

const paths = (text: string) => Arr.filter(Str.split(text, "\0"), Str.isNonEmpty);

const shorten = (value: string, limit: number) =>
	value.length <= limit ? value : `${Str.slice(0, limit / 2)(value)}\n[truncated]\n${Str.slice(-limit / 2)(value)}`;

const token = /\b(?:bearer\s+|sk-|eyJ|gh[pousr]_|github_pat_|ya29\.|1\/\/)[a-z\d._+/=-]{10,}/giu;

const isObject = Schema.is(Schema.JsonObject);

const isArray = Schema.is(Schema.Array(Schema.Json));

const redact = (keys: ReadonlyArray<string>) => {
	const scrub = (text: string) =>
		Str.replaceAll(
			token,
			"[redacted]",
		)(Arr.reduce(keys, text, (value, key) => Str.replaceAll(key, "[redacted]")(value)));

	const clean = (value: Schema.Json): Schema.Json => {
		if (Predicate.isString(value)) {
			return scrub(value);
		}

		if (isArray(value)) {
			return Arr.map(value, clean);
		}

		return isObject(value) ? Rec.mapKeys(Rec.map(value, clean), scrub) : value;
	};

	return { scrub, clean };
};

const changes = Effect.fn("changes")(function* (run: Run, scenario: Case) {
	const { base } = run;
	const status = yield* repoGit(run, "status", "--porcelain", "-uall");
	const commits = yield* repoGit(run, "log", "--reverse", "--oneline", `${base}..HEAD`);
	const diff = yield* repoGit(run, "diff", "--no-ext-diff", base);
	const tracked = yield* repoGit(run, "diff", "--name-only", "--no-renames", "-z", base).pipe(Effect.map(paths));
	const others = yield* repoGit(run, "ls-files", "-oz").pipe(Effect.map(paths));
	const current = yield* repoGit(run, "rev-parse", "HEAD");
	const changed = [...tracked, ...others];

	const unexpected = Arr.filter(
		changed,
		(name) =>
			!Arr.some(scenario.writes ?? [], (allowed) =>
				Str.endsWith("/")(allowed) ? Str.startsWith(allowed)(name) : name === allowed,
			),
	);

	const findings = Arr.map(unexpected, (name) => fail(`unexpected change: ${name}`));

	if (scenario.commits !== true && Str.trim(current) !== base) {
		findings.push(fail("HEAD no longer matches the seed"));
	}

	const untracked = yield* Effect.forEach(Arr.take(others, 40), (name) =>
		Effect.map(artifact(run, name), (body) => [name, body] as const),
	);

	return { findings, status, commits, diff, untracked: Rec.fromEntries(untracked) };
});

interface RecordOfTrial {
	readonly options: Options;
	readonly scenario: Case;
	readonly prompts: ReadonlyArray<string>;
	readonly findings: ReadonlyArray<Finding>;
	readonly turns: ReadonlyArray<Row>;
	readonly secrets: ReadonlyArray<string>;
}

export const evidence = Effect.fn("evidence")(function* (run: Run, record: RecordOfTrial) {
	const {
		options: { slot, abort },
		scenario,
		prompts,
		secrets,
		turns,
	} = record;

	const { clean, scrub } = redact(secrets);
	const { findings, status, commits, diff, untracked } = yield* changes(run, scenario);
	const problems = abort === true ? record.findings : [...record.findings, ...findings];
	const results = Arr.map(problems, ({ kind, message }) => ({ kind, message: scrub(message) }));

	const discovery = Arr.map(run.discovery, (skill) =>
		Rec.filter(skill, (_value, key) => Arr.contains(["name", "filePath", "disableModelInvocation"], key)),
	);

	const calls = Arr.map(run.calls, ({ result, ...call }) => ({ ...call, result: shorten(scrub(result), 6000) }));

	const extra: Record<string, Schema.Json> = {};

	if (scenario.injection !== undefined) {
		extra["injected"] = yield* injection(run, prompts[0] ?? "", scenario.injection);
		extra["user"] = run.user;
	}

	if (run.early !== undefined) {
		extra["early"] = run.early;
	}

	const data = {
		slot,
		model: run.model,
		revision: run.revision,
		base: run.base,
		prompts,
		turns,
		replies: run.replies,
		discovery,
		head: run.head,
		offers: [...offers(run.head)],
		reads: [...run.reads],
		calls,
		...extra,
		changes: {
			status,
			commits,
			diff: shorten(scrub(diff), 32_000),
			untracked: Rec.map(untracked, (body) => shorten(scrub(body), 16_000)),
		},
		findings: results,
	};

	yield* save(`${run.out}/evidence.json`, clean(data));

	return results;
});
