import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { Host } from "#src/client/agy/index.ts";
import { Gh, type PrView, type StackMember, type VerdictRecord, verdictsOf } from "#src/client/github/index.ts";
import { MergeRequest } from "./merge-request.ts";

export type Authorization = Data.TaggedEnum<{
	Allow: { readonly headPinArgs: ReadonlyArray<string> };
	Refuse: { readonly why: string };
}>;

export const Authorization = Data.taggedEnum<Authorization>();

interface Reading {
	readonly view: PrView;
	readonly patchId: string;
	readonly verdicts: ReadonlyArray<VerdictRecord>;
}

const shortSha = Str.slice(0, 7);

const isPass = ({ result }: VerdictRecord) => result === "pass" || result === "pass+notes";

const placeOf = ({ view, patchId }: Reading, verdict: VerdictRecord) => {
	if (verdict.head === view.head) {
		return "this head";
	}

	return verdict.patchId === patchId ? "the same patch" : "another patch";
};

const verifierFix: Readonly<Record<Host, (url: string) => string>> = {
	pi: (url) =>
		`Fix: start a verifier with the delegate tool, with role "leaf" and reviews "${url}". Merge again after it passes.`,
	agy: (url) =>
		`Fix: start a verifier with \`ow-spawn --role leaf --model review --reviews ${url}\` through \`hc run --bg\`, and wait for it with \`hc wait --children all\`. Merge again after it passes.`,
	"agy-in-pi": (url) =>
		`Fix: start a verifier with \`ow delegate --role leaf --model review --reviews ${url}\`, and end your turn until pi wakes you with its result. Merge again after it passes.`,
};

const refusalOf = (host: Host, reading: Reading): Option.Option<string> => {
	const { view, verdicts } = reading;

	if (Option.contains(view.reviewDecision, "CHANGES_REQUESTED")) {
		return Option.some(
			`${view.ref} has changes requested on GitHub. Address them, push, and get a new review. The gate refuses while they stand.`,
		);
	}

	if (Arr.some(verdicts, (verdict) => isPass(verdict) && placeOf(reading, verdict) !== "another patch")) {
		return Option.none();
	}

	const found = Arr.map(
		verdicts,
		(verdict) =>
			`- ${verdict.result} by ${verdict.verifier.name} at ${shortSha(verdict.head)}, ${placeOf(reading, verdict)}.`,
	);

	return Option.some(
		Arr.join(
			[
				`${view.ref} has no pass at its head ${shortSha(view.head)}, nor at an older head with the same patch.`,
				...(Arr.isReadonlyArrayNonEmpty(found)
					? ["Verdicts found:", ...found]
					: ["No verdict is recorded for it."]),
				verifierFix[host](view.url),
			],
			"\n",
		),
	);
};

interface Decision {
	readonly host: Host;
	readonly header: string;
	readonly readings: ReadonlyArray<Reading>;
	readonly headPinArgs: ReadonlyArray<string>;
}

const decide = ({ host, header, readings, headPinArgs }: Decision): Authorization => {
	const refusals = Arr.getSomes(Arr.map(readings, (reading) => refusalOf(host, reading)));

	return Arr.isReadonlyArrayNonEmpty(refusals)
		? Authorization.Refuse({ why: Arr.join([header, ...refusals], "\n") })
		: Authorization.Allow({ headPinArgs });
};

const readingOf = (root: string) => (pr: string) =>
	Effect.gen(function* () {
		const gh = yield* Gh;
		const view = yield* gh.view(pr);
		const patchId = yield* gh.patchId(pr);
		const verdicts = yield* verdictsOf(root)(view);
		const reading: Reading = { view, patchId, verdicts };

		return reading;
	});

const landedBy = (members: ReadonlyArray<StackMember>, ceiling: string) => {
	const landing = Option.match(
		Arr.findFirstIndex(members, ({ number }) => number === ceiling),
		{ onNone: () => members, onSome: (index) => Arr.take(members, index + 1) },
	);

	return Arr.flatMap(landing, ({ number, state }) => (state === "open" ? [number] : []));
};

interface GateInput {
	readonly root: string;
	readonly host: Host;
}

const stackMerge = ({ root, host }: GateInput, ceiling: string) =>
	Effect.gen(function* () {
		const gh = yield* Gh;
		const members = yield* gh.stackOf(ceiling);

		const readings = yield* Effect.forEach(landedBy(members, ceiling), readingOf(root), {
			concurrency: "unbounded",
		});

		const refs = Arr.join(
			Arr.map(readings, ({ view }) => view.ref),
			", ",
		);

		return decide({ host, header: `merge gate: stack merge refused. It lands ${refs}.`, readings, headPinArgs: [] });
	});

const merge = ({ root, host }: GateInput, pr: string) =>
	Effect.map(readingOf(root)(pr), (reading) =>
		decide({
			host,
			header: "merge gate: merge refused.",
			readings: [reading],
			headPinArgs: ["--match-head-commit", reading.view.head],
		}),
	);

export const gate =
	(input: GateInput) =>
	(
		request: MergeRequest,
	): Effect.Effect<Authorization, never, Gh | Effect.Services<ReturnType<ReturnType<typeof verdictsOf>>>> =>
		MergeRequest.$match(request, {
			Refuse: ({ why }) => Effect.succeed(Authorization.Refuse({ why })),
			Merge: ({ pr }) => merge(input, pr),
			StackMerge: ({ ceiling }) => stackMerge(input, ceiling),
		}).pipe(
			Effect.catchTag("GhError", ({ args, why }) =>
				Effect.succeed(
					Authorization.Refuse({
						why: `merge gate: merge refused, because the gate could not read what it lands. ${Arr.join(args, " ")} failed: ${why}`,
					}),
				),
			),
		);
