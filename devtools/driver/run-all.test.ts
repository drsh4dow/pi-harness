import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { scenarios } from "./run-all.ts";

const fastOne = "src/features/owned-work/levels.scenario.ts";
const liveOne = "src/features/compaction/compaction.live.scenario.ts";

test("a scenario named *.live.scenario.ts is live and any other *.scenario.ts is fast, each list sorted", () =>
	Effect.runPromise(
		Effect.map(scenarios, ({ fast, live }) => {
			expect({
				fastHasFast: Arr.contains(fast, fastOne),
				fastHasLive: Arr.contains(fast, liveOne),
				liveHasLive: Arr.contains(live, liveOne),
				liveHasFast: Arr.contains(live, fastOne),
				fastSorted: Arr.sort(fast, Str.Order),
				liveSorted: Arr.sort(live, Str.Order),
			}).toEqual({
				fastHasFast: true,
				fastHasLive: false,
				liveHasLive: true,
				liveHasFast: false,
				fastSorted: fast,
				liveSorted: live,
			});
		}),
	));

test("a name no fast scenario has exits 1 and says on stderr that --live adds the live ones", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const cli = Bun.spawn([process.execPath, `${import.meta.dirname}/run-all.ts`, "no-such-scenario"], {
				stdout: "pipe",
				stderr: "pipe",
			});

			const [code, stdout, stderr] = yield* Effect.promise(() =>
				Promise.all([cli.exited, new Response(cli.stdout).text(), new Response(cli.stderr).text()]),
			);

			expect({ code, stdout, stderr }).toEqual({
				code: 1,
				stdout: "",
				stderr: "no scenario named no-such-scenario among the fast ones; --live adds the live ones\n",
			});
		}),
	));
