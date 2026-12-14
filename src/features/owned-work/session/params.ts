import { Type } from "typebox";

export const HandleRef = Type.Object({ ref: Type.String() });

const Refs = Type.Array(HandleRef, { minItems: 1 });

export const RefsParams = Type.Object({ of: Refs });

const CommandName = Type.String({
	pattern: String.raw`\S`,
	description:
		"A few words that tell this command apart from the others you run, such as `dev server` or `unit tests`. The human sees it in their list of running agents and on its pane.",
});

export const ServeParams = Type.Object({
	name: CommandName,
	command: Type.String({
		minLength: 1,
		description:
			"Run it as is and let it print, rather than redirecting, filtering or silencing it. Pipe it through `tee <file>` to keep a copy. A loop should print one line per pass, so the pane shows it is alive.",
	}),
	ready: Type.Optional(
		Type.String({ description: "Output text that means it is up. The call returns once it appears (60 s at most)." }),
	),
});

export const WatchParams = Type.Object({
	name: CommandName,
	command: Type.String({
		minLength: 1,
		description:
			"Run it as is and let it print, rather than redirecting, filtering or silencing it. The wake already carries what you need. A loop should print one line per pass, so the pane shows it is alive.",
	}),
	deadline: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, description: "Seconds. Only for commands that might hang." }),
	),
});

export const GroupParams = Type.Object({
	name: Type.String({
		pattern: String.raw`\S`,
		description:
			"A few words for what the group's work has in common, such as `principles eval`. The human sees its members under it in their list of running agents.",
	}),
	of: Refs,
});

export const waitTimeout = { default: 240, max: 3600 } as const;

const WaitRefs = Type.Array(HandleRef, {
	minItems: 1,
	description: "Wait only for these jobs. Without it, for any job you hold.",
});

const WaitSeconds = Type.Number({
	exclusiveMinimum: 0,
	maximum: waitTimeout.max,
	description: `Seconds, ${String(waitTimeout.default)} by default.`,
});

export const WaitParams = Type.Object({ of: Type.Optional(WaitRefs), timeout: Type.Optional(WaitSeconds) });

export const promptGuidelines = [
	"Starting work returns a handle at once. Its result reaches you as a wake once you end your turn, never while another tool call runs. Ending your turn is how you wait for running work. Use `wait` only when your next step needs a result due within a few minutes. When a `wait` times out, end your turn.",
];

export const delegateGuidelines = [
	"Give each delegate a self-contained task message with the inputs, scope, and checks it needs, since you cannot message it while it runs and it cannot ask you.",
	"Isolate concurrent writers in separate branches or worktrees with `cwd`.",
	"Start independent delegates in one turn with a shared `group` name to receive all results in one wake.",
	"Use `continues` to continue an unfinished delegate in its own session; start a fresh delegate after a handoff or for a new task.",
	"Check a delegate's claims against the real files or check output before acting on them.",
];

export const ownerGuidelines = [
	"An owner can start leaves of its own; a leaf cannot start delegates.",
	"Only the primary pushes to external remotes and creates or merges PRs; delegates commit locally.",
];

export const lastLevelGuideline =
	"Your delegates cannot start delegates of their own, so give each one work it can finish alone.";
