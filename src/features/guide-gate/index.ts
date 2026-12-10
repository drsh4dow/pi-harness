import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ToolCall } from "@earendil-works/pi-ai";
import type {
	ExtensionContext,
	ProjectedSessionEntry,
	SessionCompactEvent,
	SessionStartEvent,
	SlashCommandInfo,
	ToolCallEvent,
	ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { piHost } from "#src/client/pi/index.ts";
import { type GuideFile, type Index, guideFiles, inContext, loadGuides } from "#src/features/loaded/index.ts";
import { refuses } from "#src/features/orchestrator-guard/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { guidesFor } from "#src/features/prompt/index.ts";
import { type GuideEvent, callOf, delegateCallOf, firedBy, firedByDelegates, startedLeafGroup } from "./events.ts";
import { heldBack, reasonOf } from "./gate.ts";

export {
	type Call,
	callOf,
	type DelegateCall,
	delegateCallOf,
	editedPaths,
	firedBy,
	firedByDelegates,
	type GuideEvent,
	guideEvents,
	stringArg,
} from "./events.ts";

export { heldBack, reasonOf } from "./gate.ts";

export { listedIn } from "./listed.ts";

interface Sources {
	readonly index: Index;
	readonly fitting: ReadonlyArray<GuideFile>;
}

interface Gate {
	sources: Option.Option<Sources>;
	readonly blocked: Set<string>;
}

type Env = Readonly<Record<string, string | undefined>>;

interface Caller {
	readonly cwd: string;
	readonly sessionManager: Pick<
		ExtensionContext["sessionManager"],
		"buildSessionProjection" | "getSessionDir" | "getSessionId"
	>;
}

interface Host {
	readonly on: {
		(event: "session_start", handler: (event: SessionStartEvent) => Promise<void>): void;
		(event: "session_compact", handler: (event: SessionCompactEvent) => Promise<void>): void;
		(event: "session_tree", handler: () => void): void;
		(
			event: "tool_call",
			handler: (event: ToolCallEvent, ctx: Caller) => Promise<ToolCallEventResult | undefined>,
		): void;
	};
	readonly getCommands: () => ReadonlyArray<SlashCommandInfo>;
}

const delegatesIn = (message: AgentMessage): ReadonlyArray<ToolCall> =>
	message.role === "assistant"
		? Arr.filter(message.content, (part): part is ToolCall => part.type === "toolCall" && part.name === "delegate")
		: [];

const delegateCallsIn = (entries: ReadonlyArray<ProjectedSessionEntry>) =>
	Arr.flatMap(entries, (entry) => Arr.flatMap(entry.messages, delegatesIn));

const swarmFiredBy = (entries: ReadonlyArray<ProjectedSessionEntry>, event: ToolCallEvent) => {
	const current = delegateCallOf(event.input);
	const calls = delegateCallsIn(entries);

	const at = Option.getOrElse(
		Arr.findFirstIndex(calls, ({ id }) => id === event.toolCallId),
		() => calls.length,
	);

	const before = Arr.map(Arr.take(calls, at), ({ arguments: args }) => delegateCallOf(args));

	return Option.match(startedLeafGroup(current), {
		onNone: (): ReadonlyArray<GuideEvent> => [],
		onSome: (group) => firedByDelegates(Arr.filter([...before, current], (each) => each.group === group)),
	});
};

const decide = Effect.fn("decide")(function* ({
	gate,
	env,
	event,
	ctx,
}: {
	readonly gate: Gate;
	readonly env: Env;
	readonly event: ToolCallEvent;
	readonly ctx: Caller;
}) {
	if (Option.isNone(gate.sources)) {
		return Option.none<ToolCallEventResult>();
	}

	const { index, fitting } = gate.sources.value;
	const { entries } = ctx.sessionManager.buildSessionProjection();
	const swarm = event.toolName === "delegate" ? swarmFiredBy(entries, event) : [];
	const fired = [...firedBy(callOf({ tool: event.toolName, args: event.input })), ...swarm];

	if (!Arr.some(fired, ({ blocks }) => blocks)) {
		return Option.none<ToolCallEventResult>();
	}

	const loaded = inContext({ index, entries });

	const held = heldBack({
		fired,
		fitting,
		inContext: new Set(Arr.map(loaded, ({ name }) => name)),
		blocked: gate.blocked,
	});

	if (Option.isNone(held) || (yield* refuses({ env, event, ctx }))) {
		return Option.none<ToolCallEventResult>();
	}

	for (const { name } of held.value.events) {
		gate.blocked.add(name);
	}

	return Option.some<ToolCallEventResult>({ block: true, reason: reasonOf(held.value) });
});

export const guideGate = (env: Env) => (pi: Host) => {
	const gate: Gate = { sources: Option.none(), blocked: new Set() };
	const host = piHost(NodeServices.layer);

	const reload = () => {
		gate.blocked.clear();

		const load = Effect.gen(function* () {
			const files = yield* guideFiles(pi.getCommands());

			const index = yield* loadGuides(files);
			const { role } = yield* selfFromEnv(env);
			const fitting = yield* guidesFor({ role, guides: files });

			gate.sources = Option.some({ index, fitting });
		});

		return host.run(Effect.ignore(load, { log: "Warn" }));
	};

	pi.on("session_start", reload);
	pi.on("session_compact", reload);
	pi.on("session_tree", () => {
		gate.blocked.clear();
	});
	pi.on("tool_call", (event, ctx) => host.run(Effect.map(decide({ gate, env, event, ctx }), Option.getOrUndefined)));
};
