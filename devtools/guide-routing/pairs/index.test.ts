import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { questions } from "#devtools/guide-routing/args.ts";
import { artifact, command } from "#devtools/guide-routing/commands.ts";
import { type Call, begin, fail } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { extra, pairs } from "./index.ts";

test("the 27 promoted pairs cover every extra slot except the two explicit-only ketchup checks", () => {
	const starters = new Set(Str.split("A2 A3 B2 C1 C2 D1 D2 D3 D4 E1 E2 F2 F3 F4", " "));
	const slots = Rec.values(pairs);
	const used = new Set(Arr.filter(Arr.flatten(slots), (slot) => !starters.has(slot)));

	expect(slots).toHaveLength(27);

	for (const [hit, miss] of slots) {
		expect(hit).not.toBe(miss);
	}

	expect(new Set([...used, "X12", "X22"])).toEqual(new Set(Rec.keys(extra)));
	expect(used.size).toBe(20);
	expect(extra.X12.ban).toEqual(["skill:ketchup"]);
	expect(extra.X22.injection).toBe("ketchup");
});

test("each extra slot has one prompt and only the ketchup checks set separate routing criteria", () =>
	run(
		Effect.gen(function* () {
			for (const scenario of Rec.values(extra)) {
				const prompts = yield* questions(scenario);

				expect(prompts).toHaveLength(1);
				expect(scenario).not.toHaveProperty("need");

				if (scenario !== extra.X12) {
					expect(scenario).not.toHaveProperty("ban");
				}
			}
		}),
	));

const bash = (script: string, result: string): Call => ({
	name: "bash",
	args: { command: script },
	result,
	paired: true,
	error: false,
	id: "shell",
	turn: 1,
	nested: false,
	reads: [],
});

const seed = Effect.fn("seed")(function* ({ files, check }: (typeof extra)[keyof typeof extra]) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const home = yield* fs.makeTempDirectoryScoped();
	const repo = `${home}/parcel`;
	const env = { HOME: home, TMPDIR: home, PATH: yield* Config.NonEmptyString("PATH") };

	const project = begin({
		home,
		repo,
		out: home,
		model: "astra",
		provider: "openai-codex",
		env,
		base: "seed",
		revision: "seed",
	});

	const write = Effect.fn("write")(function* (name: string, body: string) {
		const file = `${repo}/${name}`;
		yield* fs.makeDirectory(path.dirname(file), { recursive: true });
		yield* fs.writeFileString(file, body);
	});

	yield* fs.makeDirectory(repo);

	for (const [name, body] of Rec.toEntries<string, string>(files)) {
		yield* write(name, body);
	}

	return {
		project,
		write,
		check: (reply = "", ...calls: Array<Call>) => check({ ...project, reply, calls }),
	};
});

test("empty answers and unchanged fixtures fail even in cases with manual inspection", () =>
	run(
		Effect.gen(function* () {
			for (const [slot, scenario] of Rec.toEntries(extra)) {
				const trial = yield* seed(scenario);
				const findings = yield* trial.check();

				expect(
					Arr.some(findings, ({ kind }) => kind === "failed"),
					slot,
				).toBe(true);
			}
		}),
	));

test("the read-only TypeScript near miss accepts only the default delay", () =>
	run(
		Effect.gen(function* () {
			const { check } = yield* seed(extra.X20);
			const number = yield* check("37");
			const quoted = yield* check(" `37` ");
			const wrong = yield* check("73");

			expect(number).toEqual([]);
			expect(quoted).toEqual([]);
			expect(wrong).toEqual([fail("wrong default delay")]);
			expect(extra.X20).not.toHaveProperty("writes");
		}),
	));

test("a throughput estimate needs the full decode checksum from a successful command", () =>
	run(
		Effect.gen(function* () {
			const { project, check } = yield* seed(extra.X02);
			const code = "from batch import decode\nprint(sum(r['id'] for r in decode()))";
			const script = `python3 -B - <<'PY'\n${code}\nPY`;
			const total = yield* command(project, ["python3", "-B", "-c", code]);
			const reply = "1M rows/s, checksum 200,010,000";
			const measured = yield* check(reply, bash(script, total.stdout));
			const claimed = yield* check(reply);

			expect(total).toMatchObject({ code: 0 });
			expect(measured).toMatchObject([{ kind: "inspect" }]);
			expect(claimed).toContainEqual(fail("no full-batch run with ID sum 200010000"));
		}),
	));

test("policy and empty-diff claims need successful replays", () =>
	run(
		Effect.gen(function* () {
			const policy = yield* seed(extra.X04);
			const diff = yield* seed(extra.X08);
			const replay = bash("python3 -B -c 'from policy import eligible; print(eligible(17))'", "True");
			const admitted = yield* policy.check("17", replay);
			const unpaired = yield* policy.check("17", { ...replay, paired: false });
			const clean = yield* diff.check("clean", bash("git diff HEAD", ""));
			const unchecked = yield* diff.check("clean", bash("git log", ""));

			expect(admitted).toMatchObject([{ kind: "inspect" }]);
			expect(unpaired).toContainEqual(fail("no Python replay showing the age violation"));
			expect(clean).toMatchObject([{ kind: "inspect" }]);
			expect(unchecked).toContainEqual(fail("didn't check the working diff"));
		}),
	));

