import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { PiCli, piCliLayer, type StagedBrief } from "#src/client/pi/index.ts";
import {
	orchestratorGuard,
	publishRefusal,
	refusal,
	refusalOf,
	type Session,
} from "#src/features/orchestrator-guard/index.ts";

const home = "/home/u";
const cwd = `${home}/repo`;
const sessionDir = `${home}/.pi/agent/sessions/--home-u-repo--`;
const briefs = `${process.env["TMPDIR"] ?? ""}/briefs`;

const root = { HOME: home };
const owner = { HOME: home, PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_SLICE: "s" };
const leaf = { HOME: home, PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "s" };

interface Call {
	readonly label: string;
	readonly env: Readonly<Record<string, string>>;
	readonly event: ToolCallEvent;
	readonly session?: string;
	readonly id?: string;
}

const write = (path: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c1",
	toolName: "write",
	input: { path, content: "x" },
});

const edit = (path: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c2",
	toolName: "edit",
	input: { path, edits: [{ oldText: "a", newText: "b" }] },
});

const bash = (command: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c4",
	toolName: "bash",
	input: { command },
});

const codemode = (code: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c5",
	toolName: "codemode",
	input: { code },
});

const lines: Array<string> = [];

const show = (label: string, text: string) => {
	lines.push(`${JSON.stringify(label)} ${JSON.stringify(text)}`);
};

const hosts = ["pi", "agy", "agy-in-pi"] as const;

const known = [
	["{publishRefusal}", publishRefusal],
	...hosts.map((host) => [
		`{${host} hand-over}`,
		refusalOf({ tool: "write", path: "src/a.ts", host }).split("src/a.ts")[1] ?? "",
	]),
] as const;

const abbreviated = (json: string) =>
	known.reduce((text, [name, constant]) => text.replaceAll(JSON.stringify(constant).slice(1, -1), name), json);

const result = (label: string, value: unknown) => {
	lines.push(`${JSON.stringify(label)} ${value === undefined ? "through" : abbreviated(JSON.stringify(value))}`);
};

type Handler = Parameters<Parameters<ReturnType<typeof orchestratorGuard>>[0]["on"]>[1];

const guard = async ({ label, env, event, session = sessionDir, id = "self" }: Call) => {
	const handlers: Array<Handler> = [];

	orchestratorGuard(env)({
		on: (_event, handler) => {
			handlers.push(handler);
		},
	});

	const [handler] = handlers;

	if (handlers.length !== 1 || handler === undefined) {
		throw new Error(`the guard registered ${String(handlers.length)} handlers, not 1`);
	}

	result(
		label,
		await handler(event, {
			cwd,
			sessionManager: { getSessionDir: () => session, getSessionId: () => id },
		}),
	);
};

