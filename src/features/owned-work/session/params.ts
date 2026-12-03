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
	"Starting work returns a handle at once. Its result reaches you as a wake once you end your turn, or in the reply of a `wait` call, never while another tool call runs.",
];

export const delegateGuidelines = [
	"You orchestrate. You read and search, run the playbook and keep its steps, write briefs, audit each answer, do the git and `gh` work that commits, creates, folds, rebases or publishes branches and PRs, and write your own state: the state folder, your steps file, and scratch files under `/tmp`. Every hands-on step goes to a leaf: any edit or write of another file (code, docs, guides, config, a rebase conflict), and any run of a build, test, check, scenario, measurement or review. When a playbook, a skill or your brief says to do such a step, write the leaf's brief and audit its result. The harness refuses your `edit` or `write` of another file.",
	"Reading of more than about 1,500 lines, or of three or more areas, goes to delegates, one per area in parallel, each asked for the facts you need with file, line, and quotes. This holds when the reading serves your own plan. Context spent on reading never comes back, so read yourself only what a brief or a judgment needs.",
	"Run independent parts, where no two write the same file and none needs another's result, as delegates started in one turn with one `group` name, and use the **swarm** skill for three or more leaves.",
	"Write each delegate task message as the delegate's whole world. Name the task, the inputs as file paths, what counts as done, and the shape of the answer.",
	"Give each delegate that commits its own branch or worktree, and start it there with cwd.",
	"You own every delegate's work. Review the diff and write your own summary. Accept a check when the answer quotes its receipt line verbatim, `check: receipt <id>: …`, naming the head's tree, the first 12 characters of `git rev-parse <head>^{tree}`. Otherwise a leaf runs it. A report with no receipt line or artifact path is not evidence.",
	"Give a fix round, a follow-up, a retry, or the next queue item to a fresh delegate with the original brief, every later directive, and the prior agent's report and branch. Resume an existing delegate only when the work needs state that lives in it and is costly to move: its checkout, its uncommitted changes, or a process it still runs.",
	"A delegate that reports something missing hands you a gap. Supply it in a fresh delegate's message. If only someone above you can settle it, it is your own open question now.",
];

export const ownerGuidelines = [
	"Hand implementation to one owner per slice when a slice has written acceptance criteria or the work has two or more slices. Coupled code gets one owner.",
	"An owner you start can start delegates of its own, so hand it its whole slice. A leaf cannot.",
];

export const lastLevelGuideline =
	"Your delegates cannot start delegates of their own, so give each one work it can finish alone.";
