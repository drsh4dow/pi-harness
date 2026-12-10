import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type Session, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { type Block, Card } from "./card.ts";

const model = "openai/gpt-scripted";

const providerKeys = ["OPENCODE_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"];

const scenarioEnv = Rec.filter(process.env, (_value, name) => !Arr.contains(providerKeys, name));

const noOpencodeLogin = "opencode-go has no login. Run /login opencode-go.";

const whyOf = (block: Option.Option<Block>) =>
	Option.match(block, {
		onNone: () => "no opencode-go block",
		onSome: ({ body }) => (body.kind === "unreadable" ? body.why : `a ${body.kind} block`),
	});

const script = scripted({
	usage: { input: 100, output: 100 },
	reply: ({ agent, turn }) =>
		agent === "root" && turn === 0
			? Turn.Tools({
					calls: [
						{
							name: "delegate",
							input: {
								name: "priced leaf",
								role: "leaf",
								model,
								goal: "Record a delegate's reply in the usage ledger",
								message: "Reply with the single word ok.",
							},
						},
						{ name: "wait", input: {} },
					],
				})
			: Turn.Text({ text: "ok" }),
});

const Usage = Schema.Struct({ cost: Schema.Struct({ total: Schema.Finite }) });

const Reply = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("assistant"),
		provider: Schema.Literal("openai"),
		timestamp: Schema.Finite,
		usage: Usage,
	}),
});

type Reply = typeof Reply.Type;

const decodeReply = Schema.decodeUnknownOption(Reply);

const CardEntry = Schema.Struct({ type: Schema.Literal("custom"), customType: Schema.Literal("usage"), data: Card });

const decodeCard = Schema.decodeUnknownOption(CardEntry);

const repliesIn = ({ entries }: Session) => Arr.getSomes(Arr.map(entries, (entry) => decodeReply(entry)));

const cardsIn = ({ entries }: Session) => Arr.getSomes(Arr.map(entries, (entry) => decodeCard(entry)));

const lineOf = ({ message: { timestamp, provider, usage } }: Reply) =>
	`${String(timestamp)}\t${provider}\t${String(usage.cost.total)}`;

const sorted = (lines: ReadonlyArray<string>) => Arr.join(Arr.sort(lines, Order.String), " | ");

const agentFolder = (run: Run) => `${run.home}/.pi/agent`;

const offline = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const auth = `${agentFolder(run)}/auth.json`;

		yield* fs.remove(auth);
		yield* fs.writeFileString(auth, "{}", { mode: 0o600 });
		yield* fs.writeFileString(
			path.join(path.dirname(run.home), "bin", "agy"),
			"#!/bin/sh\necho 'offline in scenario' >&2\nexit 1\n",
			{ mode: 0o755 },
		);
	});

const ledgerLines = (run: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = `${agentFolder(run)}/usage-ledger`;
		const names = yield* fs.readDirectory(folder);
		const days = Arr.filter(names, (name) => /^\d{4}-\d{2}-\d{2}\.tsv$/u.test(name));
		const texts = yield* Effect.forEach(days, (name) => fs.readFileString(`${folder}/${name}`));

		return Arr.filter(Str.split(Arr.join(texts, ""), "\n"), Str.isNonEmpty);
	});

const recordedReplies = (run: Run) =>
	Effect.gen(function* () {
		const { own, below } = yield* run.waitFor("the root's and the leaf's replies", "10 seconds", (sessions) => {
			const replies = { own: repliesIn(sessions.root), below: Arr.flatMap(sessions.delegates, repliesIn) };

			return Arr.isReadonlyArrayNonEmpty(replies.below) ? Option.some(replies) : Option.none();
		});

		const replies = [...own, ...below];
		const recorded = yield* ledgerLines(run);

		yield* run.say(recorded);
		yield* run.check(
			Arr.isReadonlyArrayNonEmpty(own) && sorted(recorded) === sorted(Arr.map(replies, lineOf)),
			`the ledger's day files hold one line for each of the root's ${String(own.length)} and the leaf's ${String(below.length)} openai replies (they hold ${sorted(recorded)})`,
		);

		return replies;
	});

const usageShown = (run: Run, nth: number) =>
	Effect.gen(function* () {
		yield* run.root.prompt("/usage", "1 minute");

		const { data } = yield* run.waitFor(`usage card ${String(nth)}`, "10 seconds", ({ root }) =>
			Arr.get(cardsIn(root), nth - 1),
		);

		const read = Arr.flatMap(data.blocks, ({ account, body }) =>
			body.kind === "unreadable" ? [] : [{ account, body }],
		);

		const accounts = Arr.join(
			Arr.map(read, ({ account }) => account),
			",",
		);

		const opencode = Arr.findFirst(data.blocks, ({ account }) => account === "opencode-go");

		yield* run.say(data);
		yield* run.check(
			accounts === "google,openai",
			`usage card ${String(nth)} read only the two estimates and every other account was unreadable, so the run made no live call (it read ${accounts})`,
		);
		yield* run.check(
			Option.exists(opencode, ({ body }) => body.kind === "unreadable" && body.why === noOpencodeLogin),
			`usage card ${String(nth)} found no opencode-go login, so it asked opencode.ai for nothing (it shows ${whyOf(opencode)})`,
		);

		return Arr.flatMap(read, ({ account, body }) =>
			account === "openai" && body.kind === "read"
				? Arr.map(body.rows, (row) => (row.kind === "note" ? row.text : row.detail))
				: [],
		);
	});

const usdText = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const sessionsUnreadable = (run: Run) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.writeFileString(`${agentFolder(run)}/sessions`, "a file where the sessions folder belongs"),
	);

scenario({
	env: scenarioEnv,
	model,
	models: {
		openai: {
			...script.provider("openai"),
			api: "anthropic-messages",
			apiKey: "scripted",
			models: [{ id: "gpt-scripted", cost: { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0 } }],
		},
	},
	play: (run) =>
		Effect.gen(function* () {
			yield* offline(run);
			yield* run.root.prompt("Start the priced leaf and wait for it.", "1 minute");

			const replies = yield* recordedReplies(run);
			const usd = Arr.reduce(replies, 0, (sum, { message }) => sum + message.usage.cost.total);
			const expected = `${usdText.format(usd)} over ${String(replies.length)} replies`;
			const first = yield* usageShown(run, 1);

			yield* run.check(
				usd > 0 && Arr.join(first, ",") === expected,
				`/usage shows the recorded lines' sum for openai, ${expected} (it shows ${Arr.join(first, ",")})`,
			);
			yield* sessionsUnreadable(run);

			const second = yield* usageShown(run, 2);

			yield* run.check(
				Arr.join(second, ",") === expected,
				`with a file where the sessions folder belongs, a second /usage still shows ${expected} from the ledger (it shows ${Arr.join(second, ",")})`,
			);
		}),
});