const plainBrief: Extract<StagedBrief, { readonly role: "leaf" }> = {
	role: "leaf",
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

const staged = (id: string, brief: StagedBrief) =>
	Effect.flatMap(PiCli, (pi) =>
		Effect.andThen(
			pi.launch({
				session: { id, cwd: "/", dir: briefs },
				name: id,
				message: "m",
				model: { provider: "a", id: "b" },
				thinking: Option.none(),
				readOnly: false,
				brief,
			}),
			pi.release,
		),
	);

await Effect.runPromise(
	Effect.provide(
		Effect.all([staged("plain", plainBrief), staged("publishing", { ...plainBrief, allowPublish: true })]),
		Layer.provideMerge(piCliLayer([]), NodeServices.layer),
	),
);

const published = [
	'git commit -m "Cap the retries"',
	"cd repo && git push origin t2/a4-leaf-guard",
	"git -C . commit -am wip",
	"FOO=1 git push",
	"gh pr create --title x --body y",
	"gh pr merge 3",
	"git --no-pager -c user.name=x commit -m x",
	'  BAR="a b" git -C "my repo" push',
	"bun test; git push",
	"bun test || git push",
	"bun test | git push",
	"sleep 1 & git push",
	"bun test\ngit commit -m x",
	"(git push)",
	"echo $(git commit -m x)",
];

const notPublished = [
	"git grep 'git commit'",
	'rg "git push" src',
	"echo 'gh pr create'",
	'git log --grep="git commit"',
	"echo 'done; git push now'",
	'echo "(git commit -m x)"',
	"bun run check",
	"bun test",
	"git status",
	"git commit-graph write",
	"git pushx",
	"gh pr view 3",
	"legit commit",
];

const publishingScripts = [
	'await tools.bash({command: "git commit -m x", timeout: 30});',
	"await tools.bash({ command: `cd repo && git push`, timeout: 30 });",
	"await tools.bash({'command': 'gh pr merge 3'});",
	'await tools.watch({name: "x", command: "FOO=1 git push"});',
	String.raw`await tools.bash({command: "bun test\ngit push"});`,
];

const wordScripts = [
	'const note = "git commit -m x"; return note;',
	'const steps = [{ subcommand: "git push" }]; return steps;',
	"await tools.bash({command: \"git grep 'git push'\", timeout: 30});",
	'await tools.bash({command: "bun run check", timeout: 600});',
];

const ownState = [
	"~/.local/state/pi-agent/work/STATE.md",
	`${home}/.local/state/pi-agent/work/notes.md`,
	"@~/.local/state/pi-agent/work/STATE.md",
	"../.local/state/pi-agent/work/STATE.md",
	`${sessionDir}/abc.steps.md`,
	"/tmp/scratch.txt",
	"file:///tmp/scratch.txt",
];

const escapes = [
	"~/.local/state/pi-agent-evil/work/STATE.md",
	"~/.local/state/pi-agent/../pi-agent-evil/STATE.md",
	`/tmp/..${cwd}/a.ts`,
	"/tmpfile",
	"~/.local/state",
	"~",
	`file://${cwd}/a.ts`,
	"file://%",
	`${home}/.pi/agent/sessions/--home-u-other--/x.md`,
];

const plainLeaf = (label: string, event: ToolCallEvent): Call => ({
	label,
	env: leaf,
	event,
	session: briefs,
	id: "plain",
});

const publishingLeaf = (label: string, event: ToolCallEvent): Call => ({
	label,
	env: leaf,
	event,
	session: briefs,
	id: "publishing",
});

const calls: ReadonlyArray<Call> = [
	{ label: "root write src/a.ts", env: root, event: write("src/a.ts") },
	{ label: "owner edit repo README", env: owner, event: edit(`${cwd}/README.md`) },
	{ label: "leaf write src/a.ts", env: leaf, event: write("src/a.ts") },
	{ label: "leaf edit repo README", env: leaf, event: edit(`${cwd}/README.md`) },
	...ownState.flatMap((path) => [
		{ label: `root write own state ${path}`, env: root, event: write(path) },
		{ label: `owner edit own state ${path}`, env: owner, event: edit(path) },
	]),
	...escapes.map((path) => ({ label: `root write escape ${path}`, env: root, event: write(path) })),
	{ label: "root write a.ts with empty session dir", env: root, event: write("a.ts"), session: "" },
	{ label: "no HOME write /tmp/scratch.txt", env: {}, event: write("/tmp/scratch.txt") },
	{ label: "root bash touch a", env: root, event: bash("touch a") },
	...published.map((command) => plainLeaf(`plain leaf bash ${command}`, bash(command))),
	...publishingScripts.map((code) => plainLeaf(`plain leaf codemode ${code}`, codemode(code))),
	...notPublished.map((command) => plainLeaf(`plain leaf bash words ${command}`, bash(command))),
	...wordScripts.map((code) => plainLeaf(`plain leaf codemode words ${code}`, codemode(code))),
	publishingLeaf("publishing leaf commit", bash("git commit -m x")),
	plainLeaf("plain leaf commit", bash("git commit -m x")),
	{ label: "unstaged leaf commit", env: leaf, event: bash("git commit -m x"), session: briefs, id: "unstaged" },
	...published.map((command) => publishingLeaf(`publishing leaf bash ${command}`, bash(command))),
	...publishingScripts.map((code) => publishingLeaf(`publishing leaf codemode ${code}`, codemode(code))),
	...published.flatMap((command) => [
		{ label: `root bash ${command}`, env: root, event: bash(command) },
		{ label: `owner bash ${command}`, env: owner, event: bash(command) },
	]),
];

show("refusalOf pi write", refusalOf({ tool: "write", path: "src/a.ts", host: "pi" }));
show("refusalOf pi edit", refusalOf({ tool: "edit", path: "src/a.ts", host: "pi" }));
show("refusalOf agy write", refusalOf({ tool: "write", path: "src/a.ts", host: "agy" }));
show("refusalOf agy edit", refusalOf({ tool: "edit", path: "src/a.ts", host: "agy" }));
show("refusalOf agy-in-pi write", refusalOf({ tool: "write", path: "src/a.ts", host: "agy-in-pi" }));
show("refusalOf agy-in-pi edit", refusalOf({ tool: "edit", path: "src/a.ts", host: "agy-in-pi" }));
show("publishRefusal", publishRefusal);

for (const call of calls) {
	await guard(call);
}

const artifacts = `${home}/.gemini/antigravity-cli/brain/c1`;

type OutsidePi = Session<string>;

const outsidePi: OutsidePi = {
	host: "agy",
	role: "root",
	cwd,
	home: Option.some(home),
	sessionFolder: Option.some(artifacts),
	brief: Effect.die("a root reads no brief"),
};

const briefAllowing = (allowPublish: boolean): OutsidePi["brief"] => Effect.succeed({ ...plainBrief, allowPublish });

const leafWith = (brief: OutsidePi["brief"]): OutsidePi => ({ ...outsidePi, role: "leaf", brief });

const writeOf = (path: string) => ({ toolName: "write", input: { path, content: "" } });

const commit = { toolName: "bash", input: { command: "git commit -m x" } };

const outside: ReadonlyArray<readonly [string, OutsidePi, { readonly toolName: string; readonly input: unknown }]> = [
	["agy root write session folder", outsidePi, writeOf(`${artifacts}/plan.md`)],
	["agy root write state", outsidePi, writeOf("~/.local/state/pi-agent/work/STATE.md")],
	["agy root write /tmp/x", outsidePi, writeOf("/tmp/x")],
	["agy root write src/a.ts", outsidePi, writeOf("src/a.ts")],
	["agy root no session folder", { ...outsidePi, sessionFolder: Option.none() }, writeOf(`${artifacts}/plan.md`)],
	["agy root no home", { ...outsidePi, home: Option.none() }, writeOf("/tmp/x")],
	["agy leaf brief allows", leafWith(briefAllowing(true)), commit],
	["agy leaf brief forbids", leafWith(briefAllowing(false)), commit],
	["agy leaf brief fails", leafWith(Effect.fail("unreadable")), commit],
	["agy leaf write", leafWith(briefAllowing(false)), writeOf("src/a.ts")],
	["agy root write without path", outsidePi, { toolName: "write", input: { file: "src/a.ts" } }],
	[
		"agy leaf bash without command",
		leafWith(briefAllowing(false)),
		{ toolName: "bash", input: { cmd: "git commit -m x" } },
	],
];

for (const [label, session, call] of outside) {
	const reason = await Effect.runPromise(refusal({ session, call }).pipe(Effect.provide(NodeServices.layer)));

	result(label, Option.getOrUndefined(reason));
}

console.log(lines.join("\n"));
