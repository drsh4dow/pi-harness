import { type AssistantMessage, type Usage, contentText } from "@earendil-works/pi-ai";
import type { FileOperations, SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { lastFolder } from "#src/features/state-folder/index.ts";

export const Details = Schema.Struct({
	narrative: Schema.String,
	readFiles: Schema.Array(Schema.String),
	modifiedFiles: Schema.Array(Schema.String),
});

export type Details = typeof Details.Type;

type Files = Omit<Details, "narrative">;

export type Anchor = Data.TaggedEnum<{
	Unavailable: { readonly path: string; readonly reason: string };
	State: { readonly path: string; readonly text: string };
	Task: { readonly text: string };
}>;

export const Anchor = Data.taggedEnum<Anchor>();

export type Narrative = Data.TaggedEnum<{
	Written: { readonly text: string };
	Carried: { readonly prior: Option.Option<string>; readonly reason: string };
}>;

export const Narrative = Data.taggedEnum<Narrative>();

export interface Parts {
	readonly switched: boolean;
	readonly narrative: Narrative;
	readonly anchor: Option.Option<Anchor>;
	readonly files: Files;
}

export const narrativeCap = 12_000;

export const carriedNote = "The harness could not write a new narrative at this compaction";

const narrativeBlock = Narrative.$match({
	Written: ({ text }) => text,
	Carried: ({ prior, reason }) =>
		Option.match(prior, {
			onNone: () => `${carriedNote}, because ${reason}.`,
			onSome: (text) =>
				`${carriedNote}, because ${reason}. This is the narrative from the compaction before.\n${text}`,
		}),
});

const anchorBlock = (anchor: Option.Option<Anchor>) =>
	Option.match(anchor, {
		onNone: () => "",
		onSome: Anchor.$match({
			Unavailable: ({ path, reason }) =>
				`Cannot carry ${path}: ${reason}. Recover the agreement from the original exchange or ask before relying on this summary.`,
			State: ({ path, text }) => `<state-file path="${path}">\n${text}\n</state-file>`,
			Task: ({ text }) => `<task>\n${text}\n</task>`,
		}),
	});

const listBlock = (tag: string, paths: ReadonlyArray<string>) => {
	if (paths.length === 0) {
		return "";
	}

	const visible: Array<string> = [];
	let remaining = 6000;

	for (const path of paths) {
		if (path.length < remaining) {
			visible.push(path);
			remaining -= path.length + 1;
		}
	}

	const omitted = paths.length - visible.length;
	const note = omitted === 0 ? "" : `\n[paths omitted: ${String(omitted)}; full list in session compaction details]`;

	return `<${tag}>\n${Arr.join(Arr.sort(visible, Order.String), "\n")}${note}\n</${tag}>`;
};

export const summaryOf = ({ narrative, anchor, files, switched }: Parts) =>
	Arr.join(
		Arr.filter(
			[
				switched
					? "This branch covers more than one work folder. Recover session-wide instructions from the original user messages before acting. Do not transfer permission between tasks."
					: "",
				narrativeBlock(narrative),
				anchorBlock(anchor),
				listBlock("read-files", files.readFiles),
				listBlock("modified-files", files.modifiedFiles),
			],
			Str.isNonEmpty,
		),
		"\n\n",
	);

export const detailsOf = ({ narrative, files }: Parts): Details => ({
	narrative: Narrative.$match(narrative, {
		Written: ({ text }) => text,
		Carried: ({ prior }) => Option.getOrElse(prior, () => ""),
	}),
	...files,
});

const HarnessCompaction = Schema.Struct({ type: Schema.Literal("compaction"), details: Details });

const decodeHarnessCompaction = Schema.decodeUnknownOption(HarnessCompaction);

export interface Prior {
	readonly narrative: Option.Option<string>;
	readonly files: Files;
}

export const priorOf = ({ branchEntries: branch, preparation }: SessionBeforeCompactEvent): Prior => {
	const previous = Arr.findLastIndex(branch, (entry) => entry.type === "compaction");
	const before = Option.flatMap(previous, (index) => lastFolder(Arr.take(branch, index)));

	if (Option.isSome(before) && !Option.contains(lastFolder(branch), before.value)) {
		return { narrative: Option.none(), files: { readFiles: [], modifiedFiles: [] } };
	}

	const ours = Arr.findLast(branch, (entry) => decodeHarnessCompaction(entry));

	return Option.match(ours, {
		onNone: () => ({
			narrative: Option.map(Option.fromNullishOr(preparation.previousSummary), Str.slice(0, narrativeCap)),
			files: { readFiles: [], modifiedFiles: [] },
		}),
		onSome: ({ details: { narrative, ...files } }) => ({
			narrative: Option.liftPredicate(narrative, Str.isNonEmpty),
			files,
		}),
	});
};

export const filesOf = ({ prior, fileOps }: { readonly prior: Files; readonly fileOps: FileOperations }): Files => {
	const modified = new Set([...fileOps.edited, ...fileOps.written, ...prior.modifiedFiles]);
	const recentFirst = new Set([...fileOps.read, ...modified, ...prior.readFiles]);

	return {
		readFiles: Arr.filter(recentFirst, (path) => !modified.has(path)),
		modifiedFiles: Arr.filter(recentFirst, (path) => modified.has(path)),
	};
};

export const taskOf = ({ branchEntries, preparation }: SessionBeforeCompactEvent): Option.Option<string> => {
	const inputs = new Map<string, string>();

	for (const entry of branchEntries) {
		if (entry.id === preparation.firstKeptEntryId) {
			break;
		}

		if (entry.type === "message" && entry.message.role === "user") {
			inputs.set(entry.id, contentText(entry.message.content, "\n"));
		}
	}

	for (const entry of branchEntries) {
		if (entry.type === "context_edit" && inputs.has(entry.targetId)) {
			inputs.set(entry.targetId, contentText(entry.replacement?.content ?? "", "\n"));
		}
	}

	const text = Arr.join(Arr.filter([...inputs.values()], Str.isNonEmpty), "\n\n");

	return Option.liftPredicate(text, Str.isNonEmpty);
};

export const systemPrompt =
	"Write only the compaction narrative. Do not answer or continue the conversation. Pi shortens tool results here with `[... N more characters truncated]`. That marker alone does not mean the original result was incomplete or the call needs repeating.";

const historyLine = (anchor: Option.Option<Anchor>) =>
	Option.match(anchor, {
		onNone: () => "Drop finished history, since the session file keeps it.",
		onSome: Anchor.$match({
			Unavailable: () => "The selected record is unavailable. Identify gaps in the agreement.",
			State: () =>
				"The summary carries STATE.md separately. Keep later corrections and original references. Drop finished history.",
			Task: () =>
				"Drop finished history, since the session file keeps it. Do not restate the task and follow-ups, which the summary carries after the narrative.",
		}),
	});

export const promptOf = ({
	prior,
	conversation,
	anchor,
	customInstructions,
	overrun,
}: {
	readonly prior: Option.Option<string>;
	readonly conversation: string;
	readonly anchor: Option.Option<Anchor>;
	readonly customInstructions: Option.Option<string>;
	readonly overrun: Option.Option<number>;
}) =>
	Arr.join(
		[
			...prior.pipe(
				Option.map((text) => `<previous-narrative>\n${text}\n</previous-narrative>`),
				Option.toArray,
			),
			`<conversation>\n${conversation}\n</conversation>`,
			Arr.join(
				[
					"Write the narrative of the work so far, for the agent that continues it after this compaction. It replaces the previous narrative, if there is one, and the conversation above.",
					"Keep the goal, the constraints still in force, the open work, the next steps, and the context they need, such as exact file paths, names and error messages.",
					"Say where the work stands now. Do not list the steps already done or what their tool calls returned, unless the open work still needs that result.",
					historyLine(anchor),
					Option.match(overrun, {
						onNone: () => "Write at most 1,500 words.",
						onSome: (chars) =>
							`Your last reply ran ${String(chars)} characters and must stay under ${String(narrativeCap)}. Write at most 750 words.`,
					}),
				],
				"\n",
			),
			...customInstructions.pipe(
				Option.map((focus) => `Additional focus: ${focus}`),
				Option.toArray,
			),
		],
		"\n\n",
	);

export type Reply = Data.TaggedEnum<{
	Fits: { readonly text: string };
	Over: { readonly chars: number };
	Failed: { readonly reason: string };
}>;

export const Reply = Data.taggedEnum<Reply>();

export const replyOf = (message: AssistantMessage): Reply => {
	if (message.stopReason === "error" || message.stopReason === "aborted") {
		return Reply.Failed({
			reason: `the model call ended with ${message.stopReason}: ${message.errorMessage ?? "no message"}`,
		});
	}

	if (Arr.some(message.content, (block) => block.type === "toolCall")) {
		return Reply.Failed({ reason: "the reply called a tool" });
	}

	const text = Str.trim(contentText(message.content));

	if (message.stopReason === "length" || text.length > narrativeCap) {
		return Reply.Over({ chars: text.length });
	}

	return Str.isEmpty(text) ? Reply.Failed({ reason: "the reply held no text" }) : Reply.Fits({ text });
};

export const narrativeFrom = ({ reply, prior }: { readonly reply: Reply; readonly prior: Option.Option<string> }) =>
	Reply.$match(reply, {
		Fits: ({ text }) => Narrative.Written({ text }),
		Over: ({ chars }) =>
			Narrative.Carried({
				prior,
				reason: `the reply ran over the cap twice, the second time ${String(chars)} characters`,
			}),
		Failed: ({ reason }) => Narrative.Carried({ prior, reason }),
	});

const noUsage: Usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export const totalUsage = (usages: ReadonlyArray<Usage>): Usage =>
	Arr.reduce(usages, noUsage, (sum, usage) => ({
		input: sum.input + usage.input,
		output: sum.output + usage.output,
		cacheRead: sum.cacheRead + usage.cacheRead,
		cacheWrite: sum.cacheWrite + usage.cacheWrite,
		totalTokens: sum.totalTokens + usage.totalTokens,
		cost: {
			input: sum.cost.input + usage.cost.input,
			output: sum.cost.output + usage.cost.output,
			cacheRead: sum.cost.cacheRead + usage.cost.cacheRead,
			cacheWrite: sum.cost.cacheWrite + usage.cost.cacheWrite,
			total: sum.cost.total + usage.cost.total,
		},
	}));
