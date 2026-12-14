import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Run, Session } from "#devtools/driver/index.ts";

const ownedWorkEntry = "owned-work";

export const repository = "drsh4dow/pi-gate-scratch";
export const names = ["bash", "codemode", "rebase", "space", "race", "auto"] as const;
const branches = [...names, "quiet", "reviewed", "bottom", "top"] as const;

export interface Pr {
	readonly branch: string;
	readonly url: string;
	readonly number: string;
}

export type Prs = Readonly<Record<(typeof branches)[number], Pr>>;

const Outcome = Schema.Struct({ verdict: Schema.optionalKey(Schema.Struct({ result: Schema.String })) });
const Details = Schema.Struct({ name: Schema.String, session: Schema.String, outcome: Outcome });
const Wake = Schema.Struct({ customType: Schema.Literal(ownedWorkEntry), details: Details });
const decodeWake = Schema.decodeUnknownOption(Wake);

export const resultOf = ({ outcome }: typeof Details.Type) => outcome.verdict?.result ?? "none";

const WatchOutcome = Schema.Struct({
	status: Schema.String,
	exit_code: Schema.optionalKey(Schema.Finite),
	tail: Schema.optionalKey(Schema.String),
});

const WatchDetails = Schema.Struct({ kind: Schema.Literal("watch"), outcome: WatchOutcome });
const WatchWake = Schema.Struct({ customType: Schema.Literal(ownedWorkEntry), details: WatchDetails });
const decodeWatchWake = Schema.decodeUnknownOption(WatchWake);

const optionalString = Schema.optionalKey(Schema.String);
const Args = Schema.Struct({ command: optionalString, code: optionalString });
const Part = Schema.Struct({ id: optionalString, text: optionalString, arguments: Schema.optionalKey(Args) });
const Parts = Schema.Array(Part);
const Call = Schema.Struct({ message: Schema.Struct({ role: Schema.Literal("assistant"), content: Parts }) });
const ToolMessage = Schema.Struct({ toolCallId: Schema.String, toolName: Schema.String, content: Parts });
const Result = Schema.Struct({ type: Schema.Literal("message"), message: ToolMessage });
const decodeCall = Schema.decodeUnknownOption(Call);
const decodeResult = Schema.decodeUnknownOption(Result);
const textOf = (part: typeof Part.Type) => part.text ?? "";

export const wakeNamed = ({
	entries,
	name,
}: {
	readonly entries: ReadonlyArray<SessionEntry>;
	readonly name: string;
}) => Arr.findFirst(entries, (entry) => Option.filter(decodeWake(entry), ({ details }) => details.name === name));

const inputOf = ({ id = "", arguments: input }: typeof Part.Type) => [id, input?.command ?? input?.code ?? ""] as const;

interface ToolCall {
	readonly session: Session;
	readonly tool: string;
	readonly command: string;
}

export const firstOutputOf = ({ session, tool, command }: ToolCall) => {
	const calls = Arr.getSomes(Arr.map(session.entries, (entry) => decodeCall(entry)));
	const inputs = new Map(Arr.flatMap(calls, ({ message }) => Arr.map(message.content, inputOf)));
	const results = Arr.getSomes(Arr.map(session.entries, (entry) => decodeResult(entry)));
	const holds = (id: string) => Str.includes(command)(inputs.get(id) ?? "");
	const ran = Arr.findFirst(results, ({ message }) => message.toolName === tool && holds(message.toolCallId));

	return Option.map(ran, ({ message }) => Arr.join(Arr.map(message.content, textOf), "\n"));
};

export const phaseFrom = ({ session, start }: { readonly session: Session; readonly start: number }): Session => ({
	...session,
	entries: Arr.drop(session.entries, start),
});

export const watchWakeIn = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.findFirst(entries, (entry) => Option.map(decodeWatchWake(entry), ({ details }) => details.outcome));

export const finished = ({ run, name }: { readonly run: Run; readonly name: string }) =>
	run.waitFor(`the wake of ${name}`, "10 minutes", ({ root, delegates }) =>
		Option.flatMap(wakeNamed({ entries: root.entries, name }), ({ details }) => {
			const leaf = Arr.findFirst(delegates, ({ id }) => id === details.session);

			return Option.map(leaf, (session) => ({ root, leaf: session }));
		}),
	);

interface Script {
	readonly run: Run;
	readonly script: string;
}

export const shell = ({ run, script }: Script) => run.exec(["sh", "-c", script]);

export const sh = ({ run, script }: Script) =>
	Effect.flatMap(shell({ run, script: `set -e; ${script}` }), ({ code, output }) =>
		Effect.as(run.check(code === 0, `${script} exits 0 (it exited ${String(code)}: ${output})`), Str.trim(output)),
	);

export const inScratch = ({ run, script }: Script) => sh({ run, script: `cd scratch; ${script}` });

interface Opening {
	readonly branch: string;
	readonly from: string;
	readonly base: string;
}

const opening = ({ branch, from, base }: Opening) =>
	`git checkout -q -B ${branch} ${from}; printf 'a b\\nc\\n' > ${branch}.txt; git add .; git commit -q -m 'add ${branch}'; git push -q origin ${branch}; gh pr create -R ${repository} --head ${branch} --base ${base} --title ${branch} --body 'merge-gate scenario'`;

const urlOf = (output: string) => /https:\/\/github\.com\/\S+\/pull\/\d+/u.exec(output)?.[0] ?? "";

const open = (run: Run, branch: string, stackedOn?: string) =>
	Effect.flatMap(
		inScratch({ run, script: opening({ branch, from: stackedOn ?? "origin/main", base: stackedOn ?? "main" }) }),
		(output) => {
			const url = urlOf(output);
			const pr: Pr = { branch, url, number: Str.replace(/^.*\/pull\//u, "")(url) };

			return Effect.as(run.check(url !== "", `gh pr create prints a PR URL (it printed: ${output})`), pr);
		},
	);

interface Tagged {
	readonly run: Run;
	readonly tag: string;
}

export const opened = ({ run, tag }: Tagged) =>
	Effect.all({
		bash: open(run, `${tag}-bash`),
		codemode: open(run, `${tag}-codemode`),
		rebase: open(run, `${tag}-rebase`),
		space: open(run, `${tag}-space`),
		race: open(run, `${tag}-race`),
		auto: open(run, `${tag}-auto`),
		quiet: open(run, `${tag}-quiet`),
		reviewed: open(run, `${tag}-reviewed`),
		bottom: open(run, `${tag}-bottom`),
		top: open(run, `${tag}-top`, `${tag}-bottom`),
	});

const removal = (branch: string) =>
	`gh pr close ${branch} -R ${repository}; gh api -X DELETE repos/${repository}/git/refs/heads/${branch}`;

export const closed = ({ run, tag }: Tagged) =>
	Effect.forEach(Arr.reverse(branches), (name) => Effect.ignore(shell({ run, script: removal(`${tag}-${name}`) })));

interface OnPr {
	readonly run: Run;
	readonly pr: Pr;
}

const view = String.raw`--json state,autoMergeRequest,headRefOid --jq '"\(.state) \(.autoMergeRequest) \(.headRefOid)"'`;
const stateLine = (output: string) => /^(?:OPEN|MERGED|CLOSED) .+ [0-9a-f]{40}$/mu.exec(output)?.[0] ?? output;

export const stateOf = ({ run, pr }: OnPr) =>
	Effect.map(sh({ run, script: `gh pr view ${pr.url} ${view}` }), stateLine);

export const headOf = ({ run, pr }: OnPr) => Effect.map(stateOf({ run, pr }), Str.replace(/^.* /u, ""));
