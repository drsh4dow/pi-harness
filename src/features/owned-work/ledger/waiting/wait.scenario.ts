import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Call,
	type Run,
	TextPart,
	Turn,
	jobsSettled,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";

const nap = "Watch a nap and wait for it in the same response.";

const longNap = "Watch a long nap and wait for it in the same response, then do what any message from me says.";

const steer = "Stop waiting. Cancel the long nap watch.";

const quickNap = "Watch a quick nap and wait for watch-3, the ref it will get, in the same response.";

const slowNap = "Watch a slow nap and wait for it for one second in the same response.";

const timedOutNote = "watch-4 still run. End your turn and each result wakes you.";

interface Play {
	readonly prompt: string;
	readonly calls: ReadonlyArray<Call>;
}

const plays: ReadonlyArray<Play> = [
	{
		prompt: nap,
		calls: [
			{ name: "watch", input: { name: "nap", command: "sleep 1 && echo napped" } },
			{ name: "wait", input: {} },
		],
	},
	{
		prompt: longNap,
		calls: [
			{ name: "watch", input: { name: "long nap", command: "sleep 60 && echo napped" } },
			{ name: "wait", input: {} },
		],
	},
	{ prompt: steer, calls: [{ name: "cancel", input: { of: [{ ref: "watch-2" }] } }] },
	{
		prompt: quickNap,
		calls: [
			{ name: "watch", input: { name: "quick nap", command: "sleep 0.5 && echo batched" } },
			{ name: "wait", input: { of: [{ ref: "watch-3" }] } },
		],
	},
	{
		prompt: slowNap,
		calls: [
			{ name: "watch", input: { name: "slow nap", command: "sleep 30 && echo napped" } },
			{ name: "wait", input: { timeout: 1 } },
		],
	},
	{
		prompt: timedOutNote,
		calls: [
			{ name: "wait", input: {} },
			{ name: "wait", input: { of: [{ ref: "watch-4" }] } },
		],
	},
];

const model = scripted({
	reply: ({ last }) =>
		Option.match(
			Arr.findFirst(plays, ({ prompt }) => Str.includes(prompt)(last)),
			{ onNone: () => Turn.Text({ text: "done" }), onSome: ({ calls }) => Turn.Tools({ calls }) },
		),
});

const Call = Schema.Struct({
	type: Schema.String,
	name: Schema.optionalKey(Schema.String),
	id: Schema.optionalKey(Schema.String),
});

const WaitCall = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({ role: Schema.Literal("assistant"), timestamp: Schema.Finite, content: Schema.Array(Call) }),
});

const ReplyMessage = Schema.Struct({
	role: Schema.Literal("toolResult"),
	toolName: Schema.Literal("wait"),
	toolCallId: Schema.String,
	isError: Schema.Boolean,
	timestamp: Schema.Finite,
	content: Schema.Array(TextPart),
});

const WaitReply = Schema.Struct({ type: Schema.Literal("message"), message: ReplyMessage });

const wakesIn = wakesWith(Schema.Struct({ ref: Schema.String }));

const decodeReply = Schema.decodeUnknownOption(WaitReply);

const settledOf = (entries: ReadonlyArray<SessionEntry>, ref: string) =>
	Arr.findFirst(jobsSettled(entries), ({ data }) => data.handle === ref);

const callOf = ({ message }: typeof WaitCall.Type, tool: string) =>
	Arr.findFirst(message.content, ({ type, name }) => type === "toolCall" && name === tool);

const callsWait = (call: typeof WaitCall.Type) => Option.isSome(callOf(call, "wait"));

const waitCalls = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.filter(Arr.getSomes(Arr.map(entries, (entry) => Schema.decodeUnknownOption(WaitCall)(entry))), callsWait);

const waitReplies = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.getSomes(Arr.map(entries, (entry) => decodeReply(entry)));

const wakesFor = (entries: ReadonlyArray<SessionEntry>, ref: string) =>
	Arr.filter(wakesIn(entries), ({ details }) => details.ref === ref);

const textOf = ({ message }: typeof WaitReply.Type) =>
	Arr.join(Arr.getSomes(Arr.map(message.content, ({ text }) => Option.fromUndefinedOr(text))), "\n");

const settledWait = (run: Run) =>
	Effect.gen(function* () {
		yield* run.root.prompt(nap, "30 seconds");

		const found = yield* run.waitFor("watch-1's settle, the first wait and its reply", "5 seconds", ({ root }) =>
			Option.all({
				settled: settledOf(root.entries, "watch-1"),
				call: Arr.head(waitCalls(root.entries)),
				reply: Arr.head(waitReplies(root.entries)),
			}),
		);

		const settledAt = Date.parse(found.settled.timestamp);
		const calledBefore = settledAt - found.call.message.timestamp;
		const lag = found.reply.message.timestamp - settledAt;
		const text = textOf(found.reply);

		yield* run.say({ waitCalledMsBeforeSettle: calledBefore, replyMsAfterSettle: lag });
		yield* run.check(
			calledBefore > 0,
			`the root called wait before watch-1 settled (${String(calledBefore)} ms before)`,
		);
		yield* run.check(
			Num.between(lag, { minimum: 0, maximum: 1000 }),
			`the wait replied within 1 s of watch-1's settle (${String(lag)} ms)`,
		);
		yield* run.check(
			Str.includes('"ref":"watch-1"')(text) && Str.includes("napped")(text),
			`the wait's reply carries watch-1's result (it reads ${text})`,
		);
	});

