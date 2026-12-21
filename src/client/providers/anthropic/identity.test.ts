import { expect, test } from "bun:test";

import { normalizeContext } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/compat";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { fakeServer } from "#devtools/driver/index.ts";
import { fakeFetch, spawned } from "#devtools/testing/index.ts";
import { subscriptionPrompt } from "./index.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");
const subscription = "sk-ant-oat01-test";
const identity = "You are Claude Code, Anthropic's official CLI for Claude.";
const systemPrompt = "Keep this instruction.";

const context = normalizeContext({ systemPrompt, messages: [{ role: "user", content: "hi", timestamp: 0 }] });

const RequestBody = Schema.Struct({ system: Schema.Array(Schema.Struct({ text: Schema.String })) });

const decodeRequest = Schema.decodeUnknownEffect(Schema.fromJsonString(RequestBody));

const stop = () => Response.json({ error: { message: "stop here" } }, { status: 400 });

test.each([
	{ name: "direct OAuth", model: opus, apiKey: subscription, claudeCode: true },
	{ name: "a setup-token account", model: { ...opus, provider: "ultra-b" }, apiKey: subscription, claudeCode: true },
	{ name: "an API key", model: opus, apiKey: "sk-ant-api03-test", claudeCode: false },
	{ name: "a key containing the token prefix", model: opus, apiKey: "key-sk-ant-oat01-test", claudeCode: false },
	{ name: "another model", model: { ...opus, id: "gemini-4-neon" }, apiKey: subscription, claudeCode: false },
	{
		name: "an Anthropic endpoint override",
		model: { ...opus, baseUrl: "https://api.anthropic.com.proxy.invalid" },
		apiKey: subscription,
		claudeCode: false,
	},
])("Claude Code identity for $name is $claudeCode", ({ model, apiKey, claudeCode }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { fetch, requests } = fakeFetch(stop);

			yield* Effect.promise(() =>
				anthropicMessagesApi()
					.streamSimple(model, context, {
						apiKey,
						fetch,
						onPayload: (payload) => subscriptionPrompt({ payload, model, subscription: apiKey === subscription }),
					})
					.result(),
			);

			const { system } = yield* decodeRequest(requests[0]?.[1]?.body);

			expect(system).toEqual(claudeCode ? [{ text: identity }, { text: systemPrompt }] : [{ text: systemPrompt }]);
		}),
	),
);

const pi = `${import.meta.dirname}/../../../../node_modules/.bin/pi`;

test("the installed pi CLI sends no Claude Code identity to a proxy with a subscription token", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();
			const bodies: Array<string> = [];

			const server = yield* fakeServer((body) => {
				bodies.push(body);

				return stop();
			});

			yield* fs.writeFileString(`${folder}/SYSTEM.md`, "Shared instructions.");
			yield* fs.writeFileString(`${folder}/primary.md`, "Primary only.");
			yield* fs.writeFileString(
				`${folder}/models.json`,
				`{"providers":{"proxy":{"baseUrl":"http://127.0.0.1:${String(server.port)}","api":"anthropic-messages","apiKey":"${subscription}","models":[{"id":"${opus.id}"}]}}}`,
			);

			yield* spawned({
				command: [
					pi,
					"--no-session",
					"--model",
					`proxy/${opus.id}`,
					"-e",
					`${import.meta.dirname}/../../../../agent/extensions/prompt/index.ts`,
					"-p",
					"hi",
				],
				cwd: folder,
				env: {
					PATH: Bun.env["PATH"],
					HOME: folder,
					PI_CODING_AGENT_DIR: folder,
					PI_OFFLINE: "1",
					TMPDIR: Bun.env["TMPDIR"],
				},
			});

			expect(bodies[0]).toContain("You are a coding agent operating inside a custom harness.");
			expect(bodies[0]).toContain("Primary only.");
			expect(bodies[0]).not.toContain(identity);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));
