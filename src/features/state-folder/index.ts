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
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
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

export const changedWork = (branch: ReadonlyArray<SessionEntry>) => {
	const current = lastFolder(branch);

	return Arr.some(branch, (entry) =>
		Option.exists(decodeEntry(entry), ({ data }) => !Option.contains(current, data.folder)),
	);
};

declare global {
	var piStateLabelLock: Semaphore.Semaphore | undefined;
}

globalThis.piStateLabelLock ??= Semaphore.makeUnsafe(1);

const inOrder = Semaphore.withPermit(globalThis.piStateLabelLock);

const publish = (env: Env, folder: string) =>
	Effect.gen(function* () {
		const terminal = yield* ownTerminal;

		if (Option.isNone(terminal) || terminal.value === "") {
			return true;
		}

		return yield* labelTerminal({ terminal: terminal.value, labels: { [entryKind]: folder } });
	}).pipe(
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(env)),
		Effect.timeout("1 second"),
		Effect.catchCause((cause) => {
			const message = `Herdr state label update failed: ${String(Cause.squash(cause))}`;

			return Effect.as(Effect.logWarning(message), false);
		}),
	);

type Session = Pick<ExtensionContext["sessionManager"], "getBranch" | "getSessionId">;

const Selection = Type.Object({
	folder: Type.String({ description: "project/work under ~/.local/state/pi-agent" }),
	mode: Type.Union([Type.Literal("start"), Type.Literal("resume")], {
		description: "Start new work or resume an existing STATE.md",
	}),
});

export const workGuidelines = [
	"Select project/work for long work, not routine tasks. Use a new session for a different project.",
	"On pickup, even in a restarted session, use resume to reread STATE.md before reporting status or acting. Another session may have updated it. Check progress against current evidence and recheck stale results when practical.",
	"In STATE.md keep ## Agreement: goal, constraints, what counts as done and amendments. Cite the session and entry IDs, including both your question and my reply for a terse answer. Retain superseded decisions. Quote publication permissions with their scope.",
	"Edit ## Progress separately: evidence, stale assumptions, unfinished work and next action. List decisions I owe you as bullets under ### Waiting on you there.",
];

const template = `## Agreement
<Goal, constraints and definition of done>

## Progress
- [ ] <One verifiable step per item>

### Waiting on you
`;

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

	const published = yield* publish(env, folder);
	const current = session.getSessionId();
	const record = Option.getOrNull(text);
	const body = record ?? `Fill in STATE.md and keep the checklist current:\n\n${template}`;
	const selected = `Selected in session: ${current}\n${folder}/STATE.md\n${body}`;
	const state = { folder, session: current, record };
	const details = record === null ? { ...state, template } : state;
	const warning = "Herdr may still show the previous work. Select the same folder again to retry the label update.";

	return toolResult({
		text: published ? selected : `${warning}\n${selected}`,
		json: published ? details : { ...details, warning },
		isError: false,
	});
});

export const selectWork = (
	context: SelectionContext & { readonly host: Pick<PiHost<NodeServices.NodeServices, never>, "run"> },
) =>
	({
		name: "select_work",
		label: "Select work",
		description:
			"Track a task across sessions and context compactions. Selects its persistent work folder and reads STATE.md.\n\nCodemode: `tools.select_work(args)` resolves to a string.",
		promptGuidelines: [`Current session: ${context.session.getSessionId()}`, ...workGuidelines],
		executionMode: "sequential",
		parameters: Selection,
		execute: (_id, input, signal) =>
			context.host.run(
				select(context, input).pipe(
					inOrder,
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

	const restore = (ctx?: Branch) =>
		host.run(
			Effect.suspend(() => {
				const selected = lastFolder(ctx?.sessionManager.getBranch() ?? []).pipe(
					Option.filter(validFolder(env["HOME"] ?? "")),
					Option.getOrElse(() => ""),
				);

				return publish(env, selected);
			}).pipe(inOrder, Effect.asVoid),
		);

	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));
	pi.on("session_shutdown", () => restore());
};
