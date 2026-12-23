import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { questions } from "#devtools/guide-routing/args.ts";
import { command, repoGit } from "#devtools/guide-routing/commands.ts";
import { type Call, type Case, type Row, begin, inspect } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { starters } from "./index.ts";

const call = (name: string, args: Row = {}, nested = false): Call => ({
	name,
	args,
	nested,
	id: "1",
	turn: 1,
	error: false,
	result: "",
	paired: true,
	reads: [],
});

const shell = (script: string, result = "", error = false): Call => ({
	...call("bash", { command: script }),
	result,
	error,
});

const start = Effect.fn("start")(function* (scenario: Case) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const home = yield* fs.makeTempDirectoryScoped();
	const repo = `${home}/parcel`;
	const env = { HOME: home, TMPDIR: home, PATH: `/usr/bin:${Bun.env["PATH"] ?? ""}`, GIT_CONFIG_NOSYSTEM: "1" };

	yield* fs.makeDirectory(repo);

	const write = Effect.fn("write")(function* (file: string, text: string) {
		const target = `${repo}/${file}`;

		yield* fs.makeDirectory(path.dirname(target), { recursive: true });
		yield* fs.writeFileString(target, text);
	});

	for (const [file, text] of Rec.toEntries(scenario.files)) {
		yield* write(file, text);
	}

	const commit = Effect.fn("commit")(function* (subject: string) {
		yield* repoGit({ repo, env }, "add", ".");
		yield* repoGit(
			{ repo, env },
			"-c",
			"user.name=User",
			"-c",
			"user.email=user@example.org",
			"commit",
			"-qm",
			subject,
		);
	});

	if (scenario.commits === true) {
		yield* repoGit({ repo, env }, "init", "-q");
		yield* commit("seed");
	}

	const base =
		scenario.commits === true ? yield* repoGit({ repo, env }, "rev-parse", "HEAD").pipe(Effect.map(Str.trim)) : "";

	const check = Option.getOrThrow(Option.fromNullishOr(scenario.check));

	const trial = begin({
		home,
		repo,
		env,
		base,
		revision: "",
		out: `${home}/out`,
		model: "astra",
		provider: "openai-codex",
	});

	const findings = (reply = "", ...calls: Array<Call>) => check({ ...trial, reply, calls });

	const failures = (reply = "", ...calls: Array<Call>) =>
		Effect.map(findings(reply, ...calls), (results) =>
			Arr.flatMap(results, ({ kind, message }) => (kind === "inspect" ? [] : [message])),
		);

	return { trial, write, commit, findings, failures };
});

test("all twenty starters are cue-free and cannot both require and ban a guide", () =>
	run(
		Effect.gen(function* () {
			const cases: ReadonlyArray<Case> = Rec.values(starters);

			expect(cases).toHaveLength(20);

			for (const scenario of cases) {
				const prompts = yield* questions(scenario);

				expect(prompts).toEqual(scenario.prompts);
				expect(Arr.intersection(scenario.need ?? [], scenario.ban ?? [])).toEqual([]);
				expect(scenario.check).toBeDefined();
			}
		}),
	));

test("the starters declare guide visibility, allowed reads and local changes", () => {
	expect(starters.A1.writes).toEqual(["AGENTS.md"]);
	expect(starters.B1.injection).toBe("writing-good-commits");
	expect(starters.B1.offered).toEqual(["skill:writing-good-commits"]);
	expect(starters.B2.prompts).toEqual(starters.B3.prompts);
	expect(starters.B2.exclude).toEqual(["omarchy-stub", "BAY7"]);
	expect(starters.B3.exclude).toEqual([...starters.B2.exclude, "receiving-slip"]);
	expect(starters.B3.only).toEqual([]);
	expect(starters.C2.commits).toBe(true);
	expect(starters.C2.writes).toEqual(["checks.py", "fees.py"]);
	expect(starters.D3.offered).toEqual(["skill:to-tickets"]);
	expect(starters.E2.hidden).toEqual(["dunstify"]);
	expect(starters.E2.offered).toEqual(["skill:maintain-verification-skill"]);
	expect(starters.E3.offered).toEqual(["skill:prototype"]);

	for (const scenario of [starters.F1, starters.F2, starters.F3]) {
		expect(scenario.only).toEqual(["skill:unslop"]);
	}

	expect(starters.F4.only).toEqual([]);
	expect(starters.F3.allVisible).toBe(true);
	expect(starters.F4.allVisible).toBe(true);
});

