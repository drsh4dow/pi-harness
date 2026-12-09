import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { buildHook, hookFiles } from "#src/client/agy/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { stateFolderLayer } from "#src/client/state-folder/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const services = Layer.provideMerge(Layer.merge(sourceStampLayer, stateFolderLayer), NodeServices.layer);

const scratch = scratchFolder("agy-plugin-bundle");

const repo = `${import.meta.dirname}/../../..`;

const spawnLimit = { timeout: 60_000 };

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const encodedPayloads = Effect.all({
	SessionStart: encode(recordedPayloads.SessionStart),
	PreToolUse: encode(recordedPayloads.PreToolUse.run_command),
	PostToolUse: encode(recordedPayloads.PostToolUse.run_command),
});

const rootEnv = { PATH: Bun.env["PATH"] ?? "", PI_OWNED_WORK_ROLE: "root" };

const run = (command: ReadonlyArray<string>, stdin: string, env: Readonly<Record<string, string>>) =>
	Effect.suspend(() => {
		const child = Bun.spawn([...command], { stdin: new Blob([stdin]), env, stdout: "pipe", stderr: "pipe" });

		return Effect.all({
			code: Effect.promise(() => child.exited),
			stdout: Effect.promise(() => new Response(child.stdout).text()),
			stderr: Effect.promise(() => new Response(child.stderr).text()),
		});
	});

const realFolder = (name: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.gen(function* () {
			const real = yield* fs.realPath(scratch);
			const linked = yield* fs.realPath(`${repo}/node_modules`);
			const folder = `${real}/${name}`;

			yield* fs.makeDirectory(`${folder}/agent/bin`, { recursive: true });
			yield* fs.symlink(linked, `${folder}/node_modules`);

			return folder;
		}),
	);

const fromRepo = (text: string, root: string) => Str.replaceAll('"#src/', `"${root}/src/`)(text);

const ruleEntry = Effect.fn("ruleEntry")(function* (root: string) {
	const fs = yield* FileSystem.FileSystem;
	const entry = yield* fs.readFileString(`${root}/agent/bin/agy-hook.ts`);
	const wiring = 'import { runAgyHook } from "#src/features/agy-plugin/index.ts";';

	expect(Str.includes(wiring)(entry)).toBe(true);

	return fromRepo(
		Str.replace(
			wiring,
			`import { runHook } from "#src/features/agy-plugin/dispatch.ts";\nimport { handlers } from "../rule.ts";\n\nconst runAgyHook = runHook(handlers);`,
		)(entry),
		root,
	);
});

const rule = (reason: string) => `import * as Effect from "effect/Effect";

export const handlers = {
	SessionStart: () => Effect.succeed({}),
	PreToolUse: () => Effect.succeed({ decision: "deny", reason: "${reason}" }),
	PostToolUse: () => Effect.succeed({}),
};
`;

const denial = (reason: string) => `{"decision":"deny","reason":"${reason}"}\n`;

test.concurrent(
	"a stale bundle rebuilds itself and answers from the edited rule, a rule that does not build denies, and with no bundle the shim answers from source and builds one",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const root = yield* fs.realPath(repo);
				const world = yield* realFolder("drift");
				const { outfile } = hookFiles(`${world}/agent`);
				const shim = [`${world}/agent/bin/agy-hook`] as const;
				const ruleFile = `${world}/agent/rule.ts`;
				const payloads = yield* encodedPayloads;
				const entry = yield* ruleEntry(root);

				yield* fs.writeFileString(ruleFile, rule("rule A"));
				yield* fs.writeFileString(`${world}/agent/bin/agy-hook.ts`, entry);
				yield* fs.copyFile(`${root}/agent/bin/agy-hook`, shim[0]);
				yield* buildHook(hookFiles(`${world}/agent`));

				const first = yield* run(shim, payloads.PreToolUse, rootEnv);

				yield* fs.writeFileString(ruleFile, rule("rule B"));

				const rebuiltAgain = yield* run(["bun", "--no-env-file", outfile], payloads.PreToolUse, {
					...rootEnv,
					PI_AGY_HOOK_REBUILT: "1",
				});

				const stale = yield* run(shim, payloads.PreToolUse, rootEnv);
				const fresh = yield* run(shim, payloads.PreToolUse, rootEnv);

				yield* fs.writeFileString(ruleFile, "export const handlers = {\n");

				const broken = yield* run(shim, payloads.PreToolUse, rootEnv);
				const brokenPost = yield* run(shim, payloads.PostToolUse, rootEnv);

				yield* fs.writeFileString(ruleFile, rule("rule C"));
				yield* fs.remove(outfile);

				const fromSource = yield* run(shim, payloads.PreToolUse, rootEnv);
				const rebuilt = yield* run(shim, payloads.PreToolUse, rootEnv);
				const bundled = yield* fs.exists(outfile);

				const refusal = `agy-hook: ${outfile} is out of date and rebuilding it failed: ${ruleFile}:1:`;
				const rebuilding = `agy-hook: hook sources changed since ${outfile} was built; rebuilding\n`;
				const again = `agy-hook: the hook sources changed again while ${outfile} was rebuilt for this call; retry it`;

				expect({ first, rebuiltAgain, stale, fresh }).toEqual({
					first: { code: 0, stdout: denial("rule A"), stderr: "" },
					rebuiltAgain: { code: 0, stdout: denial(again), stderr: `${again}\n` },
					stale: { code: 0, stdout: denial("rule B"), stderr: rebuilding },
					fresh: { code: 0, stdout: denial("rule B"), stderr: "" },
				});
				expect({
					broken: {
						code: broken.code,
						said: Str.startsWith(`${rebuilding}${refusal}`)(broken.stderr),
						denied: Str.startsWith(`{"decision":"deny","reason":"${refusal}`)(broken.stdout),
					},
					brokenPost: {
						code: brokenPost.code,
						said: Str.startsWith(`${rebuilding}${refusal}`)(brokenPost.stderr),
						stdout: brokenPost.stdout,
					},
				}).toEqual({
					broken: { code: 0, said: true, denied: true },
					brokenPost: { code: 0, said: true, stdout: "{}\n" },
				});
				expect({ fromSource, rebuilt, bundled }).toEqual({
					fromSource: { code: 0, stdout: denial("rule C"), stderr: "" },
					rebuilt: { code: 0, stdout: denial("rule C"), stderr: "" },
					bundled: true,
				});
			}).pipe(Effect.provide(services)),
		),
	spawnLimit,
);