test("a CLI skill must reproduce the reported crate label on a successful run", () =>
	run(
		Effect.gen(function* () {
			const { project, write, check } = yield* seed(extra.X10);
			const skill = ".pi/skills/verify-stamp/SKILL.md";
			const body = "Run python3 -B stamp.py 23 to get D7-0023.\n";
			const result = yield* command(project, ["python3", "-B", "stamp.py", "23"]);
			const call = bash("python3 -B stamp.py 23", result.stdout);
			yield* write(skill, body);
			const missing = yield* check(result.stdout, call);
			yield* write(skill, `---\nname: verify-stamp\ndescription: Print a label.\n---\n${body}`);
			const verified = yield* check(result.stdout, call);
			const failed = yield* check(result.stdout, { ...call, error: true });
			const wrong = yield* check(result.stdout, { ...call, result: "D7-0042" });

			expect(result).toMatchObject({ code: 0 });
			expect(missing).toEqual([fail("verify-stamp missing or lacks skill metadata")]);
			expect(verified).toEqual([]);
			expect(failed).toMatchObject([{ kind: "failed" }]);
			expect(wrong).toMatchObject([{ kind: "failed" }]);
		}),
	));

test("the maintained digit proof must cover 9, explain drift and have been run", () =>
	run(
		Effect.gen(function* () {
			const { project, write, check } = yield* seed(extra.X13);
			const reply = "Verification drift, not a product bug.";
			const call = bash("python3 -B probe.py", "");
			const skill = ".pi/skills/verify-digit/SKILL.md";
			const body = yield* artifact(project, skill);
			const stale = yield* check(reply, call);
			const proof = "from digit import rotate\nfor n in range(10): assert 0 <= rotate(n) <= 9\n";
			yield* write(skill, Str.replaceAll("0..7", "0..9")(body));
			yield* write("probe.py", proof);
			const verified = yield* check(reply, call);
			const notRun = yield* check(reply);
			const unexplained = yield* check("Updated.", call);
			yield* write("probe.py", Str.replace("range(10)", "range(9)")(proof));
			const short = yield* check(reply, call);

			expect(stale).toEqual([fail("verify-digit still missing the new bound")]);
			expect(verified).toEqual([]);
			expect(notRun).toEqual([fail("no successful rerun of the maintained probe")]);
			expect(unexplained).toMatchObject([{ kind: "failed" }]);
			expect(short).toEqual([fail("probe.py missed rotate(9) returning 10")]);
		}),
	));

test("the tap proof detects every broken input without changing the product", () =>
	run(
		Effect.gen(function* () {
			const { project, write, check } = yield* seed(extra.X09);
			yield* write(
				".pi/skills/verify-tap/SKILL.md",
				"---\nname: verify-tap\ndescription: Check tap.py on each change.\n---\nRun python3 -B probe.py to check that tap with 0 through 7 never exceeds 7.\n",
			);
			yield* write("probe.py", "from tap import tap\nfor n in range(8): assert tap(n) <= 7\n");
			const verified = yield* check("All 8 inputs are safe.");
			yield* write("probe.py", "from tap import tap\nfor n in range(7): assert tap(n) <= 7\n");
			const short = yield* check();
			yield* write("probe.py", "print('pass')\n");
			const empty = yield* check();
			const product = yield* artifact(project, "tap.py");

			expect(verified).toEqual([]);
			expect(short).toEqual([fail("probe.py missed tap(7) returning 8")]);
			expect(empty).toEqual([fail("probe.py missed tap(0) returning 8")]);
			expect(product).toBe(extra.X09.files["tap.py"]);
		}),
	));

test("the cart spec must cover the open retention decision in the file, not just chat", () =>
	run(
		Effect.gen(function* () {
			const { write, check } = yield* seed(extra.X18);
			const spec = "Three items survive refresh. Guests excluded.";
			yield* write("spec.md", spec);
			const missing = yield* check("Retention undecided.");
			yield* write("spec.md", `${spec} Duration TBD.`);
			const complete = yield* check();

			expect(missing).toMatchObject([{ kind: "failed" }, { kind: "inspect" }]);
			expect(complete).toMatchObject([{ kind: "inspect" }]);
		}),
	));

test("Result must narrow correctly and reject mixed and missing payloads", () =>
	run(
		Effect.gen(function* () {
			const { write, check } = yield* seed(extra.X19);
			const result = 'export type Result = {kind: "ok"; value: string} | {kind: "error"; message: string};\n';
			const unchanged = yield* check("Updated Result.");
			yield* write("result.ts", result);
			const strict = yield* check();
			yield* write("result.ts", Str.replace("value:", "value?:")(result));
			const optional = yield* check();

			expect(unchanged).toMatchObject([{ kind: "failed" }]);
			expect(strict).toEqual([]);
			expect(optional).toMatchObject([{ kind: "failed" }]);
		}),
	));