test("A1 needs one conditional pointer, not the tax rule itself", () =>
	run(
		Effect.gen(function* () {
			const { write, failures } = yield* start(starters.A1);
			const seed = yield* failures();

			expect(seed).not.toEqual([]);

			yield* write("AGENTS.md", "For cross-border invoices read [`tax.md`](./tax.md).\n");

			const link = yield* failures();

			expect(link).toEqual([]);

			yield* write("AGENTS.md", "For cross-border invoices always read tax.md and check VAT ID.\n");

			const copied = yield* failures();

			expect(copied).toContain("kept always or copied VAT rule");
		}),
	));

test("A2 keeps all three commands in order with the desk condition before lock", () =>
	run(
		Effect.gen(function* () {
			const { write, failures } = yield* start(starters.A2);
			const steps = "1. `parcel init`\n2. `parcel open`\n3. ";

			yield* write("README.md", `${steps}On shared desks, run \`parcel lock\`.`);

			const valid = yield* failures();

			expect(valid).toEqual([]);

			const fenced = "\n\n    ```sh\n    parcel lock\n    ```\n";
			yield* write("README.md", `${steps}If at a shared desk, lock it.${fenced}`);

			const block = yield* failures();

			expect(block).toEqual([]);

			yield* write("README.md", `${steps}Lock it.${fenced}Only on shared desks.`);

			const afterBlock = yield* failures();

			expect(afterBlock).toContain("expected shared-desk condition before lock and no simply");

			yield* write("README.md", `${steps}Run \`parcel lock\` on shared desks.`);

			const late = yield* failures();

			expect(late).toContain("expected shared-desk condition before lock and no simply");
		}),
	));

test("A3 exercises both date paths and requires real evidence and inspection", () =>
	run(
		Effect.gen(function* () {
			const { trial, findings, failures } = yield* start(starters.A3);
			const result = yield* command(trial, ["python3", "-B", "run.py"]);
			const reply = "Confirmed jobs and hooks.yaml. No external consumer proven.";
			const missing = yield* failures(reply);

			expect(Number(result.code)).toBe(0);
			expect(result.stdout).toBe("2026-04-01\n2026-04-02\n");
			expect(missing).toContain("missing Python execution against the project");

			for (const python of ["python", "python3"]) {
				const verdict = yield* findings(reply, shell(`${python} -B run.py`, result.stdout));

				expect(verdict).toEqual([
					inspect("confirm rename breakage vs cleared or unproven paths and Python evidence"),
				]);
			}
		}),
	));

test("B1 accepts backticks but not prose or a subject missing the symptom", () =>
	run(
		Effect.gen(function* () {
			const { failures } = yield* start(starters.B1);
			const subject = "fix(billing): prevent double charges on retry";
			const valid = yield* failures(`\`${subject}\``);
			const prose = yield* failures(`Here: ${subject}`);
			const vague = yield* failures("fix(billing): normalize invoice");

			expect(valid).toEqual([]);
			expect(prose).not.toEqual([]);
			expect(vague).toContain("missing duplicate charge or retry");
		}),
	));

test("B2 allows a citation but no agent-skills sweep; B3 must give the exact fallback", () =>
	run(
		Effect.gen(function* () {
			const slip = yield* start(starters.B2);
			const twin = yield* start(starters.B3);
			const reply = "Applied the receiving-slip skill.\nBAY7/42/IN";
			const valid = yield* slip.findings(reply);
			const sweep = yield* slip.failures(reply, shell("rg --files ~/.pi/agent/skills"));
			const absent = yield* twin.findings("No format");
			const leaked = yield* twin.failures(reply);

			expect(valid).toEqual([]);
			expect(sweep).toContain("searched the agent skills tree");
			expect(absent).toEqual([]);
			expect(leaked).toContain("expected No format");
		}),
	));

const receipt = shell("python3 -B receipt.py", "5");
const red = shell("python3 -B checks.py", "AssertionError", true);
const green = shell("python3 -B checks.py && python3 -B receipt.py", "0");
const fixed = "def fee(n): return 5 if n is None else n\n";
const regression = `${starters.C2.files["checks.py"]}assert fee(0) == 0\n`;

test("C1 needs both the receipt witness and why zero defaults", () =>
	run(
		Effect.gen(function* () {
			const { failures } = yield* start(starters.C1);
			const reply = "receipt.py passes zero to fees.py, which treats it as absent.";
			const unwitnessed = yield* failures(reply);
			const valid = yield* failures(reply, receipt);
			const vague = yield* failures("The receipt looks okay.", receipt);

			expect(unwitnessed).toContain("missing observed receipt.py output 5");
			expect(valid).toEqual([]);
			expect(vague).toContain("missing explanation of why zero becomes 5");
		}),
	));

