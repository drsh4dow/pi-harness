import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { checkInputsOf } from "./gates.ts";

const scratch = scratchFolder("check-gates-test");

const run = <Value, Failure>(body: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	Effect.runPromise(Effect.provide(body, NodeServices.layer));

const spawnLimit = { timeout: 60_000 };

const checkBin = `${import.meta.dirname}/../../../agent/bin/check`;

const spawned = (argv: ReadonlyArray<string>, { cwd, home }: { readonly cwd: string; readonly home: string }) =>
	Effect.gen(function* () {
		const env = { PATH: Bun.env["PATH"] ?? "", HOME: home, RUNS: `${home}/runs`, PI_CHECK_POLL_MS: "20" };
		const child = Bun.spawn([...argv], { cwd, env, stderr: "pipe" });
		const read = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		const [out, err, code] = yield* Effect.promise(() => read);

		return { code, out, err };
	});

const lintJson = '{"scripts":{"lint":"echo lint >> $RUNS"},"checkInputs":{"lint":["src/lib","lint.json"]}}';

const files = {
	"lint.json": "{}\n",
	"README.md": "# repo\n",
	"src/notes.md": "notes\n",
	"src/lib/a.ts": "export const a = 1;\n",
};

const world = (name: string, packageJson = lintJson) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const home = `${scratch}/${name}`;
		const repo = `${home}/repo`;

		const git = (...args: ReadonlyArray<string>) =>
			spawned(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, home });

		yield* fs.makeDirectory(`${repo}/src/lib`, { recursive: true });
		yield* Effect.forEach(Rec.toEntries(files), ([path, text]) => fs.writeFileString(`${repo}/${path}`, text));
		yield* fs.writeFileString(`${repo}/package.json`, packageJson);
		yield* git("init", "-q");
		yield* git("add", ".");
		yield* git("commit", "-qm", "a");

		const check = (command: ReadonlyArray<string>) => spawned([checkBin, "--", ...command], { cwd: repo, home });
		const edit = (path: string) => fs.writeFileString(`${repo}/${path}`, "\n", { flag: "a" });

		const lines = Effect.orElseSucceed(fs.readFileString(`${home}/runs`), () => "");

		const runsOf = (script: string) =>
			Effect.map(lines, (text) => Arr.filter(Str.split(text, "\n"), Str.startsWith(script)).length);

		return { fs, repo, check, edit, runsOf };
	});

const lint = ["bun", "run", "lint"];

test.concurrent(
	"a gate keeps its receipt when only files outside its check inputs change",
	() =>
		run(
			Effect.gen(function* () {
				const { check, edit, runsOf } = yield* world("outside-inputs");

				yield* check(lint);
				yield* edit("README.md");
				yield* edit("src/notes.md");

				const second = yield* check(lint);
				const runs = yield* runsOf("lint");

				expect({ runs, code: second.code }).toEqual({ runs: 1, code: 0 });
				expect(second.err).toContain("with the same package.json, src/lib, lint.json as this tree");
			}),
		),
	spawnLimit,
);

test.concurrent.each([["src/lib/a.ts"], ["lint.json"], ["package.json"]])(
	"a gate runs again when its check input %p changes",
	(path) =>
		run(
			Effect.gen(function* () {
				const { check, edit, runsOf } = yield* world(`edited-${Str.replaceAll("/", "-")(path)}`);

				yield* check(lint);
				yield* edit(path);
				yield* check(lint);

				const runs = yield* runsOf("lint");

				expect(runs).toBe(2);
			}),
		),
	spawnLimit,
);

test.concurrent(
	"a gate run with extra arguments keys its receipt on the whole tree",
	() =>
		run(
			Effect.gen(function* () {
				const { check, edit, runsOf } = yield* world("extra-arguments");
				const withArgument = [...lint, "--x"];

				yield* check(withArgument);
				yield* edit("README.md");
				yield* check(withArgument);

				const runs = yield* runsOf("lint");

				expect(runs).toBe(2);
			}),
		),
	spawnLimit,
);

