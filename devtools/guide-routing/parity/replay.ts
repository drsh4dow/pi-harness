import { uuidv7 } from "@earendil-works/pi-ai/utils/uuid";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { command } from "#devtools/guide-routing/commands.ts";
import { type Run, fail } from "#devtools/guide-routing/contract.ts";
import { HookInput, HookOutput, Receipt, offerReceiptPath } from "#src/client/agy/index.ts";
import { PI_OWNED_WORK_SOCK } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF } from "#src/client/pi/index.ts";

export const canary = "PrivateProjectInstruction";

export const prepare = Effect.fn("prepare")(function* ({ home, repo, env }: Run, worker: boolean) {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.makeDirectory(`${repo}/.pi`, { recursive: true });

	for (const file of ["AGENTS.md", ".pi/SYSTEM.md", ".pi/APPEND_SYSTEM.md"]) {
		yield* fs.writeFileString(`${repo}/${file}`, canary);
	}

	if (!worker) {
		yield* fs.copyFile(`${home}/.pi/devtools/prompts/capture.ts`, `${home}/.pi/agent/extensions/capture.ts`);
		env["PI_PROMPTS_SKILLS"] = `${home}/primary.json`;
	}
});

const privateFile = Effect.fn("privateFile")(function* (path: string, name: string) {
	const fs = yield* FileSystem.FileSystem;
	const { type, mode } = yield* fs.lstat(path).pipe(Effect.mapError(() => fail(`missing ${name}`)));
	const permissions = mode % 0o1_0000;

	if (type !== "File" || permissions !== 0o600) {
		return yield* Effect.fail(fail(`${name} must be a private 0600 file`));
	}

	const text = yield* fs.readFileString(path).pipe(Effect.mapError(() => fail(`unreadable ${name}`)));

	return { text, mode: permissions.toString(8) };
});

const decodeStage = Schema.decodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));
const fields = ["brief", "cwd", "level", "preamble", "readOnly", "role", "section", "skillRefs"];

const handoff = Effect.fn("handoff")(function* ({ home, env }: Run, worker: boolean) {
	if (!worker) {
		const fs = yield* FileSystem.FileSystem;

		const skills = yield* fs
			.readFileString(`${home}/primary.json`)
			.pipe(Effect.mapError(() => fail("missing primary skills")));

		return { env: { ...env, PI_AGY_PRIMARY_SKILLS: skills } };
	}

	const brief = env[PI_OWNED_WORK_BRIEF];

	if (brief === undefined) {
		return yield* Effect.fail(fail("missing worker brief"));
	}

	const stage = yield* privateFile(`${brief}.context`, "worker context");
	const data = yield* decodeStage(stage.text).pipe(Effect.mapError(() => fail("invalid worker context")));
	const staged = Arr.sort(Rec.keys(data), Order.String);

	if (!Equal.equals(staged, fields) || data["level"] !== 2 || data["readOnly"] !== false) {
		return yield* Effect.fail(fail("unexpected worker staging fields or authority"));
	}

	return { env, stageMode: stage.mode };
});

const session = Schema.decodeUnknownEffect(
	Schema.Struct({ type: Schema.Literal("session"), id: Schema.NonEmptyString }),
);

const encode = Schema.encodeEffect(Schema.fromJsonString(HookInput));
const decode = Schema.decodeEffect(Schema.fromJsonString(HookOutput.SessionStart));
const decodeReceipt = Schema.decodeEffect(Schema.fromJsonString(Receipt), { onExcessProperty: "error" });

export const replay = Effect.fn("replay")(function* (run: Run, worker: boolean, keys: ReadonlyArray<string>) {
	const { repo, home } = run;
	const { env, stageMode } = yield* handoff(run, worker);
	const { id } = yield* session(run.sessions[0]).pipe(Effect.mapError(() => fail("missing session id")));

	const launchId = uuidv7();
	const startedAt = yield* Effect.map(DateTime.now, DateTime.formatIso);
	const path = offerReceiptPath(`${home}/replay.agy.log`, launchId);
	const role = worker ? "worker" : "root";

	const input = yield* encode({
		hookEventName: "SessionStart",
		cwd: repo,
		conversationId: launchId,
		transcriptPath: `${home}/transcript.jsonl`,
		workspacePaths: [repo],
	}).pipe(Effect.mapError(() => fail("invalid SessionStart frame")));

	const hook = yield* command(run, [`${home}/.pi/agent/bin/agy-hook`], {
		input,
		timeout: 20,
		env: {
			...env,
			PI_AGY_LAUNCH_ID: launchId,
			PI_AGY_PI_SESSION_ID: id,
			PI_AGY_STARTED_AT: startedAt,
			PI_AGY_RECEIPT_PATH: path,
			PI_OWNED_WORK_ROLE: role,
			[PI_OWNED_WORK_SOCK]: `${home}/replay.sock`,
		},
	}).pipe(Effect.mapError(() => fail("SessionStart replay did not finish")));

	if (hook.code !== 0) {
		return yield* Effect.fail(fail(`agy-hook exited ${String(hook.code)}`));
	}

	const { injectSteps } = yield* decode(hook.stdout).pipe(Effect.mapError(() => fail("invalid SessionStart output")));
	const injection = injectSteps?.[0]?.systemMessage.systemMessage;

	if (injection === undefined || injectSteps?.length !== 1) {
		return yield* Effect.fail(fail("expected one SessionStart injection"));
	}

	const file = yield* privateFile(path, "offer receipt");

	const receipt = yield* decodeReceipt(file.text).pipe(
		Effect.mapError(() => fail("invalid or non-key-only offer receipt")),
	);

	const expected = { version: 1, launchId, piSessionId: id, startedAt, role, keys };

	if (!Equal.equals({ ...receipt, keys: Arr.sort(receipt.keys, Order.String) }, expected)) {
		return yield* Effect.fail(fail("receipt does not match launch, role or injected guides"));
	}

	return { injection, receipt, stageMode, receiptMode: file.mode };
});
