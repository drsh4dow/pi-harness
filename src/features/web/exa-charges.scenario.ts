import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";

import {
	type Run,
	type Session,
	type Sessions,
	Turn,
	delegatesStarted,
	fakeServer,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";

const model = "ultra-a/claude-fable-5-2";

const rootTerminal = "exa-root";

const workerName = "exa worker";

const searchPrompt = "Search the web for the root query.";

const fetchPrompt = "Fetch the page that only Exa reads in full.";

const codemodePrompt = "Search the web from a codemode script.";

const delegatePrompt = "Start the worker that searches the web.";

const workerTask = "Search the web for the worker query, then answer done.";

const rootQuery = "exa charges root query";

const codemodeQuery = "exa charges codemode query";

const workerQuery = "exa charges worker query";

const thinPage = "https://example.com/";

const Zero = Schema.Literal(0);

const ProviderCost = Schema.Struct({
	input: Zero,
	output: Zero,
	cacheRead: Zero,
	cacheWrite: Zero,
	total: Schema.Finite,
	totalFromProvider: Schema.Literal(true),
});

const ExaUsage = Schema.Struct({
	type: Schema.Literal("usage"),
	kind: Schema.Literals(["web_search", "web_fetch"]),
	provider: Schema.Literal("exa"),
	model: Schema.Literals(["search", "contents"]),
	note: Schema.optionalKey(Schema.String),
	usage: Schema.Struct({
		input: Zero,
		output: Zero,
		cacheRead: Zero,
		cacheWrite: Zero,
		totalTokens: Zero,
		cost: ProviderCost,
	}),
});

type ExaUsage = typeof ExaUsage.Type;

interface Charge extends Pick<ExaUsage, "kind" | "model"> {
	readonly usd: number;
}

const charges = {
	rootSearch: { kind: "web_search", model: "search", usd: 0.005 },
	rootFetch: { kind: "web_fetch", model: "contents", usd: 0.002 },
	codemodeSearch: { kind: "web_search", model: "search", usd: 0.007 },
	workerSearch: { kind: "web_search", model: "search", usd: 0.011 },
} as const satisfies Record<string, Charge>;

const rootCharges: ReadonlyArray<Charge> = [charges.rootSearch, charges.rootFetch, charges.codemodeSearch];

const searchCharges: ReadonlyMap<string, number> = new Map([
	[rootQuery, charges.rootSearch.usd],
	[codemodeQuery, charges.codemodeSearch.usd],
	[workerQuery, charges.workerSearch.usd],
]);

const ExaRequest = Schema.Union([
	Schema.Struct({ query: Schema.String }),
	Schema.Struct({ urls: Schema.Array(Schema.String) }),
]);

const decodeRequest = Schema.decodeOption(Schema.fromJsonString(ExaRequest));

const refused = (why: string) => Response.json({ error: why }, { status: 400 });

const searchAnswer = (query: string) =>
	Option.match(Option.fromUndefinedOr(searchCharges.get(query)), {
		onNone: () => refused(`no charge scripted for the query ${query}`),
		onSome: (total) =>
			Response.json({
				results: [{ url: "https://example.com/hit", title: "Hit", highlights: ["A scripted hit."] }],
				costDollars: { total },
			}),
	});

const contentsAnswer = (urls: ReadonlyArray<string>) =>
	Response.json({
		results: Arr.map(urls, (url) => ({
			url,
			title: "Exa page",
			text: Str.repeat(40)("Exa read this page in full. "),
		})),
		costDollars: { total: charges.rootFetch.usd },
	});

const exaAnswer = (body: string) =>
	Option.match(decodeRequest(body), {
		onNone: () => refused(`not an Exa request: ${body}`),
		onSome: (request) => ("urls" in request ? contentsAnswer(request.urls) : searchAnswer(request.query)),
	});

const exa = await fakeServer(exaAnswer).pipe(Effect.provideService(Scope.Scope, Scope.makeUnsafe()), Effect.runPromise);

exa.unref();

const called = (name: string, input: Schema.JsonObject) => Turn.Tools({ calls: [{ name, input }] });

const rootCalls: ReadonlyMap<string, Turn> = new Map([
	[searchPrompt, called("web_search", { query: rootQuery })],
	[fetchPrompt, called("web_fetch", { url: thinPage })],
	[
		codemodePrompt,
		called("codemode", { code: `await tools.web_search({ query: "${codemodeQuery}" });\nreturn "searched";` }),
	],
	[
		delegatePrompt,
		called("delegate", {
			name: workerName,

			model,

			message: workerTask,
		}),
	],
]);

const done = Turn.Text({ text: "done" });

const script = scripted({
	reply: ({ task, last }) => {
		if (task === workerTask) {
			return last === task ? called("web_search", { query: workerQuery }) : done;
		}

		return rootCalls.get(last) ?? done;
	},
});

const decodeUsage = Schema.decodeUnknownOption(ExaUsage);

const exaUsageIn = (session: Session) => Arr.getSomes(Arr.map(session.entries, (entry) => decodeUsage(entry)));

const usageEntriesIn = (session: Session) => Arr.filter(session.entries, ({ type }) => type === "usage").length;

const isCharge = (found: ExaUsage, expected: Charge) =>
	found.kind === expected.kind &&
	found.model === expected.model &&
	found.usage.cost.total === expected.usd &&
	found.note === undefined;

const sameCharges = (found: ReadonlyArray<ExaUsage>, expected: ReadonlyArray<Charge>) =>
	found.length === expected.length && Arr.every(Arr.zip(found, expected), ([each, charge]) => isCharge(each, charge));

const described = (listed: ReadonlyArray<Charge>) =>
	Arr.join(
		Arr.map(listed, ({ kind, model: endpoint, usd }) => `${kind} exa/${endpoint} $${String(usd)}`),
		", ",
	);

const chargesOf = (found: ReadonlyArray<ExaUsage>): ReadonlyArray<Charge> =>
	Arr.map(found, ({ kind, model: endpoint, usage }) => ({ kind, model: endpoint, usd: usage.cost.total }));

const checkCharges = (
	run: Run,
	{
		who,
		session,
		expected,
	}: { readonly who: string; readonly session: Session; readonly expected: ReadonlyArray<Charge> },
) =>
	Effect.gen(function* () {
		const found = exaUsageIn(session);
		const usageEntries = usageEntriesIn(session);
		const notes = Arr.filter(found, ({ note }) => note !== undefined).length;

		yield* run.say(`${who}'s Exa usage entries: ${described(chargesOf(found))}`);
		yield* run.check(
			usageEntries === found.length && sameCharges(found, expected),
			`the ${who}'s session holds exactly the usage entries [${described(expected)}], each with zero tokens, totalFromProvider and no note (it holds ${String(usageEntries)} usage entries, ${String(found.length)} of that shape, ${String(notes)} with a note: [${described(chargesOf(found))}])`,
		);
	});

const rootSession = (run: Run) => run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root));

