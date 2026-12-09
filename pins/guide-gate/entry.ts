import { mkdirSync, writeFileSync } from "node:fs";

import { SessionManager, type SlashCommandInfo } from "@earendil-works/pi-coding-agent";

import { guideGate } from "#src/features/guide-gate/index.ts";

const tmp = process.env["TMPDIR"] ?? "";
const agent = process.env["PI_CODING_AGENT_DIR"] ?? "";

interface GuideSpec {
	readonly name: string;
	readonly kind: "skill" | "playbook" | "principle";
	readonly frontmatter: ReadonlyArray<string>;
}

const hidden = "disable-model-invocation: true";
const rootAndOwner = "for: [root, owner]";

const guides: ReadonlyArray<GuideSpec> = [
	{ name: "writing-good-commits", kind: "skill", frontmatter: [hidden] },
	{ name: "code-simplification", kind: "playbook", frontmatter: [] },
	{ name: "opening-a-pr", kind: "playbook", frontmatter: [hidden] },
	{ name: "no-comments", kind: "skill", frontmatter: [hidden, rootAndOwner] },
	{ name: "writing-good-tickets", kind: "skill", frontmatter: [] },
	{ name: "blast-radius", kind: "skill", frontmatter: [] },
	{ name: "typescript-best-practices", kind: "skill", frontmatter: [] },
	{ name: "type-system-discipline", kind: "principle", frontmatter: [] },
	{ name: "model-the-domain", kind: "principle", frontmatter: [rootAndOwner] },
	{ name: "test-behavior-not-implementation", kind: "principle", frontmatter: [] },
	{ name: "domain-modeling", kind: "skill", frontmatter: [] },
	{ name: "swarm", kind: "skill", frontmatter: [rootAndOwner] },
	{ name: "dumpfile", kind: "skill", frontmatter: [hidden] },
];

const bodyOf = (name: string) => `The ${name} guide says: read this line before you act.\n`;

const textOf = ({ name, kind, frontmatter }: GuideSpec) => {
	const head = kind === "skill" ? [`name: ${name}`, `description: The ${name} guide.`] : [`when: Before ${name}.`];

	return `---\n${[...head, ...frontmatter].join("\n")}\n---\n\n${bodyOf(name)}`;
};

const pathOf = ({ name, kind }: GuideSpec) =>
	kind === "skill" ? `${tmp}/skills/${name}/SKILL.md` : `${agent}/${kind}s/${name}.md`;

for (const guide of guides) {
	const path = pathOf(guide);

	mkdirSync(path.slice(0, path.lastIndexOf("/")), { recursive: true });
	writeFileSync(path, textOf(guide));
}

const commands: ReadonlyArray<SlashCommandInfo> = guides
	.filter(({ kind }) => kind === "skill")
	.map((guide) => ({
		name: `skill:${guide.name}`,
		source: "skill",
		sourceInfo: { path: pathOf(guide), source: "local", scope: "user", origin: "top-level" },
	}));

const childEnv = (role: string) => ({
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_ROLE: role,
	PI_OWNED_WORK_SLICE: "parser",
});

const roles = [
	{ role: "root", env: {} },
	{ role: "owner", env: childEnv("owner") },
	{ role: "leaf", env: childEnv("leaf") },
];

const sessionReading = (names: ReadonlyArray<string>) => {
	const session = SessionManager.inMemory("/work");

	session.appendMessage({ role: "user", content: "Do the work.", timestamp: 0 });

	for (const name of names) {
		session.appendMessage({
			role: "toolResult",
			toolCallId: `read-${name}`,
			toolName: "read",
			content: [{ type: "text", text: bodyOf(name) }],
			isError: false,
			timestamp: 0,
		});
	}

	return session;
};

const leafArgs = (id: string) => ({ role: "leaf", group: "audit", task: `Audit part ${id}.` });

