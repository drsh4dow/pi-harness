import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";

import { spawnerAs } from "#devtools/testing/index.ts";
import { AntigravityError, antigravityUsage } from "./index.ts";

const gemini = `{"name":"Gemini Models","buckets":[
{"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.9993008971214294,"reset_time":"2026-12-13T12:58:25Z"},
{"id":"gemini-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1,"reset_time":"2026-12-07T17:26:26Z"}]}`;

const thirdParty = `{"name":"Claude and GPT models","buckets":[
{"id":"3p-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"},
{"id":"3p-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":0.25,"reset_time":"1970-01-01T00:00:00Z"}]}`;

const payload = (status: string, groups = `${gemini},${thirdParty}`) =>
	`{"conversation_id":"","status":"${status}","response":"...","command":{"name":"usage","data":{"groups":[${groups}]}}}`;

const onlyUsageJson = `[ "$0 $*" = "agy usage --json" ] || { echo "unexpected $0 $*" >&2; exit 9; }`;

const agyRunning = (body: string) =>
	spawnerAs(({ command, args }) => ChildProcess.make("sh", ["-c", `${onlyUsageJson}\n${body}`, command, ...args]));

const agyMissing = spawnerAs(({ command, args, options }) =>
	ChildProcess.make(command, args, {
		...options,
		env: { PATH: `/nonexistent-antigravity-test-${String(process.pid)}` },
		extendEnv: false,
	}),
);

const failure = Effect.flip(antigravityUsage);

const agyAnswering = agyRunning(`printf '%s' '${payload("SUCCESS")}'`);

test("agy usage --json gives one window per bucket, named by window and group, with percent used and live resets", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const windows = yield* antigravityUsage;

			const named = Arr.map(windows, ({ name, resetsAt }) => ({
				name,
				resetsAt: Option.map(resetsAt, DateTime.formatIso),
			}));

			expect(named).toEqual([
				{ name: "weekly · Gemini Models", resetsAt: Option.some("2026-12-13T12:58:25.000Z") },
				{ name: "5-hour · Gemini Models", resetsAt: Option.some("2026-12-07T17:26:26.000Z") },
				{ name: "weekly · Claude and GPT models", resetsAt: Option.none() },
				{ name: "5-hour · Claude and GPT models", resetsAt: Option.none() },
			]);
			expect(windows[0]?.percent).toBeCloseTo(0.06991028785705566, 10);
			expect(Arr.map(Arr.drop(windows, 1), ({ percent }) => percent)).toEqual([0, 0, 75]);
		}).pipe(Effect.provide(agyAnswering)),
	));

const withoutResets = `{"name":"Claude and GPT models","buckets":[
{"id":"3p-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.5,"reset_time":"2026-12-13T12:58:25Z"},
{"id":"3p-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1},
{"id":"3p-daily","name":"Daily Limit Remaining","window":"daily","remaining_fraction":0.75,"reset_time":null},
{"id":"3p-monthly","name":"Monthly Limit Remaining","window":"monthly","remaining_fraction":0.25,"reset_time":""}]}`;

const agyWithoutResets = agyRunning(`printf '%s' '${payload("SUCCESS", withoutResets)}'`);

test("buckets whose reset_time is omitted, null or empty decode with no reset, as agy 1.5.27 answers", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const windows = yield* antigravityUsage;

			const named = Arr.map(windows, ({ name, percent, resetsAt }) => ({
				name,
				percent,
				resetsAt: Option.map(resetsAt, DateTime.formatIso),
			}));

			expect(named).toEqual([
				{
					name: "weekly · Claude and GPT models",
					percent: 50,
					resetsAt: Option.some("2026-12-13T12:58:25.000Z"),
				},
				{ name: "5-hour · Claude and GPT models", percent: 0, resetsAt: Option.none() },
				{ name: "daily · Claude and GPT models", percent: 25, resetsAt: Option.none() },
				{ name: "monthly · Claude and GPT models", percent: 75, resetsAt: Option.none() },
			]);
		}).pipe(Effect.provide(agyWithoutResets)),
	));

const numericReset = `{"name":"Gemini Models","buckets":[
{"id":"gemini-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1,"reset_time":123}]}`;

const agyNumericReset = agyRunning(`printf '%s' '${payload("SUCCESS", numericReset)}'`);

test("a SUCCESS answer whose bucket reset_time is not a string fails as an unexpected shape", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toEqual(AntigravityError.make({ message: "agy usage answered in an unexpected shape" }));
		}).pipe(Effect.provide(agyNumericReset)),
	));

const refusal = (fields: string) => agyRunning(`printf '%s' '{"conversation_id":"",${fields}}'`);

test.each([
	{
		name: "with its error",
		agy: refusal('"status":"ERROR","error":"quota service unavailable"'),
		message: "agy usage answered ERROR: quota service unavailable",
	},
	{ name: "without an error", agy: refusal('"status":"ERROR"'), message: "agy usage answered ERROR: no error given" },
])("a status other than SUCCESS $name fails naming its status and error", ({ agy, message }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toEqual(AntigravityError.make({ message }));
		}).pipe(Effect.provide(agy)),
	),
);

const signedOut = "Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.";

const agySignedOut = agyRunning(`echo '${signedOut}' >&2; exit 1`);

test("a signed-out agy, which exits 1 with its reason on stderr as agy 1.5.27 does, fails naming that reason", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toEqual(AntigravityError.make({ message: signedOut }));
		}).pipe(Effect.provide(agySignedOut)),
	));

const agyMalformed = agyRunning(`printf '%s' '{"status":"SUCCESS",'`);

test("malformed JSON fails with an AntigravityError", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toBeInstanceOf(AntigravityError);
		}).pipe(Effect.provide(agyMalformed)),
	));

const goTrace = String.raw`panic: runtime error: invalid memory address or nil pointer dereference\n\ngoroutine 1 [running]:\nmain.main()\n\t/src/main.go:12 +0x1d\nexit status 2\n\n\n`;

const agyPanicking = agyRunning(`printf '${goTrace}' >&2; exit 2`);

test("a non-zero exit with a Go stack trace on stderr fails with only its last non-empty line", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toEqual(AntigravityError.make({ message: "exit status 2" }));
		}).pipe(Effect.provide(agyPanicking)),
	));

test("agy missing from PATH fails with a one-line AntigravityError", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* failure;

			expect(error).toEqual(AntigravityError.make({ message: "NotFound: ChildProcess.spawn (agy usage --json)" }));
		}).pipe(Effect.provide(agyMissing)),
	));
