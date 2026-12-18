import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { agyBaseModel, agyProvider } from "#src/client/agy/index.ts";
import { ContextLabel, type Loaded, labelKey } from "./index.ts";

const scratch = scratchFolder("loaded");

const lines = (name: string) =>
	Arr.join(
		Arr.makeBy(10, (line) => `Line ${String(line)} of the ${name} file, long enough to mark it.`),
		"\n",
	);

const fakePi = `
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { loaded } from "${import.meta.dirname}/index.ts";

const { commands, steps, model } = JSON.parse(process.argv[1]);
const labels = [];

const hc = Bun.listen({
	unix: process.env.HC_TERMINAL_SOCKET,
	socket: {
		data: (socket, chunk) => {
			const { params } = JSON.parse(chunk.toString());
			const label = params.labels["pi.context"];
			labels.push({ terminal: params.terminal, label: label === "" ? "" : JSON.parse(label) });
			socket.write('{"result":{"address":"t9"}}\\n');
		},
	},
});

const handlers = new Map();
let discoveries = 0;
loaded({
	on: (event, handler) => handlers.set(event, handler),
	getCommands: () => {
		discoveries++;
		return commands;
	},
});

const session = SessionManager.inMemory();
const asked = session.appendMessage({ role: "user", content: "fix the bug", timestamp: 0 });
const ctx = { sessionManager: session, model };

for (const step of steps) {
	if (step.event !== undefined) {
		await handlers.get(step.event)({}, ctx);
	} else if (step.read !== undefined) {
		const text = await Bun.file(step.read).text();
		session.appendMessage({ role: "toolResult", toolCallId: "call", toolName: "read", content: [{ type: "text", text }], isError: false, timestamp: 0 });
	} else {
		session.branch(asked);
	}
}

hc.stop(true);
console.log(JSON.stringify({ labels, discoveries }));
process.exit(0);
`;

interface Model {
	readonly provider: string;
	readonly id: string;
}

type Step = { readonly event: string } | { readonly read: string } | { readonly backTo: "the question" };

const Cleared = Schema.Literal("");

const Labelled = Schema.Array(Schema.Struct({ terminal: Schema.String, label: Schema.Union([Cleared, ContextLabel]) }));

const decodeLabelled = Schema.decodeUnknownEffect(
	Schema.fromJsonString(Schema.Struct({ labels: Labelled, discoveries: Schema.Int })),
);

const encodeArgs = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const agentDir = `${scratch}/agent`;

const skillPath = `${agentDir}/skills/tdd/SKILL.md`;

const principlePath = `${agentDir}/pstack/principles/build-the-lever.md`;
const playbookPath = `${agentDir}/pstack/playbooks/bug-fix.md`;

const extensionPath = `${agentDir}/extensions/model.ts`;

const agentFolder = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.makeDirectory(`${agentDir}/skills/tdd`, { recursive: true });
	yield* fs.makeDirectory(`${agentDir}/pstack/principles`, { recursive: true });
	yield* fs.makeDirectory(`${agentDir}/pstack/playbooks`, { recursive: true });
	yield* fs.makeDirectory(`${agentDir}/extensions`, { recursive: true });
	yield* fs.writeFileString(skillPath, `---\nname: tdd\n---\n\n# TDD\n\n${lines("tdd")}\n`);
	yield* fs.writeFileString(principlePath, `# Lever\n\n${lines("lever")}\n`);
	yield* fs.writeFileString(playbookPath, lines("bug-fix"));
	yield* fs.writeFileString(extensionPath, lines("model"));
});

const commands = [
	{ name: "skill:tdd", source: "skill", sourceInfo: { path: skillPath } },
	{ name: "skill:gone", source: "skill", sourceInfo: { path: `${agentDir}/skills/gone/SKILL.md` } },
	{ name: "model", source: "extension", sourceInfo: { path: extensionPath } },
];

const steps: ReadonlyArray<Step> = [
	{ event: "session_start" },
	{ read: principlePath },
	{ event: "turn_end" },
	{ read: skillPath },
	{ event: "turn_end" },
	{ event: "agent_end" },
	{ backTo: "the question" },
	{ event: "session_tree" },
	{ read: playbookPath },
	{ event: "session_compact" },
	{ event: "session_shutdown" },
];

const runLoaded = (env: Readonly<Record<string, string>>, model?: Model) =>
	Effect.gen(function* () {
		yield* agentFolder;

		const args = yield* encodeArgs({ commands, steps, model });

		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", fakePi, args],
			env: {
				HOME: Bun.env["HOME"] ?? "",
				PI_CODING_AGENT_DIR: agentDir,
				...env,
			},
		});

		return code === 0 ? yield* decodeLabelled(stdout) : yield* Effect.die(stderr);
	});

const available = { skill: 1, principle: 1, playbook: 1 };

const tddRead: Loaded = { kind: "skill", name: "tdd", path: skillPath, state: "full", by: "agent" };

const principle: Loaded = {
	kind: "principle",
	name: "build-the-lever",
	path: principlePath,
	state: "full",
	by: "agent",
};

const playbook: Loaded = { kind: "playbook", name: "bug-fix", path: playbookPath, state: "full", by: "agent" };

test("the label tracks all three guide kinds across turns, /tree and compaction", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { labels, discoveries } = yield* runLoaded({
				HC_TERMINAL_SOCKET: `${scratch}/in-core.sock`,
				HC_TERMINAL_ID: "t9",
			});

			expect(discoveries).toBe(2);
			expect(labels).toEqual([
				{ terminal: "t9", label: { loaded: [], available } },
				{ terminal: "t9", label: { loaded: [principle], available } },
				{ terminal: "t9", label: { loaded: [principle, tddRead], available } },
				{ terminal: "t9", label: { loaded: [], available } },
				{ terminal: "t9", label: { loaded: [playbook], available } },
				{ terminal: "t9", label: "" },
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("outside herdr-core the extension skips discovery and publication", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const sent = yield* runLoaded({ HC_TERMINAL_SOCKET: `${scratch}/outside.sock` });

			expect(sent).toEqual({ labels: [], discoveries: 0 });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const onAgy: Model = { provider: agyProvider, id: agyBaseModel };

const agySessions = [
	{ who: "a root", socket: "root-on-agy", env: {} },
	{
		who: "an ACP worker",
		socket: "worker-on-agy",
		env: { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_SLICE: "parser" },
	},
];

test.each(agySessions)(
	"on an antigravity model the context label of $who is never published, so the agy hook is its one writer, and the session's end clears it",
	({ socket, env }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const sent = yield* runLoaded(
					{ ...env, HC_TERMINAL_SOCKET: `${scratch}/${socket}.sock`, HC_TERMINAL_ID: "t9" },
					onAgy,
				);

				expect(sent).toEqual({ labels: [{ terminal: "t9", label: "" }], discoveries: 0 });
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

test("herdr-app's Skills panel reads the label the loaded feature sends", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const panel = yield* fs.readFileString(`${import.meta.dirname}/../../../herdr/mods/ow-skills/context.js`);

			expect(panel).toContain(`const LABEL = "${labelKey}";`);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
