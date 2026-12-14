import type { JsonValue } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
	SessionShutdownEvent,
	SessionStartEvent,
	SessionTreeEvent,
	ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { type Static, Type } from "typebox";

import { type PiHost, piHost, toolResult } from "#src/client/pi/index.ts";
import { readState, stateRoot, validFolder } from "#src/client/state-folder/index.ts";
import { labelTerminal, ownTerminal } from "#src/client/terminals/index.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const entryKind = "pi.state";

const decodeEntry = Schema.decodeUnknownOption(
	Schema.Struct({
		type: Schema.Literal("custom"),
		customType: Schema.Literal(entryKind),
		data: Schema.Struct({ folder: Schema.String }),
	}),
);

export const lastFolder = (branch: ReadonlyArray<SessionEntry>) =>
	Arr.findLast(branch, (entry) => decodeEntry(entry)).pipe(Option.map(({ data }) => data.folder));

const publish = (env: Env, folder: string) =>
	Effect.gen(function* () {
		const terminal = yield* ownTerminal;

		if (Option.isSome(terminal)) {
			yield* labelTerminal({ terminal: terminal.value, labels: { [entryKind]: folder } });
		}
	}).pipe(
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(env)),
		Effect.catchCause((cause) => Effect.logWarning(cause)),
	);

type Session = Pick<ExtensionContext["sessionManager"], "getBranch" | "getSessionId">;

const Selection = Type.Object({
	folder: Type.String({ description: "project/work under ~/.local/state/pi-agent, e.g. ledger/export." }),
	mode: Type.Union([Type.Literal("start"), Type.Literal("resume")], {
		description: "Resume requires an existing STATE.md. Start allows a new one. Neither writes the file.",
	}),
});

export const workGuidelines = [
	"Select project/work for long work, not routine tasks. Use a new session for a different project.",
	"On pickup, even in a restarted session, use resume to reread STATE.md before reporting status or acting. Another session may have updated it. Check progress against current evidence and recheck stale results when practical.",
	"In STATE.md keep ## Agreement: goal, constraints, what counts as done and amendments. Cite the session and entry IDs, including both your question and my reply for a terse answer. Retain superseded decisions. Quote publication permissions with their scope.",
	"Edit ## Progress separately: evidence, stale assumptions, unfinished work and next action. List decisions I owe you as bullets under ### Waiting on you there.",
];

interface SelectionContext {
	readonly env: Env;
	readonly pi: Pick<ExtensionAPI, "appendEntry">;
	readonly session: Session;
}

const select = Effect.fn("select")(function* ({ env, pi, session }: SelectionContext, input: Static<typeof Selection>) {
	const home = env["HOME"] ?? "";
	const folder = `${stateRoot(home)}/${input.folder}`;
	const text = yield* readState(home, folder);

	if (input.mode === "resume" && Option.isNone(text)) {
		return yield* Effect.fail(
			`Missing ${folder}/STATE.md. Recover the agreement from this project's original exchange or ask.`,
		);
	}

	if (!Option.contains(lastFolder(session.getBranch()), folder)) {
		pi.appendEntry(entryKind, { folder });
	}

	yield* publish(env, folder);

	const current = session.getSessionId();
	const record = Option.getOrNull(text);

	return toolResult({
		text: `Selected in session: ${current}\n${folder}/STATE.md\n${record ?? "New work. Write the agreement and progress here."}`,
		json: { folder, session: current, record },
		isError: false,
	});
});

export const selectWork = (
	context: SelectionContext & { readonly host: Pick<PiHost<NodeServices.NodeServices, never>, "run"> },
) =>
	({
		name: "select_work",
		label: "Select work",
		description: "Select long-running work for this session branch and read its STATE.md for compaction and Herdr.",
		promptGuidelines: [`Current session: ${context.session.getSessionId()}`, ...workGuidelines],
		executionMode: "sequential",
		parameters: Selection,
		execute: (_id, input, signal) =>
			context.host.run(
				select(context, input).pipe(
					Effect.orElseSucceed((message) =>
						toolResult({ text: message, json: { error: message }, isError: true }),
					),
				),
				{ signal },
			),
	}) satisfies ToolDefinition<typeof Selection, JsonValue>;

interface Branch {
	readonly sessionManager: Pick<Session, "getBranch">;
}

interface Pi {
	readonly on: {
		(event: "session_start", handler: (event: SessionStartEvent, ctx: Branch) => Promise<void>): void;
		(event: "session_tree", handler: (event: SessionTreeEvent, ctx: Branch) => Promise<void>): void;
		(event: "session_shutdown", handler: (event: SessionShutdownEvent) => Promise<void>): void;
	};
}

export const stateFolder = (env: Env) => (pi: Pi) => {
	const host = piHost(NodeServices.layer);

	const restore = ({ sessionManager }: Branch) => {
		const selected = lastFolder(sessionManager.getBranch()).pipe(
			Option.filter(validFolder(env["HOME"] ?? "")),
			Option.getOrElse(() => ""),
		);

		return host.run(publish(env, selected));
	};

	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));
	pi.on("session_shutdown", () => host.run(publish(env, "")));
};
