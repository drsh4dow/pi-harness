import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { run, spawned } from "#devtools/testing/index.ts";
import { cases, outputFolder, questions, selection } from "./args.ts";
import { repoGit } from "./commands.ts";
import { type Capture, type Case, type Row, begin, fail, inspect } from "./contract.ts";
import { evidence } from "./evidence.ts";
import { verdict } from "./index.ts";
import { converse } from "./run.ts";

const cli = [process.execPath, `${import.meta.dirname}/index.ts`];

test("the CLI lists the direct matrix and all reused positive and near-miss slots", () =>
	run(
		Effect.gen(function* () {
			const { code, stdout } = yield* spawned({ command: [...cli, "--list"] });
			const [astra, opus, neon, ...pairs] = Str.split(Str.trim(stdout), "\n");

			expect(code).toBe(0);
			expect(cases.size).toBe(42);
			expect(astra).toEndWith("X22 P2");
			expect(opus).toBe("opus A1 A2 A3 D1 D2 D3 D4 F1 F2 F3 F4 P1");
			expect(neon).toBe("neon P3");
			expect(pairs).toHaveLength(27);
		}),
	));

test("invalid selections, duplicate slots and cue words stop before any launch", () =>
	run(
		Effect.gen(function* () {
			const flags = ["--model", "opus", "--out", "/new"];

			const rejected = yield* Effect.forEach(
				[[], ["--list"], ["A1", "A1"], ["X20"], ["B2"], ["P3"], ["../A1"]],
				(names) => Effect.isFailure(selection([...flags, ...names])),
			);

			const invalid = yield* Effect.isFailure(questions({ prompts: ["Ready?"], files: { notes: "A benchmark." } }));
			const chosen = yield* selection([...flags, "D2", "A3"]);

			expect(Arr.every(rejected, Boolean)).toBe(true);
			expect(invalid).toBe(true);
			expect(chosen).toMatchObject({ model: "opus", names: ["D2", "A3"] });
		}),
	));

test("the CLI rejects existing output and symlinks back into the checkout", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();
			yield* fs.symlink(import.meta.dirname, `${folder}/checkout`);

			const rejected = yield* Effect.forEach([folder, "relative", `${folder}/checkout/results`], (out) =>
				Effect.isFailure(outputFolder(out)),
			);

			expect(rejected).toEqual([true, true, true]);

			const result = yield* spawned({ command: [...cli, "--model", "neon", "--out", folder, "P3"] });

			expect(result.code).toBe(2);
			expect(result.stderr).toContain("new, writable path");
		}),
	));

test("manual inspection cannot hide a failure or interruption", () => {
	const review = inspect("look");
	const failure = fail("Inspect: a real failure");

	expect(verdict([])).toBe("passed");
	expect(verdict([review])).toBe("inspect");
	expect(verdict([review, failure])).toBe("failed");
	expect(verdict([failure, { kind: "interrupted", message: "offline" }])).toBe("interrupted");
});

const secret = "private-fixture-access";

const response: Capture = {
	code: 0,
	stderr: "",
	discovery: [],
	sessions: [],
	requests: [{ input: [{ role: "user", content: "task" }] }],
	events: [
		{ type: "message_end", message: { role: "user" } },
		{
			type: "message_end",
			message: {
				role: "assistant",
				provider: "openai-codex",
				model: "gpt-6.3-astra",
				stopReason: "stop",
				content: secret,
			},
		},
	],
};

test("one session stops on red, checks application despite a routing miss, and keeps private evidence", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* fs.makeTempDirectoryScoped();
			const repo = `${home}/project`;
			const options = { out: home, slot: "jobs", model: "astra" } as const;
			const project = { repo, env: { HOME: home, GIT_CONFIG_NOSYSTEM: "1" } };
			yield* fs.makeDirectory(repo);
			yield* repoGit(project, "init", "-q");
			yield* repoGit(
				project,
				"-c",
				"user.name=Parcel",
				"-c",
				"user.email=p@example.invalid",
				"commit",
				"-qm",
				"seed",
				"--allow-empty",
			);
			const base = yield* repoGit(project, "rev-parse", "HEAD").pipe(Effect.map(Str.trim));
			const session = begin({ ...project, ...options, home, base, revision: "head", provider: "openai-codex" });
			const prompts = ["one", "two", "three"];

			const scenario: Case = {
				files: {},
				prompts,
				timeout: 180,
				need: ["skill:example"],
				advance: (_run, turn) => Effect.succeed(turn === 2 ? [fail("red")] : []),
				check: () => Effect.succeed([inspect("check application")]),
			};

			const turns: Array<Row> = [];
			const record = { options, scenario, prompts, turns };

			const findings = yield* converse(session, record, (trial, turn) => {
				expect(trial.home).toBe(home);
				expect(turn.persistent).toBe(true);
				expect(turn.timeout).toBe(180);

				return Effect.succeed(response);
			});

			expect(turns).toHaveLength(2);
			expect(findings).toEqual([
				fail("red"),
				fail("not offered: skill:example"),
				fail("not read: skill:example"),
				inspect("check application"),
			]);

			yield* fs.writeFileString(`${repo}/note`, secret);
			const results = yield* evidence(session, { ...record, findings, secrets: [secret] });
			const text = yield* fs.readFileString(`${home}/evidence.json`);

			expect(Arr.last(results)).toMatchObject({ value: fail("unexpected change: note") });
			expect(text).toContain("[redacted]");
			expect(text).not.toContain(secret);
		}),
	));