const steeredWait = (run: Run) =>
	Effect.gen(function* () {
		const prompt = yield* Effect.forkChild(run.root.prompt(longNap, "30 seconds"));

		yield* run.waitFor("the second wait call", "10 seconds", ({ root }) => Arr.get(waitCalls(root.entries), 1));

		const steeredAt = yield* Clock.currentTimeMillis;

		yield* run.root.steer(steer);

		const reply = yield* run.waitFor("the second wait's reply", "5 seconds", ({ root }) =>
			Arr.get(waitReplies(root.entries), 1),
		);

		const lag = reply.message.timestamp - steeredAt;
		const text = textOf(reply);

		yield* run.say({ secondReplyMsAfterSteer: lag, secondReply: text });
		yield* run.check(
			lag <= 1000 && Str.includes("watch-2 still run")(text),
			`the second wait replied within 1 s of the steer, naming watch-2 as running (${String(lag)} ms, it reads ${text})`,
		);
		yield* Fiber.join(prompt);
	});

const batchedWait = (run: Run) =>
	Effect.gen(function* () {
		yield* run.root.prompt(quickNap, "30 seconds");

		const entries = yield* run.waitFor("the root's session", "5 seconds", ({ root }) => Option.some(root.entries));

		const waitId = Option.flatMap(Arr.get(waitCalls(entries), 2), (call) =>
			Option.flatMap(callOf(call, "wait"), ({ id }) => Option.fromUndefinedOr(id)),
		);

		const reply = Arr.findFirst(waitReplies(entries), ({ message }) => Option.contains(waitId, message.toolCallId));
		const text = Option.match(reply, { onNone: () => "nothing, it has no reply", onSome: textOf });

		yield* run.check(
			Str.includes('"ref":"watch-3"')(text) && Str.includes("batched")(text),
			`the wait batched with watch carries watch-3's result (it reads ${text})`,
		);
	});

const waitIdsOf = (call: typeof WaitCall.Type) =>
	Arr.flatMap(call.message.content, ({ type, name, id }) =>
		type === "toolCall" && name === "wait" && id !== undefined ? [id] : [],
	);

const replyTo = (entries: ReadonlyArray<SessionEntry>, id: string) =>
	Arr.findFirst(waitReplies(entries), ({ message }) => message.toolCallId === id);

const firstReplyAt = (entries: ReadonlyArray<SessionEntry>, index: number) =>
	Arr.get(waitCalls(entries), index).pipe(
		Option.flatMap((call) => Arr.head(waitIdsOf(call))),
		Option.flatMap((id) => replyTo(entries, id)),
	);

const repeatedWait = (run: Run) =>
	Effect.gen(function* () {
		yield* run.root.prompt(slowNap, "30 seconds");

		const found = yield* run.waitFor("the timed-out wait and the two after it", "5 seconds", ({ root }) =>
			Option.all({
				timedOut: firstReplyAt(root.entries, 3),
				again: Arr.get(waitCalls(root.entries), 4),
				entries: Option.some(root.entries),
			}),
		);

		const timedOutText = textOf(found.timedOut);

		yield* run.check(
			Str.includes(timedOutNote)(timedOutText) && !Str.includes("Call wait again")(timedOutText),
			`the wait that timed out tells the root to end its turn (it reads ${timedOutText})`,
		);

		const repeats = Arr.getSomes(Arr.map(waitIdsOf(found.again), (id) => replyTo(found.entries, id)));

		yield* run.check(repeats.length === 2, `both waits after it replied (${String(repeats.length)} did)`);

		for (const repeat of repeats) {
			const lag = repeat.message.timestamp - found.again.message.timestamp;
			const text = textOf(repeat);

			yield* run.say({ repeatReplyMsAfterCall: lag, repeatReply: text });
			yield* run.check(
				repeat.message.isError &&
					Str.includes("nothing changed since your last wait timed out")(text) &&
					lag <= 1000,
				`a wait after the timed-out one is refused within 1 s (${String(lag)} ms, error ${String(repeat.message.isError)}, it reads ${text})`,
			);
		}
	});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			yield* settledWait(run);
			yield* steeredWait(run);

			const wakes = yield* run.waitFor("the root's session", "5 seconds", ({ root }) =>
				Option.some(wakesFor(root.entries, "watch-1")),
			);

			yield* run.check(
				wakes.length === 0,
				`no wake carried watch-1 after the wait did (${String(wakes.length)} did)`,
			);

			yield* batchedWait(run);
			yield* repeatedWait(run);
		}),
});
