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
	"You orchestrate. You read and search, run the playbook and keep its steps, write briefs, judge each answer against the real artifact, do the local git work that commits, creates, folds or rebases branches, and write your own state: the state folder and your steps file. You may run a build, test, check or scenario yourself to judge an answer or reproduce a bug. A run with bulk output goes to a leaf. Every edit or write of another file (code, docs, guides, config, a rebase conflict) goes to a leaf. When a playbook, a skill or your brief says to make such an edit, write the leaf's brief and judge its result. The harness refuses your `edit` or `write` of another file.",
	"Answer an ordinary question and run deterministic work, such as a count, yourself, unless it edits another file.",
	"Reading of more than about 1,500 lines, or of three or more areas, goes to delegates, one per area in parallel, each asked for the facts you need with file, line, and quotes. This holds when the reading serves your own plan. Context spent on reading never comes back, so read yourself only what a brief or a judgment needs.",
	"Run independent parts, where no two write the same file and none needs another's result, as delegates started in one turn with one `group` name, and use the **swarm** skill for three or more leaves.",
	"Before you delegate a change, settle its invariant, smallest counterexample and deciding check. Write each delegate task message as the delegate's whole world: the task, the inputs as file paths, what must change, what must stay true, the evidence that decides done, when to return a decision, and the shape of the answer.",
	"Give each delegate that commits its own branch or worktree, and start it there with cwd.",
	"Give a fix round, a follow-up, a retry or the next queue item to a fresh delegate, with the original brief, every later directive, and the prior answer and branch. Use `continues` only for state that lives in that delegate: its checkout, its uncommitted changes, or a process it still runs.",
	"Keep a brief to its role. Text every delegate of the work needs goes in `facts.md`, and rules for owners go in `owner.md`. Hand a leaf no `instructionsFile` written for owners.",
	"A delegate's answer is a claim. Check what you will act on against the real artifact before you report it as done. Once the evidence meets the criteria, stop: start no further delegate or check unless your task, a playbook or a skill requires it.",
	"Settle conflicting evidence with a reproducer, not a vote. A failure in the design changes the brief. A local failure goes to a fresh leaf with its failing evidence.",
	"A delegate that reports something missing hands you a gap. Supply it in a fresh delegate's message. If only someone above you can settle it, it is your own open question now.",
];

export const ownerGuidelines = [
	"Hand implementation to one owner per slice when a slice is more than a scoped edit or the work has two or more slices. Coupled code gets one owner.",
	"An owner you start can start delegates of its own, so hand it its whole slice. A leaf cannot.",
	"Only you push work branches and open or merge PRs; owners and leaves commit locally.",
];

export const lastLevelGuideline =
	"Your delegates cannot start delegates of their own, so give each one work it can finish alone.";
