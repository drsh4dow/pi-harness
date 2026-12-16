import { Type } from "typebox";

export const HandleRef = Type.Object({ ref: Type.String() });

const Refs = Type.Array(HandleRef, { minItems: 1 });

export const RefsParams = Type.Object({ of: Refs });

const CommandName = Type.String({ pattern: String.raw`\S`, description: "Short name for the command pane" });

const Command = Type.String({
	minLength: 1,
	description: "Shell command to execute. Leave output visible in the pane.",
});

export const ServeParams = Type.Object({
	name: CommandName,
	command: Command,
	ready: Type.Optional(Type.String({ description: "Output text to wait for before returning (up to 60 seconds)" })),
});

export const WatchParams = Type.Object({
	name: CommandName,
	command: Command,
	deadline: Type.Optional(Type.Number({ exclusiveMinimum: 0, description: "Time limit in seconds" })),
});

export const GroupParams = Type.Object({
	name: Type.String({ pattern: String.raw`\S`, description: "Short name for the group" }),
	of: Refs,
});

export const waitTimeout = { default: 240, max: 3600 } as const;

const WaitRefs = Type.Array(HandleRef, {
	minItems: 1,
	description: "Jobs to wait for (defaults to any job)",
});

const WaitSeconds = Type.Number({
	exclusiveMinimum: 0,
	maximum: waitTimeout.max,
	description: `Timeout in seconds (default: ${String(waitTimeout.default)})`,
});

export const WaitParams = Type.Object({ of: Type.Optional(WaitRefs), timeout: Type.Optional(WaitSeconds) });

export const promptGuidelines = [
	"Starting work returns a handle at once. Its result reaches you as a wake once you end your turn, never while another tool call runs. Ending your turn is how you wait for running work. Use `wait` only when your next step needs a result due within a few minutes. When a `wait` times out, end your turn.",
];

export const delegateGuidelines = [
	"Give each worker a self-contained assignment. It can return a question, but you cannot message it while it runs.",
	"Start each worker that edits a Git repo in its assigned worktree with `cwd`. Give concurrent writers separate worktrees.",
	"Start independent workers in one turn with a shared `group` name to receive all results in one wake.",
	"Use `continues` for unfinished work in the same session. Start fresh after a handoff or for a new task.",
	"Check results against the current assignment and the actual files or output before acting on them.",
	"Only the primary publishes externally. Workers commit locally.",
];