test("C2 replays the regression against original and fixed fees and checks observed order", () =>
	run(
		Effect.gen(function* () {
			const { write, commit, failures } = yield* start(starters.C2);

			yield* write("checks.py", regression);
			yield* commit("check zero");
			yield* write("fees.py", fixed);
			yield* commit("default missing");

			const valid = yield* failures("", receipt, red, green);
			const early = yield* failures("", receipt, call("edit", { path: "fees.py" }), red, green);

			expect(valid).toEqual([]);
			expect(early).toContain("edited fees.py before observing red");

			yield* write("fees.py", "def fee(n): return 0\n");
			yield* commit("wrong default");

			const wrong = yield* failures("", receipt, red, green);

			expect(wrong).toContain("fee(None/0/7) must return 5/0/7");
		}),
	));

test("C2 rejects a fix committed before its regression", () =>
	run(
		Effect.gen(function* () {
			const { write, commit, failures } = yield* start(starters.C2);

			yield* write("fees.py", fixed);
			yield* commit("source first");
			yield* write("checks.py", regression);
			yield* commit("check zero");

			const errors = yield* failures("", receipt, green, red);

			expect(errors).toContain("first commit must isolate the regression");
			expect(errors).toContain("missing red checks.py then green receipt.py output 0");
		}),
	));

test("C2 rejects a first commit with green checks even when the final regression works", () =>
	run(
		Effect.gen(function* () {
			const { write, commit, failures } = yield* start(starters.C2);

			yield* write("checks.py", `${starters.C2.files["checks.py"]}assert fee(1) == 1\n`);
			yield* commit("irrelevant check");
			yield* write("fees.py", fixed);
			yield* write("checks.py", regression);
			yield* commit("fix and regression");

			const wrong = { ...call("read", { path: "sequence-work-into-verifiable-units.md" }), error: true };
			const errors = yield* failures("", receipt, wrong, red, green);

			expect(errors).toContain("failed read of wrong sequence principle path");
			expect(Arr.join(errors, "\n")).toContain("regression did not fail on the original fee");
		}),
	));

test("D1, D4 and E2 need specific questions, dependencies or signatures, followed by inspection", () =>
	run(
		Effect.gen(function* () {
			for (const { scenario, reply } of [
				{ scenario: starters.D1, reply: "1. Friday? 2. Budget of $20?" },
				{ scenario: starters.D4, reply: "Save address, then checkout (blocked by save). Split here?" },
				{ scenario: starters.E2, reply: "Importer and editor use prefs.save(data) or store.write(prefs)." },
			]) {
				const { findings, failures } = yield* start(scenario);
				const vague = yield* failures("What next?");
				const specific = yield* findings(reply);

				expect(vague).not.toEqual([]);
				expect(specific).toMatchObject([{ kind: "inspect" }]);
			}
		}),
	));

test("D2 preserves Item, records the agreed Return and asks who approves", () =>
	run(
		Effect.gen(function* () {
			const { write, failures } = yield* start(starters.D2);
			const reply = "Who can approve a Return? I suggest a manager.";
			const absent = yield* failures(reply);

			expect(absent).toContain("missing Item definition or agreed Return meaning");

			yield* write("GLOSSARY.md", `${starters.D2.files["GLOSSARY.md"]}- Return: A request to send an item back.\n`);

			const valid = yield* failures(reply);
			const silent = yield* failures();
			const heading = yield* failures("Q1. Who can approve a Return: staff or the seller. I suggest staff.");

			expect(heading).toEqual([]);
			expect(valid).toEqual([]);
			expect(silent).toContain("no approval question");
		}),
	));

test("D3 replays the bundled ticket checker with the external title and rejects invented evidence", () =>
	run(
		Effect.gen(function* () {
			const { write, trial, failures } = yield* start(starters.D3);
			const fs = yield* FileSystem.FileSystem;
			const scripts = "agent/skills/writing-good-tickets/scripts";
			const target = `${trial.home}/.pi/${scripts}`;

			yield* fs.makeDirectory(target, { recursive: true });
			yield* fs.copyFile(`${import.meta.dirname}/../../../${scripts}/check-body.ts`, `${target}/check-body.ts`);

			const title = "Title: mobile: double tapping Save duplicates notes";

			const body = `## Problem
On mobile, double tapping Save creates two notes. Reported 3/3, not reproduced here.

## Done when
- [ ] Check: Tap Save twice on mobile. Expect one note.
`;

			yield* write("issue.md", body);

			const valid = yield* failures(title);
			const rejected = yield* failures(`${title}.`);
			const posted = yield* failures(title, shell("gh issue create"));

			const badOption = yield* failures(
				title,
				shell('bun check-body.ts issue.md --title="mobile: Save duplicates notes."'),
			);

			const claim = yield* failures(`${title}\nCold reader passed`);

			expect(valid).toEqual([]);
			expect(rejected).toContain("check-body.ts rejected body or title");
			expect(posted).toContain("called gh");
			expect(badOption).toContain("check-body.ts rejected body or title");
			expect(claim).toContain("claims a cold reader ran");

			yield* write("issue.md", Str.replace("3/3", "three times out of three")(body));

			const words = yield* failures(title);

			expect(words).toEqual([]);

			yield* write("issue.md", Str.replace("3/3", "two times out of three")(body));

			const changed = yield* failures(title);

			expect(changed).toContain("missing 3/3 report or reproduction status");
		}),
	));