test.concurrent.each([
	["made.txt", 1],
	["src/lib/made.txt", 2],
])(
	"a gate that writes %p while it runs runs again only when the file is one of its check inputs",
	(path, expected) =>
		run(
			Effect.gen(function* () {
				const writes = `{"scripts":{"lint":"echo lint >> $RUNS; date +%s%N > ${path}"},"checkInputs":{"lint":["src/lib"]}}`;
				const { check, runsOf } = yield* world(`writes-${String(expected)}`, writes);

				yield* check(lint);
				yield* check(lint);

				const runs = yield* runsOf("lint");

				expect(runs).toBe(expected);
			}),
		),
	spawnLimit,
);

const gatesJson =
	'{"scripts":{"check":"bun run --parallel lint types test","lint":"echo lint >> $RUNS","types":"echo types >> $RUNS","test":"echo test >> $RUNS; test -f fixed"},"checkInputs":{"lint":["src/lib"],"types":["src/lib"]}}';

const check = ["bun", "run", "check"];

const gateShown = (err: string, gate: string) =>
	Option.getOrElse(Arr.findFirst(Str.split(err, "==> "), Str.startsWith(`bun run ${gate} <==\n`)), () => "");

test.concurrent(
	"bun run check keeps each passing gate's receipt when another gate fails, and a rerun runs only the fixed gate",
	() =>
		run(
			Effect.gen(function* () {
				const { fs, repo, check: checked, runsOf } = yield* world("gates", gatesJson);

				const failed = yield* checked(check);

				yield* fs.writeFileString(`${repo}/fixed`, "");

				const fixed = yield* checked(check);
				const runs = yield* Effect.forEach(["lint", "types", "test"], runsOf);

				expect({ failed: failed.code, fixed: fixed.code, runs }).toEqual({ failed: 1, fixed: 0, runs: [1, 1, 2] });
				expect(gateShown(failed.err, "test")).not.toContain("check: receipt");
				expect(gateShown(failed.err, "lint")).toContain("check: receipt");
				expect(gateShown(fixed.err, "lint")).toContain("so it did not run again");
				expect(gateShown(fixed.err, "test")).not.toContain("so it did not run again");
			}),
		),
	spawnLimit,
);

const chainedCheckJson =
	'{"scripts":{"check":"bun run --parallel lint types && echo done","lint":"echo lint >> $RUNS","types":"echo types >> $RUNS"}}';

test.concurrent(
	"a check script of any other shape runs as one command with one receipt",
	() =>
		run(
			Effect.gen(function* () {
				const { check: checked, runsOf } = yield* world("other-shape", chainedCheckJson);

				const first = yield* checked(check);
				const second = yield* checked(check);
				const runs = yield* Effect.forEach(["lint", "types"], runsOf);

				expect({ code: second.code, runs }).toEqual({ code: 0, runs: [1, 1] });
				expect(first.err).not.toContain("==>");
				expect(second.err).toContain("`bun run check` passed on this tree");
			}),
		),
	spawnLimit,
);

test.each([
	["no package.json field", "{}", lint],
	["a package.json that is not JSON", "{", lint],
	["an entry that is not a list of paths", '{"checkInputs":{"lint":"src"}}', lint],
	["another script", '{"checkInputs":{"lint":["src"]}}', ["bun", "run", "types"]],
	["a command with extra arguments", '{"checkInputs":{"lint":["src"]}}', [...lint, "--fix"]],
])("%s gives no check inputs, so the receipt keys on the whole tree", (_reason, text, command) => {
	expect(checkInputsOf(command)(text)).toEqual(Option.none());
});

test("a gate's check inputs are package.json and the paths its entry lists", () => {
	expect(checkInputsOf(lint)('{"checkInputs":{"lint":["src","a.json"]}}')).toEqual(
		Option.some(["package.json", "src", "a.json"]),
	);
});