const promptAndCheck = (
	run: Run,
	{ prompt, expected }: { readonly prompt: string; readonly expected: ReadonlyArray<Charge> },
) =>
	Effect.gen(function* () {
		yield* run.root.prompt(prompt, "1 minute");

		const session = yield* rootSession(run);

		yield* checkCharges(run, { who: "root", session, expected });
	});

const Wake = Schema.Struct({ name: Schema.Literal(workerName), session: Schema.String });

const wakesIn = wakesWith(Wake);

const workerOf = ({ root, delegates }: Sessions) =>
	Arr.findFirst(delegatesStarted(root.entries), ({ data }) => data.name === workerName).pipe(
		Option.flatMap(({ data }) => Arr.findFirst(delegates, ({ id }) => id === data.child_session_id)),
	);

const workerSettled = (run: Run) =>
	run.waitFor(`the root's wake from ${workerName}`, "2 minutes", (sessions) =>
		Option.all({
			root: Option.some(sessions.root),
			wake: Arr.head(wakesIn(sessions.root.entries)),
			worker: workerOf(sessions),
		}),
	);

const Priced = Schema.Struct({ cost: Schema.Struct({ total: Schema.Finite }) });

const AssistantCost = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({ role: Schema.Literal("assistant"), usage: Priced }),
});

const decodeAssistantCost = Schema.decodeUnknownOption(AssistantCost);

const modelCostOf = (session: Session) => {
	const assistants = Arr.getSomes(Arr.map(session.entries, (entry) => decodeAssistantCost(entry)));

	return Num.sumAll(Arr.map(assistants, ({ message }) => message.usage.cost.total));
};

const exaCostOf = (listed: ReadonlyArray<Charge>) => Num.sumAll(Arr.map(listed, ({ usd }) => usd));

const Terminal = Schema.Struct({ labels: Schema.Record(Schema.String, Schema.String) });

const CostLabel = Schema.Struct({
	own: Schema.Finite,
	delegates: Schema.Array(Schema.Struct({ name: Schema.String, usd: Schema.Finite })),
});

const decodeTerminal = Schema.decodeOption(Schema.fromJsonString(Terminal));

const decodeCostLabel = Schema.decodeOption(Schema.fromJsonString(CostLabel));

