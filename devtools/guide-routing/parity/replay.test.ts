import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { save } from "#devtools/guide-routing/commands.ts";
import { type Execute, type Options, fail } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { Receipt } from "#src/client/agy/index.ts";
import { stageAgyContext } from "#src/client/pi/index.ts";
import { primaryPreamble, sharedSlice, version, workerIdentity } from "#src/features/prompt/index.ts";
import { listedIn } from "#src/primitives/guides.ts";
import { parity } from "./index.ts";
import { fixture } from "./parity.fixture.ts";

const root = `${import.meta.dirname}/../../..`;
const claude = "You are Claude Code, Anthropic's official CLI for Claude.";
const decode = Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject));

const capture = Effect.fn("capture")(function* (options: Options) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const trial = yield* fixture(options);
	const { home, repo, env } = trial;
	const tree = `${home}/.pi`;

	yield* fs.makeDirectory(`${tree}/agent/extensions`, { recursive: true });
	yield* fs.makeDirectory(`${tree}/agent/bin`);

	for (const name of ["src", "agent/SYSTEM.md", "agent/pstack", "devtools"]) {
		yield* fs.symlink(`${root}/${name}`, `${tree}/${name}`);
	}

	env["PATH"] = `${path.dirname(process.execPath)}:/usr/bin:/bin`;

	if (options.setup !== undefined) {
		yield* options.setup(trial);
	}

	const agents = yield* fs.readFileString(`${repo}/AGENTS.md`);

	expect(agents).toBe("PrivateProjectInstruction");

	const system = yield* fs.readFileString(`${tree}/agent/SYSTEM.md`);
	const triggers = yield* Effect.flatMap(fs.readFileString(`${tree}/src/features/prompt/triggers.json`), decode);
	const names = Rec.keys(triggers);

	if (options.slot === "B2") {
		names.push("receiving-slip");
	}

	const lines = Arr.map(names, (name) => `- ${name}: private description`);
	const section = `<available_skills dir="${home}">\n${Arr.join(lines, "\n")}\n</available_skills>`;
	const skillRefs = Arr.map(names, (name) => ({ kind: "skill" as const, name, path: `${home}/${name}/SKILL.md` }));
	const selected = { cwd: repo, section, skillRefs };
	const shared = Option.getOrThrow(sharedSlice(system));

	const preamble =
		options.worker === true ? Arr.join([workerIdentity, shared, version], "\n\n") : primaryPreamble(system);

	if (options.worker === true) {
		const brief = `${home}/brief.json`;

		env["PI_OWNED_WORK_BRIEF"] = brief;
		env["PI_OWNED_WORK_LEVEL"] = "2";
		env["PI_OWNED_WORK_SLICE"] = "parcel";
		env["PI_OWNED_WORK_AGY_AGENT"] = "pi-worker";
		env["PI_OWNED_WORK_AGY_LOG"] = `${home}/parcel.agy.log`;
		yield* save(brief, {
			model: { provider: "offline", id: "fixture" },
			thinking: "high",
			readOnly: false,
			instructions: "PRIVATE_PROFILE",
		});
		yield* stageAgyContext(brief, { ...selected, role: "worker", level: 2, readOnly: false, brief, preamble });
	} else {
		expect(env["PI_PROMPTS_SKILLS"]).toBe(`${home}/primary.json`);

		yield* save(`${home}/primary.json`, selected);
	}

	const skills = `<skills>\n${section}\n</skills>`;
	const sections = { preamble, skills };
	const text = `${preamble}\n\n${skills}`;

	trial.head = text;
	trial.sessions = [...trial.sessions, { type: "message", message: { role: "system", content: "", sections } }];
	trial.requests.push(
		options.model === "astra"
			? { input: [{ role: "developer", content: text }] }
			: { system: [{ text: claude }, { text }] },
	);

	return trial;
});

const Evidence = Schema.Struct({
	receipt: Receipt,
	receiptMode: Schema.String,
	stageMode: Schema.String,
	hashes: Schema.Record(Schema.String, Schema.String),
});

const audit = Schema.decodeEffect(Schema.fromJsonString(Evidence));

