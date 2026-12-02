import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ToolCall } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
	ProjectedSessionEntry,
	ToolCallEvent,
	ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { piHost } from "#src/client/pi/index.ts";
import { guideFiles, type Index, inContext, loadGuides } from "#src/features/loaded/index.ts";
import { callOf, delegateCallOf, firedBy, firedByDelegates, type GuideEvent, startedLeafGroup } from "./events.ts";
import { heldBack, reasonOf } from "./gate.ts";
import { listedIn } from "./listed.ts";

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

export { listedIn } from "./listed.ts";

interface Gate {
	index: Option.Option<Index>;
	readonly blocked: Set<string>;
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

const pathIn = (index: Index) => (name: string) =>
	Option.map(
		Arr.findFirst(index.guides, (guide) => guide.name === name),
		({ path }) => path,
	);

const decide = (gate: Gate, event: ToolCallEvent, ctx: ExtensionContext): Option.Option<ToolCallEventResult> => {
	if (Option.isNone(gate.index)) {
		return Option.none();
	}

	const { value: index } = gate.index;
	const { entries } = ctx.sessionManager.buildSessionProjection();
	const swarm = event.toolName === "delegate" ? swarmFiredBy(entries, event) : [];
	const fired = [...firedBy(callOf({ tool: event.toolName, args: event.input })), ...swarm];

	if (!Arr.some(fired, ({ blocks }) => blocks)) {
		return Option.none();
	}

	const loaded = inContext({ index, entries });

	const held = heldBack({
		fired,
		listed: listedIn(ctx.getSystemPrompt()),
		inContext: new Set(Arr.map(loaded, ({ name }) => name)),
		blocked: gate.blocked,
	});

	return Option.map(held, (found) => {
		for (const { name } of found.events) {
			gate.blocked.add(name);
		}

		return { block: true, reason: reasonOf({ held: found, pathOf: pathIn(index) }) };
	});
};

export const guideGate = (pi: Pick<ExtensionAPI, "on" | "getCommands">) => {
	const gate: Gate = { index: Option.none(), blocked: new Set() };
	const host = piHost(NodeServices.layer);

	const reload = () => {
		gate.blocked.clear();

		const load = Effect.gen(function* () {
			const files = yield* guideFiles(pi.getCommands());

			const index = yield* loadGuides(files);

			gate.index = Option.some(index);
		});

		return host.run(Effect.ignore(load, { log: "Warn" }));
	};

	pi.on("session_start", reload);
	pi.on("session_compact", reload);
	pi.on("session_tree", () => {
		gate.blocked.clear();
	});
	pi.on("tool_call", (event, ctx) => Option.getOrUndefined(decide(gate, event, ctx)));
};