const costLabelOf = (run: Run) =>
	Effect.map(run.exec(["hc", "get", rootTerminal]), ({ output }) =>
		decodeTerminal(output).pipe(
			Option.flatMap(({ labels }) => Option.fromUndefinedOr(labels["pi.cost"])),
			Option.flatMap(decodeCostLabel),
		),
	);

interface Spend {
	readonly own: number;
	readonly worker: number;
}

const expectedSpend = ({ root, worker }: { readonly root: Session; readonly worker: Session }): Spend => ({
	own: Num.round(modelCostOf(root) + exaCostOf(rootCharges), 4),
	worker: Num.round(modelCostOf(worker) + charges.workerSearch.usd, 4),
});

const labelledSpend = (label: typeof CostLabel.Type) => {
	const worker = Arr.findFirst(label.delegates, ({ name }) => name === workerName);

	return { own: label.own, worker: Option.getOrUndefined(worker)?.usd };
};

const matches = ({
	expected,
	seen,
}: {
	readonly expected: Spend;
	readonly seen: Option.Option<typeof CostLabel.Type>;
}) =>
	Option.exists(seen, (label) => {
		const spend = labelledSpend(label);

		return spend.own === expected.own && spend.worker === expected.worker;
	});

const checkCostLabel = (run: Run) =>
	Effect.gen(function* () {
		const read = Effect.gen(function* () {
			const settled = yield* workerSettled(run);
			const seen = yield* costLabelOf(run);

			return { expected: expectedSpend(settled), seen };
		});

		const last = yield* Effect.repeat(read, { until: matches, schedule: Schedule.spaced("1 second"), times: 30 });
		const seen = Option.map(last.seen, labelledSpend);

		const shown = Option.match(seen, {
			onNone: () => "no pi.cost label",
			onSome: ({ own, worker }) => `own ${String(own)}, ${workerName} ${String(worker ?? "none")}`,
		});

		yield* Option.match(last.seen, { onNone: () => run.say("no pi.cost label"), onSome: (label) => run.say(label) });
		yield* run.check(
			matches(last),
			`the pi.cost label counts the root's own spend ${String(last.expected.own)}, its model calls plus ${String(exaCostOf(rootCharges))} of Exa, and the worker's ${String(last.expected.worker)}, its model calls plus ${String(charges.workerSearch.usd)} of Exa (it reads ${shown})`,
		);
	});

const checkSessionStats = (run: Run) =>
	Effect.gen(function* () {
		const statsCost = yield* run.root.sessionCost;
		const root = yield* rootSession(run);
		const modelCost = modelCostOf(root);
		const expected = modelCost + exaCostOf(rootCharges);

		yield* run.say(`get_session_stats cost ${String(statsCost)}, model calls ${String(modelCost)}`);
		yield* run.check(
			Math.abs(statsCost - expected) < 1e-9,
			`pi's session stats count the root's model calls $${String(modelCost)} plus $${String(exaCostOf(rootCharges))} of Exa, $${String(expected)} (they count $${String(statsCost)})`,
		);
	});

const checkWorker = (run: Run) =>
	Effect.gen(function* () {
		const { root, wake, worker } = yield* workerSettled(run);

		yield* run.check(
			wake.details.session === worker.id,
			`the root's wake names the worker's session ${worker.id} (it names ${wake.details.session})`,
		);
		yield* checkCharges(run, { who: "worker", session: worker, expected: [charges.workerSearch] });
		yield* checkCharges(run, { who: "root", session: root, expected: rootCharges });
	});

const openRootTerminal = (run: Run) =>
	Effect.gen(function* () {
		const opened = yield* run.exec(["hc", "run", "--bg", "--no-parent", "--name", rootTerminal, "sleep", "infinity"]);

		yield* run.check(
			opened.code === 0,
			`hc opens the root's terminal ${rootTerminal} (it exits ${String(opened.code)}: ${opened.output})`,
		);
	});

scenario({
	env: process.env,
	model,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	rootEnv: { EXA_BASE_URL: `http://127.0.0.1:${String(exa.port)}`, EXA_API_KEY: "fake", HC_TERMINAL_ID: rootTerminal },
	play: (run) =>
		Effect.gen(function* () {
			yield* openRootTerminal(run);
			yield* promptAndCheck(run, { prompt: searchPrompt, expected: [charges.rootSearch] });
			yield* promptAndCheck(run, { prompt: fetchPrompt, expected: [charges.rootSearch, charges.rootFetch] });
			yield* promptAndCheck(run, { prompt: codemodePrompt, expected: rootCharges });
			yield* run.root.prompt(delegatePrompt, "1 minute");
			yield* checkWorker(run);
			yield* checkCostLabel(run);
			yield* checkSessionStats(run);
		}),
});