test(
	"P1 replays the checkout agy-hook offline across both roles, scopes and APIs with private evidence",
	() =>
		run(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const out = yield* fs.makeTempDirectoryScoped();
				const cells = new Set<string>();

				const execute: Execute = (options) =>
					Effect.gen(function* () {
						expect(options.abort).toBeTrue();
						expect(options.persistent).toBeTrue();

						const trial = yield* capture(options);

						yield* fs.symlink(`${root}/agent/bin/agy-hook`, `${trial.home}/.pi/agent/bin/agy-hook`);
						cells.add(options.out);

						if (options.inspect === undefined) {
							return [fail("missing projection")];
						}

						const findings = yield* options.inspect(trial);

						if (options.slot === "F4" && trial.home.length > 19) {
							expect(findings).toEqual([fail("HOME, SYSTEM.md or skills exceeds cap")]);
						} else {
							expect(findings).toEqual([]);
						}

						const path = `${trial.out}/parity.json`;
						const file = yield* fs.readFileString(path);
						const { mode } = yield* fs.stat(path);
						const { hashes, receipt, receiptMode, stageMode } = yield* audit(file);

						expect(mode % 512).toBe(0o600);
						expect(file).not.toContain("private description");
						expect(file).not.toContain("PRIVATE_PROFILE");
						expect(hashes["wire"]).toMatch(/^[a-f0-9]{64}$/u);
						expect(hashes["wire"]).toBe(hashes["transcript"]);
						expect(hashes["skills"]).toBe(hashes["acpSkills"]);
						expect(hashes["preamble"]).toBe(hashes["acpPreamble"]);
						expect(receipt.keys).toHaveLength(options.slot === "F4" ? 82 : 83);
						expect(receipt.role).toBe(options.worker === true ? "worker" : "root");
						expect(receipt.piSessionId).toBe("parcel");
						expect(receiptMode).toBe("600");
						expect(stageMode).toBe(options.worker === true ? "600" : "not staged");

						return [];
					});

				yield* parity("P1", out, execute);

				expect(cells.size).toBe(8);
			}),
		),
	30_000,
);

const encodeKeys = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));

const badHook = `#!${process.execPath}
const fs = require("node:fs");
const env = process.env;
const path = env.PI_AGY_RECEIPT_PATH;
const receipt = {version: 1, role: env.PI_OWNED_WORK_ROLE, keys: JSON.parse(env.KEYS), launchId: env.PI_AGY_LAUNCH_ID, piSessionId: env.PI_AGY_PI_SESSION_ID, startedAt: env.PI_AGY_STARTED_AT};
if (env.FAULT === "extra") receipt.body = "private description";
if (env.FAULT === "id") receipt.launchId = "different";
if (env.FAULT === "keys") receipt.keys = [];
fs.writeFileSync(path, JSON.stringify(receipt));
fs.chmodSync(path, env.FAULT === "mode" ? 0o644 : 0o600);
console.log(JSON.stringify({injectSteps: [{systemMessage: {systemMessage: "invalid"}}]}));`;

test("P1 rejects altered provider heads, non-private or unrelated receipts, extra fields and missing keys", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const out = yield* fs.makeTempDirectoryScoped();
			const faults = ["mode", "extra", "id", "keys"];

			const execute: Execute = (options) =>
				Effect.gen(function* () {
					const trial = yield* capture(options);

					if (options.slot === "B2") {
						trial.requests[0] =
							options.model === "opus"
								? { system: [{ text: `${claude}!` }, { text: trial.head }] }
								: { input: [{ role: "system", content: trial.head }] };
					} else {
						trial.env["KEYS"] = yield* encodeKeys([...listedIn(trial.head)]);
						trial.env["FAULT"] = faults.shift() ?? "";
						yield* fs.writeFileString(`${trial.home}/.pi/agent/bin/agy-hook`, badHook, { mode: 0o700 });
					}

					return options.inspect === undefined ? [] : yield* options.inspect(trial);
				});

			const findings = yield* parity("P1", out, execute);
			const messages = Arr.map(findings, ({ message }) => message);

			expect(messages).toHaveLength(8);
			expect(messages[0]).toContain("private 0600");
			expect(messages[1]).toContain("non-key-only");
			expect(messages[2]).toContain("receipt does not match");
			expect(messages[3]).toContain("receipt does not match");
			expect(messages[4]).toContain("expected developer head");
			expect(messages[5]).toContain("transcript sections differ");
			expect(Arr.join(messages, "")).not.toContain("private description");
		}),
	));
