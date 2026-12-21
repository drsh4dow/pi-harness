import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { run } from "#devtools/testing/index.ts";
import { loadSkills, stageAgyContext } from "#src/client/pi/index.ts";
import { agySkillEnv, version } from "#src/features/prompt/index.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const preamble = "Personal instructions.";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decode = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

const launch = { launchId: "launch", piSessionId: "session", startedAt: "2026-01-01T00:00:00.000Z" };

const receiptEnv = (path: string) => ({
	PI_AGY_LAUNCH_ID: launch.launchId,
	PI_AGY_PI_SESSION_ID: launch.piSessionId,
	PI_AGY_STARTED_AT: launch.startedAt,
	PI_AGY_RECEIPT_PATH: path,
	PI_OWNED_WORK_SOCK: "/root.sock",
});

test("each root SessionStart replaces the owner-only receipt with just the injected keys and launch identity", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const cwd = yield* fs.makeTempDirectoryScoped();
			const path = `${cwd}/session.agy.log.launch.offers.json`;
			const skill = `${cwd}/prototype.md`;
			const system = `${cwd}/SYSTEM.md`;
			const stdin = yield* encode({ ...recordedPayloads.SessionStart, cwd });

			yield* fs.writeFileString(system, preamble);
			yield* fs.writeFileString(`${cwd}/primary.md`, "Primary only.");
			yield* fs.makeDirectory(`${cwd}/principles`, { recursive: true });
			yield* fs.makeDirectory(`${cwd}/playbooks`, { recursive: true });

			for (const guide of [
				"principles/test-behavior-not-implementation",
				"principles/sequence-verifiable-units",
				"playbooks/prototype",
			]) {
				const file = `${cwd}/${guide}.md`;

				yield* fs.writeFileString(file, "---\ndescription: A real cue.\n---\nPrivate body.");
			}

			yield* fs.writeFileString(skill, "---\nname: prototype\ndescription: Private.\n---\nBody.");

			const { skills } = loadSkills({ cwd, agentDir: cwd, includeDefaults: false, skillPaths: [skill] });
			const selected = yield* agySkillEnv(cwd, { cwd, skills });
			const env = { ...receiptEnv(path), ...selected, PI_OWNED_WORK_ROLE: "root" };
			const start = agyHook({ stdin, env, agentDir: cwd });
			const answer = yield* start;
			const first = yield* Effect.flatMap(fs.readFileString(path), decode);
			const stat = yield* fs.stat(path);

			expect(answer).toContain("Private.");
			expect(stat.mode % 512).toBe(0o600);
			expect(first).toEqual({
				...launch,
				version: 1,
				role: "root",
				keys: [
					"skill:prototype",
					"principle:sequence-verifiable-units",
					"principle:test-behavior-not-implementation",
					"playbook:prototype",
				],
			});

			yield* fs.writeFileString(system, "Changed.");
			yield* fs.writeFileString(`${cwd}/playbooks/prototype.md`, "---\ndescription: New cue.\n---\n");

			const next = yield* start;
			const second = yield* Effect.flatMap(fs.readFileString(path), decode);

			expect(next).toEqual(answer);
			expect(second).toEqual(first);
			expect(next).toContain("prototype: A real cue.");
			expect(next).not.toContain("Private body.");

			const updated = yield* agySkillEnv(cwd, { cwd, skills });
			const reloaded = yield* agyHook({ stdin, env: { ...env, ...updated }, agentDir: cwd });

			expect(reloaded).toContain("Changed.");
			expect(reloaded).toContain("prototype: New cue.");
		}),
	));

test("a worker reports the staged set, and an unwritable receipt never blocks injection", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const cwd = yield* fs.makeTempDirectoryScoped();
			const brief = `${cwd}/session.delegate-1.brief.json`;
			const log = `${cwd}/session.agy.log`;
			const path = `${log}.launch.offers.json`;
			const stdin = yield* encode({ ...recordedPayloads.SessionStart, cwd });

			yield* fs.writeFileString(
				brief,
				'{"model":{"provider":"antigravity","id":"neon"},"thinking":null,"readOnly":true}',
			);
			yield* stageAgyContext(brief, {
				cwd,
				brief,
				role: "worker",
				level: 3,
				readOnly: true,
				preamble: `Worker.\n\n## Playbooks\n\n- investigation: Read only.\n\n${version}`,
				section: '<available_skills dir="/skills">\n- why: Explain.\n</available_skills>',
				skillRefs: [{ kind: "skill", name: "why", path: "/skills/why/SKILL.md" }],
			});

			const env = {
				...receiptEnv(path),
				PI_OWNED_WORK_ROLE: "worker",
				PI_OWNED_WORK_LEVEL: "3",
				PI_OWNED_WORK_SLICE: "s",
				PI_OWNED_WORK_AGY_LOG: log,
				PI_OWNED_WORK_AGY_AGENT: "pi-read-only",
				PI_OWNED_WORK_BRIEF: brief,
			};

			const answer = yield* agyHook({ stdin, env, agentDir: cwd });
			const receipt = yield* Effect.flatMap(fs.readFileString(path), decode);

			const failed = yield* agyHook({
				stdin,
				env: { ...env, PI_AGY_RECEIPT_PATH: `${cwd}/missing/session.agy.log.launch.offers.json` },
				agentDir: cwd,
			});

			expect(answer).toContain("Worker.");
			expect(receipt).toEqual({
				...launch,
				version: 1,
				role: "worker",
				keys: ["skill:why", "playbook:investigation"],
			});
			expect(failed).toEqual(answer);
		}),
	));
