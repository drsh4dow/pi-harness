import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { save } from "#devtools/guide-routing/commands.ts";
import { type Execute, type Finding, type Run, fail } from "#devtools/guide-routing/contract.ts";
import { guidesIn, identify, routing } from "#devtools/guide-routing/observe/index.ts";
import { pairs } from "#devtools/guide-routing/pairs/index.ts";
import { starters } from "#devtools/guide-routing/starters/index.ts";
import { UsageError } from "#devtools/harness/index.ts";
import { checkLabels, configure, conversation } from "./recording.ts";
import { privateTerminal } from "./terminal.ts";

type Slot = "A1" | "F2";

const slots: ReadonlyArray<Slot> = ["A1", "F2"];

type Terminal = Effect.Success<ReturnType<typeof privateTerminal>>;

const inspectRoot = Effect.fn("inspectRoot")(function* (run: Run, slot: Slot, terminal: Terminal) {
	const labels = yield* terminal.finish;
	yield* save(`${run.out}/context.json`, labels);
	const record = yield* conversation(run.home).pipe(Effect.result);

	if (Result.isFailure(record)) {
		const reason = record.failure;

		return [fail(Schema.is(UsageError)(reason) ? reason.message : "unreadable ACP conversation")];
	}

	const { head, calls, failures } = record.success;
	run.head = head;
	run.calls = calls;
	run.reads.clear();
	const guides = yield* guidesIn(run);

	for (const call of calls) {
		call.reads = identify(guides, call);

		for (const key of call.reads) {
			run.reads.add(key);
		}
	}

	const scenario = starters[slot];

	const routes = yield* routing(run, { slot, scenario, pairs });
	const application = yield* scenario.check(run);

	return [...failures, ...checkLabels({ slot, labels, calls }), ...routes, ...application];
});

const findingFor = (slot: string, { kind, message }: Finding): Finding => {
	const signIn = kind === "interrupted" && /sign[ -]?in|login|authentication|401|403/iu.test(message);

	return { kind, message: signIn ? `${slot}: P3 blocked: isolated agy sign-in unavailable` : `${slot}: ${message}` };
};

export const liveRoots = Effect.fn("liveRoots")(function* (out: string, execute: Execute) {
	const findings: Array<Finding> = [];

	for (const slot of slots) {
		let terminal: Terminal = { finish: Effect.fail(UsageError.make({ message: "private hc not started" })) };

		const results = yield* execute({
			model: "neon",
			out: `${out}/${slot}`,
			slot,
			setup: (run) =>
				Effect.gen(function* () {
					const runtime = yield* configure(run);
					terminal = yield* privateTerminal(run, runtime);
				}),
			inspect: (run) => inspectRoot(run, slot, terminal),
		});

		findings.push(...Arr.map(results, (finding) => findingFor(slot, finding)));
	}

	return findings;
});