const promptFixture = `#!/bin/sh
echo "the agy-prompt fixture's prompt"
`;

test.concurrent(
	"the real agy-hook bundle answers each recorded payload as agyHook does from source, SessionStart with its agent folder's agy-prompt",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const root = yield* fs.realPath(repo);
				const folder = yield* realFolder("equivalence");
				const agentDir = `${folder}/agent`;
				const { outfile } = hookFiles(agentDir);

				const payloads = {
					...(yield* encodedPayloads),
					SessionStart: yield* encode({ ...recordedPayloads.SessionStart, cwd: folder }),
				};

				const injected = yield* encode({
					injectSteps: [{ systemMessage: { systemMessage: "the agy-prompt fixture's prompt\n" } }],
				});

				const entry = yield* fs.readFileString(`${root}/agent/bin/agy-hook.ts`);

				yield* fs.writeFileString(`${agentDir}/bin/agy-hook.ts`, fromRepo(entry, root));
				yield* fs.writeFileString(`${agentDir}/bin/agy-prompt`, promptFixture, { mode: 0o755 });
				yield* buildHook(hookFiles(agentDir));

				const bundled = yield* Effect.forEach(Rec.values(payloads), (stdin) =>
					Effect.map(run(["bun", "--no-env-file", outfile], stdin, rootEnv), ({ stdout }) => stdout),
				);

				const fromSource = yield* Effect.forEach(Rec.values(payloads), (stdin) =>
					Effect.map(agyHook({ stdin, env: rootEnv, agentDir }), (answer) => `${answer}\n`),
				);

				expect({ sessionStart: fromSource[0], bundled }).toEqual({
					sessionStart: `${injected}\n`,
					bundled: fromSource,
				});
			}).pipe(Effect.provide(services)),
		),
	spawnLimit,
);

const refusingHc = (socket: string) =>
	Bun.listen({
		unix: socket,
		socket: {
			data: (client) => {
				client.write('{"error":{"message":"no such label","data":{"kind":"invalid"}}}\n');
			},
		},
	});

test.concurrent(
	"the real agy-hook bundle keeps stdout to its answer when a label write fails and logs",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const root = yield* fs.realPath(repo);
				const folder = yield* realFolder("stdout");
				const { outfile } = hookFiles(`${folder}/agent`);
				const { PostToolUse } = yield* encodedPayloads;
				const hc = refusingHc(`${folder}/hc.sock`);

				yield* buildHook({ entry: `${root}/agent/bin/agy-hook.ts`, outfile });

				const { code, stdout, stderr } = yield* run(["bun", "--no-env-file", outfile], PostToolUse, {
					...rootEnv,
					HOME: `${folder}/home`,
					HC_TERMINAL_ID: "t1",
					HC_TERMINAL_SOCKET: `${folder}/hc.sock`,
				}).pipe(
					Effect.ensuring(
						Effect.sync(() => {
							hc.stop(true);
						}),
					),
				);

				expect({ code, stdout, logged: Str.includes("no such label")(stderr) }).toEqual({
					code: 0,
					stdout: "{}\n",
					logged: true,
				});
			}).pipe(Effect.provide(services)),
		),
	spawnLimit,
);