const sessionWithDelegates = (ids: ReadonlyArray<string>) => {
	const session = sessionReading([]);
	const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

	session.appendMessage({
		role: "assistant",
		content: ids.map((id) => ({ type: "toolCall" as const, id, name: "delegate", arguments: leafArgs(id) })),
		api: "anthropic-messages",
		provider: "anthropic",
		model: "claude-opus-5-5",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost },
		stopReason: "toolUse",
		timestamp: 0,
	});

	return session;
};

type SessionEvent = "session_start" | "session_tree" | "session_compact";

type Step =
	| {
			readonly kind: "call";
			readonly what: string;
			readonly toolName: string;
			readonly input: Readonly<Record<string, unknown>>;
			readonly toolCallId: string;
			readonly session: SessionManager;
	  }
	| { readonly kind: "event"; readonly event: SessionEvent };

const bash = (what: string, command: string, read: ReadonlyArray<string> = []): Step => ({
	kind: "call",
	what,
	toolName: "bash",
	input: { command },
	toolCallId: "call",
	session: sessionReading(read),
});

const write = (what: string, path: string): Step => ({
	kind: "call",
	what,
	toolName: "write",
	input: { path, content: "x" },
	toolCallId: "call",
	session: sessionReading([]),
});

const delegate = (what: string, ids: ReadonlyArray<string>): Step => {
	const last = ids.at(-1) ?? "";

	return {
		kind: "call",
		what,
		toolName: "delegate",
		input: leafArgs(last),
		toolCallId: last,
		session: sessionWithDelegates(ids),
	};
};

const event = (name: SessionEvent): Step => ({ kind: "event", event: name });

const commit = "git commit -m x";

const steps: ReadonlyArray<Step> = [
	bash("commit before session_start", commit),
	event("session_start"),
	bash("commit", commit),
	bash("commit again", commit),
	bash("create a PR", "gh pr create --fill"),
	bash("create a ticket", "gh issue create --title t"),
	write("edit a migration", "db/migrations/0001_init.sql"),
	write("edit .ts", "src/app.ts"),
	write("edit a test", "tests/test_app.py"),
	write("edit GLOSSARY", "GLOSSARY.md"),
	delegate("second leaf of a group", ["leaf-1", "leaf-2"]),
	delegate("third leaf of a group", ["leaf-1", "leaf-2", "leaf-3"]),
	bash("local media in a PR", 'gh pr create --body "![shot](./shot.png)"'),
	bash("a call that fires nothing", "cat src/app.ts"),
	event("session_tree"),
	bash("commit after session_tree, writing-good-commits read", commit, ["writing-good-commits"]),
	event("session_compact"),
	bash("commit after session_compact", commit),
	event("session_tree"),
	bash("commit after session_tree, both commit guides read", commit, ["writing-good-commits", "code-simplification"]),
	write("edit a .test.ts after session_tree", "src/app.test.ts"),
];

const runRole = async ({ role, env }: (typeof roles)[number]) => {
	const handlers = new Map<string, Array<(event: unknown, ctx: unknown) => unknown>>();

	guideGate(env)({
		on: (name, handler) => {
			handlers.set(name, [...(handlers.get(name) ?? []), handler]);
		},
		getCommands: () => [...commands],
	});

	const run = (name: string, payload: unknown, ctx: unknown) =>
		Promise.all((handlers.get(name) ?? []).map((handler) => handler(payload, ctx)));

	const results: Array<unknown> = [];

	for (const step of steps) {
		if (step.kind === "event") {
			await run(step.event, { type: step.event }, {});
			results.push({ event: step.event });
		} else {
			const { what, toolCallId, toolName, input, session } = step;
			const outcomes = await run(
				"tool_call",
				{ type: "tool_call", toolCallId, toolName, input },
				{ sessionManager: session },
			);

			results.push({ what, results: outcomes.map((outcome) => outcome ?? "undefined") });
		}
	}

	return { role, handlers: Object.fromEntries([...handlers].map(([name, list]) => [name, list.length])), results };
};

const out: Array<unknown> = [];

for (const role of roles) {
	out.push(await runRole(role));
}

console.log(JSON.stringify(out));
