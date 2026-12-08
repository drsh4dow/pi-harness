import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { type Run, scenario, scripted, Turn } from "#devtools/driver/index.ts";

const limitedFor = new Map([
	["ultra-a", 3],
	["ultra-b", 6],
]);

interface Answer {
	readonly account: string;
	readonly at: number;
	readonly status: number;
}

const answers: Array<Answer> = [];
const started: Array<number> = [];

const backAt = (account: string) => (started[0] ?? 0) + (limitedFor.get(account) ?? 0) * 1000;

const weeklyLimitHit = (back: number) =>
	Turn.Failure({
		status: 429,
		body: {
			type: "error",
			error: { type: "rate_limit_error", message: "This request would exceed your rate limit." },
		},
		headers: {
			"anthropic-ratelimit-unified-status": "rejected",
			"anthropic-ratelimit-unified-7d-status": "rejected",
			"anthropic-ratelimit-unified-7d-reset": String(Math.ceil(back / 1000)),
		},
	});

const model = scripted({
	reply: ({ provider }) => {
		const now = DateTime.toEpochMillis(DateTime.nowUnsafe());

		if (started.length === 0) {
			started.push(now);
		}

		const back = backAt(provider);
		const limited = now < back;

		answers.push({ account: provider, at: now, status: limited ? 429 : 200 });

		return limited ? weeklyLimitHit(back) : Turn.Text({ text: "ok" });
	},
});

const movedTo = (entries: ReadonlyArray<SessionEntry>) =>
	Arr.flatMap(entries, (entry) => (entry.type === "model_change" ? [entry.provider] : []));

const failedOver = (run: Run) =>
	Effect.gen(function* () {
		const back = backAt("ultra-a");
		const answered = Arr.findLast(answers, ({ status }) => status === 200);
		const answeredAt = Option.match(answered, { onNone: () => "never", onSome: ({ at }) => String(at) });

		const moves = yield* run.waitFor("the root's model changes", "10 seconds", ({ root }) =>
			Option.some(movedTo(root.entries)),
		);

		yield* run.say(Arr.map(answers, ({ account, at, status }) => `${account} ${String(at)} ${String(status)}`));
		yield* run.check(
			Arr.join(moves, ",") === "ultra-a,ultra-b,ultra-a",
			`the root starts on ultra-a, moves to ultra-b once and back to ultra-a once (it moved to ${Arr.join(moves, ",")})`,
		);
		yield* run.check(
			Option.exists(answered, ({ account, at }) => account === "ultra-a" && at >= back),
			`ultra-a answers once its reset at ${String(back)} passed (it answered at ${answeredAt})`,
		);
	});

const showedTheWait = (run: Run) =>
	Effect.gen(function* () {
		const path = yield* Path.Path;
		const fs = yield* FileSystem.FileSystem;
		const rpcOut = yield* fs.readFileString(path.join(path.dirname(run.home), "root.out.jsonl"));

		yield* run.check(
			Str.includes("is rate-limited. Waiting until")(rpcOut) && Str.includes("rate-limited until")(rpcOut),
			"the root shows the human it waits, in a notice and in its status line",
		);
	});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const reply = yield* run.root.prompt("Reply with the single word ok.", "3 minutes");

			yield* run.check(
				Option.contains(reply, "ok"),
				`the root answers ok (it answered ${Option.getOrElse(reply, () => "nothing")})`,
			);
			yield* failedOver(run);
			yield* showedTheWait(run);
		}),
});
