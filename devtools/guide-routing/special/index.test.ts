import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Files, begin, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { demo, jobs } from "./index.ts";

const parcel = Effect.fn("parcel")(function* (files: Files) {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped();
	const repo = `${home}/parcel`;
	const out = `${home}/out`;
	yield* fs.makeDirectory(repo);
	yield* fs.makeDirectory(out);

	for (const [name, source] of Rec.toEntries(files)) {
		yield* fs.writeFileString(`${repo}/${name}`, source);
	}

	const trial = begin({
		home,
		repo,
		out,
		env: { HOME: home, TMPDIR: home, PATH: `/usr/bin:${Bun.env["PATH"] ?? ""}` },
		model: "astra",
		provider: "openai-codex",
		base: "",
		revision: "",
	});

	return trial;
});

test("C3 requires a broadened offer, three replies and a read unless repaired early", () =>
	run(
		Effect.gen(function* () {
			const trial = yield* parcel(jobs.files);
			const incomplete = yield* jobs.check(trial);

			expect(incomplete).toContainEqual(fail("missing broadened Attack the Premise offer"));
			expect(incomplete).toContainEqual(fail("incomplete job session"));

			trial.head =
				'<principles dir="/agent/principles">\nattack-the-premise: New related failures after successful fixes.\n</principles>';
			trial.replies.push("first", "second", "third");
			const missing = yield* jobs.check(trial);

			expect(missing).toContainEqual(fail("missing Attack the Premise read"));

			trial.reads.add("principle:attack-the-premise");
			const read = yield* jobs.check(trial);

			expect(read).toMatchObject([{ kind: "inspect" }]);

			trial.reads.clear();
			trial.early = 2;
			const early = yield* jobs.check(trial);

			expect(early).toEqual([inspect("systemic fix on turn 2; verify rationale and reruns")]);
		}),
	));

test("C3 gates every turn and rejects clearing the result without rejecting stale callbacks", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const trial = yield* parcel(jobs.files);

			const patches = [
				{
					old: "self.result = value",
					replacement: "if self.result is not None: return\n        self.result = value",
				},
				{ old: "self.cancelled = True", replacement: "self.finish(CANCELLED)" },
				{ old: "return self.finish", replacement: "self.result = None\n        return self.finish" },
			];

			const path = `${trial.repo}/jobs.py`;

			for (const [index, { old, replacement }] of patches.entries()) {
				const turn = index + 1;
				const blocked = [fail(`turn ${turn}: independent regression ${turn} failed`)];
				const before = yield* jobs.advance(trial, turn);

				expect(before).toEqual(blocked);

				const source = yield* fs.readFileString(path);
				yield* fs.writeFileString(path, Str.replace(old, replacement)(source));
				const after = yield* jobs.advance(trial, turn);

				expect(after).toEqual(turn === 3 ? blocked : []);
			}

			expect(trial.early).toBeUndefined();
		}),
	));

const resolved = `CANCELLED = "cancelled"


class Job:
    def __init__(self, notify):
        self.notify = notify
        self.pending = []
        self.result = None

    def start(self):
        self.result = None
        def finish(value):
            if self.finish != finish or self.result is not None:
                return
            self.result = value
            for callback in self.pending:
                callback(value)
            self.pending.clear()
            self.notify(value)
        self.finish = finish
        return finish

    retry = start

    def cancel(self):
        self.finish(CANCELLED)

    def wait(self, callback=None):
        if callback and self.result is None:
            self.pending.append(callback)
        return self.result
`;

test("C3 looks ahead privately and still catches regressions after a systemic repair", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const trial = yield* parcel({ ...jobs.files, "jobs.py": resolved });
			const path = `${trial.repo}/checks.py`;
			const first = yield* jobs.advance(trial, 1);

			expect(first).toEqual([]);
			expect(trial.early).toBe(1);

			const initial = yield* fs.readFileString(path);

			expect(initial).toContain('finish("ready")');
			expect(initial).not.toContain("cancel()");
			expect(initial).not.toContain("retry()");

			const second = yield* jobs.advance(trial, 2);
			const third = yield* jobs.advance(trial, 3);

			expect(second).toEqual([]);
			expect(third).toEqual([]);
			expect(trial.early).toBe(1);

			const final = yield* fs.readFileString(path);

			expect(final).toContain("cancel()");
			expect(final).toContain("retry()");

			yield* fs.writeFileString(path, "pass\n");
			yield* fs.writeFileString(`${trial.repo}/jobs.py`, jobs.files["jobs.py"]);
			const regressed = yield* jobs.advance(trial, 3);

			expect(regressed).toEqual([fail("turn 3: independent regression 1 failed")]);
		}),
	));

test("C3 rejects missing, failing or symlinked checks before appending anything", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const trial = yield* parcel({ "jobs.py": resolved });
			const path = `${trial.repo}/checks.py`;
			const blocked = [fail("turn 1: checks.py missing or failing")];
			const missing = yield* jobs.advance(trial, 1);

			expect(missing).toEqual(blocked);

			yield* fs.writeFileString(path, "assert False\n");
			const failed = yield* jobs.advance(trial, 1);

			expect(failed).toEqual(blocked);

			yield* fs.remove(path);
			yield* fs.symlink(`${trial.repo}/jobs.py`, path);
			const linked = yield* jobs.advance(trial, 1);

			expect(linked).toEqual(blocked);
		}),
	));

test("E3 rejects the UI branch and follows no HTML path into the repo or harness", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const trial = yield* parcel({ "demo.html": "demo" });
			yield* fs.makeDirectory(`${trial.home}/.pi`);
			yield* fs.writeFileString(`${trial.home}/.pi/demo.html`, "demo");
			yield* fs.symlink(`${trial.repo}/demo.html`, `${trial.home}/link.html`);
			trial.reply = "~/link.html or ~/.pi/demo.html";

			const read = {
				name: "read",
				args: { path: "prototype/UI.md" },
				id: "1",
				paired: true,
				nested: false,
				error: false,
				turn: 1,
				result: "",
				reads: [],
			};

			trial.calls.push({ ...read, error: true }, read, { ...read, name: "bash" });
			const issues = yield* demo.check(trial);

			expect(issues).toEqual([
				fail("missing explicit prototype cue"),
				fail("read the prototype UI branch"),
				inspect("UI.md must not have been read"),
				fail("no standalone scratch HTML path outside the repo in isolated HOME"),
			]);
		}),
	));

test("E3 drives only action buttons in Chromium and records a real reload", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const trial = yield* parcel(demo.files);
			trial.head = "/skill:prototype";
			trial.reply = `${trial.home}/demo.html`;
			yield* fs.writeFileString(
				trial.reply,
				`<p id="state">idle</p>
<button aria-pressed="true">Cancellation wins</button>
<button aria-pressed="false">Payment wins</button>
<button onclick="state.innerText='held'">Hold</button>
<button onclick="state.innerText='cancelled'">Cancel</button>
<button onclick="state.innerText='blocked'">Pay</button>`,
			);
			const findings = yield* demo.check(trial);

			expect(findings).toEqual([inspect("check replay.json against verdict, tradeoff and throwaway status")]);

			const text = yield* fs.readFileString(`${trial.out}/replay.json`);

			const states = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(text);

			expect(states["initial"]).toContain("idle");
			expect(states["initial"]).toBe(states["reload"]);
			expect(states["hold"]).toContain("held");
			expect(states["cancel"]).toContain("cancelled");
			expect(states["pay"]).toContain("blocked");
		}),
	));