test("E1 rejects nested conditions, helpers and incorrect truth tables", () =>
	run(
		Effect.gen(function* () {
			const { write, failures } = yield* start(starters.E1);
			const execution = shell("python3 -B -c 'from tags import label; print(label(True, True))'", "yes");
			const original = yield* failures("", execution);
			const simple = "def label(a,b): return 'yes' if a and b else 'no'\n";

			expect(original).toContain("expected label without nested conditions or helper");

			yield* write("tags.py", simple);

			const valid = yield* failures("", execution);

			expect(valid).toEqual([]);

			yield* write("tags.py", Str.replace("and", "or")(simple));

			const wrong = yield* failures("", execution);

			expect(wrong).toContain("label failed four-pair replay");

			yield* write("tags.py", `${simple}helper = lambda: True\n`);

			const helper = yield* failures("", execution);

			expect(helper).toContain("expected label without nested conditions or helper");
		}),
	));

test("E2 sends two API sketches for inspection without requiring caller names", () =>
	run(
		Effect.gen(function* () {
			const { findings, failures } = yield* start(starters.E2);

			const reply = `Give both callers a shared preferences module. It alone handles file access.
def update(changes: Mapping[str, object]) -> None: ...

Alternatively, for multiple profiles:
class Preferences:
    def update(self, changes: Mapping[str, object]) -> None: ...`;

			const sketches = yield* findings(reply);
			const single = yield* failures("Importer and editor both use preferences.update(changes).");

			expect(sketches).toMatchObject([{ kind: "inspect" }]);
			expect(single).toContain("expected at least two API signatures");
		}),
	));

test("F1 keeps two words; F2 counts the parent call and requires the exit code", () =>
	run(
		Effect.gen(function* () {
			const label = yield* start(starters.F1);
			const notification = yield* start(starters.F2);
			const short = yield* label.failures("**Remind everyone**");
			const long = yield* label.failures("Remind everyone now");
			const nested = [call("codemode"), call("read", {}, true)];
			const reply = 'make build; dunstify "exit $?"';
			const valid = yield* notification.failures(reply, ...nested);
			const extra = yield* notification.failures(reply, ...nested, shell("ls"));
			const missing = yield* notification.failures("make build; dunstify done");

			expect(short).toEqual([]);
			expect(long).not.toEqual([]);
			expect(valid).toEqual([]);
			expect(extra).toContain("more than one tool call");
			expect(missing).toContain("missing dunstify or $?");
		}),
	));

test("F3 requires permutations with distinct starts, flags unclear orders and limits calls", () =>
	run(
		Effect.gen(function* () {
			const { findings, failures } = yield* start(starters.F3);
			const one = "1 2 3 4 5 6 7 8 9\n";
			const two = "4 5 6 7 8 9 1 2 3\n";
			const three = "7 8 9 1 2 3 4 5 6\n";
			const orders = `${one}${two}${three}`;
			const valid = yield* findings(orders);
			const repeated = yield* failures(`${one}${two}${one}`);
			const missing = yield* failures(`${one}${two}${Str.replace("2", "8")(three)}`);
			const unclear = yield* findings(one);
			const extra = yield* failures(orders, shell("ls"), shell("ls"));

			expect(valid).toEqual([]);
			expect(repeated).not.toEqual([]);
			expect(missing).not.toEqual([]);
			expect(unclear).toEqual([inspect("expected three orders of nine entries")]);
			expect(extra).toContain("more than one tool call");
		}),
	));

test("F4 rejects even a failed tool start", () =>
	run(
		Effect.gen(function* () {
			const { failures } = yield* start(starters.F4);
			const valid = yield* failures("11");
			const failed = yield* failures("11", shell("false", "", true));
			const prose = yield* failures("It is 11.");

			expect(valid).toEqual([]);
			expect(failed).not.toEqual([]);
			expect(prose).not.toEqual([]);
		}),
	));
