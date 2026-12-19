import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import { run } from "#devtools/testing/index.ts";
import { ControlReply, ControlRequest, listen } from "#src/client/control-socket/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { fastSession } from "./index.ts";

const astra = { provider: "openai-codex", api: "openai-codex-responses", id: "gpt-6.3-astra" };
const direct = { provider: "openai", api: "openai-responses", id: "gpt-5.4" };

const setup = (role: "root" | "worker" = "root", path = "/test") => {
	const host = piHost(TestClock.layer());
	const fast = fastSession({ host, rootSocket: role === "root" ? path : undefined });
	const statuses: Array<string | undefined> = [];

	const ui = {
		notify: Function.constVoid,
		setStatus: (_key: string, text: string | undefined) => {
			statuses.push(text);
		},
	};

	const command = (args: string) => Effect.promise(() => fast.command(args, { ui }));

	const request = (model = astra, id = model.id) =>
		Effect.promise(() =>
			Promise.resolve(
				fast.beforeRequest({ type: "before_provider_request", payload: { model: id, store: false } }, { model }),
			),
		);

	return { host, fast, statuses, command, request };
};

test("priority is opt-in and confined to matching OpenAI GPT payloads", () => {
	const { host, fast, command, request } = setup();

	return host.run(
		Effect.gen(function* () {
			const initial = yield* request();

			expect(initial).toEqual({ model: astra.id, store: false });

			yield* command("");

			for (const model of [astra, direct, { ...direct, api: "openai-completions" }]) {
				const payload = yield* request(model);

				expect(payload).toEqual({ model: model.id, store: false, service_tier: "priority" });
			}

			for (const model of [
				{ ...astra, provider: "proxy" },
				{ ...direct, id: "o3" },
				{ ...direct, api: "anthropic-messages" },
			]) {
				const payload = yield* request(model);

				expect(payload).toEqual({ model: model.id, store: false });
			}

			const mismatch = yield* request(astra, "different");

			expect(mismatch).toEqual({ model: "different", store: false });

			yield* fast.reset;

			const afterReset = yield* request();

			expect(afterReset).toEqual({ model: astra.id, store: false });
		}),
	);
});

test("status and bad input preserve authorization, and the footer and requests expire together", () => {
	const { host, fast, command, request, statuses } = setup();

	return host.run(
		Effect.gen(function* () {
			fast.start("primary");
			yield* command("1m");
			const original = yield* fast.check("primary");

			yield* TestClock.adjust("59 seconds");
			yield* command("status");
			yield* command("until 25:00 PST");

			const stillActive = yield* fast.check("primary");

			expect(stillActive).toEqual(original);

			const before = yield* request();

			expect(before).toMatchObject({ service_tier: "priority" });
			expect(statuses[0]).toContain("GPT fast until");

			yield* TestClock.adjust("1 second");

			const after = yield* request();

			expect(after).toEqual({ model: astra.id, store: false });
			expect(statuses).toHaveLength(2);
			expect(statuses[1]).toBeUndefined();
		}),
	);
});

test("a worker follows only its live primary across mode changes, expiry and socket reuse", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();
			const path = `${folder}/primary.sock`;
			const primary = setup("root", path);
			const worker = setup("worker");
			const normal = { model: astra.id, store: false };
			const priority = { ...normal, service_tier: "priority" };

			primary.fast.start("first");
			worker.fast.start("worker", { id: "first", path });
			yield* worker.command("");
			const disconnected = yield* worker.request();

			expect(disconnected).toEqual(normal);

			yield* listen({
				path,
				handle: (line) =>
					Effect.gen(function* () {
						const { tool, params } = yield* Schema.decodeEffect(ControlRequest)(line);

						if (tool !== "check_fast") {
							return yield* Effect.die("Expected a fast mode check");
						}

						const details = yield* Effect.promise(() => primary.host.run(primary.fast.check(params)));

						return yield* Schema.encodeEffect(ControlReply)({ isError: false, details });
					}).pipe(Effect.orDie),
			});

			const before = yield* worker.request();
			yield* primary.command("1m");
			const enabled = yield* worker.request();
			yield* primary.command("2m");
			yield* Effect.promise(() => primary.host.run(TestClock.adjust("1 minute")));
			const extended = yield* worker.request();
			yield* Effect.promise(() => primary.host.run(TestClock.adjust("1 minute")));
			const expired = yield* worker.request();
			yield* primary.command("");
			const again = yield* worker.request();
			yield* primary.command("off");
			const disabled = yield* worker.request();

			expect([before, enabled, extended, expired, again, disabled]).toEqual([
				normal,
				priority,
				priority,
				normal,
				priority,
				normal,
			]);

			yield* primary.fast.reset;
			primary.fast.start("second");
			yield* primary.command("");
			const stale = yield* worker.request();
			const current = yield* primary.request();

			expect([stale, current]).toEqual([normal, priority]);
		}),
	));

test("replacing a timer cancels its expiry, and off revokes the replacement", () => {
	const { host, command, request } = setup();

	return host.run(
		Effect.gen(function* () {
			yield* command("1m");
			yield* command("2h");
			yield* TestClock.adjust("1 minute");

			const replacement = yield* request();

			expect(replacement).toMatchObject({ service_tier: "priority" });

			yield* command("off");

			const revoked = yield* request();

			expect(revoked).toEqual({ model: astra.id, store: false });
		}),
	);
});
