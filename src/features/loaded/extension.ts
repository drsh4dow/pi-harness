import {
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	type SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { piHost } from "#src/client/pi/index.ts";
import { labelTerminal, ownTerminal } from "#src/client/terminals/index.ts";
import { type GuideKind, type Index, inContext } from "./context.ts";
import { type GuideFile, guideFilesIn, loadGuides } from "./guides.ts";
import { ContextLabel, labelKey } from "./label.ts";

const encodeLabel = Schema.encodeEffect(Schema.fromJsonString(ContextLabel));

const skillPrefix = "skill:";

const skillFiles = (commands: ReadonlyArray<SlashCommandInfo>) =>
	Arr.map(
		Arr.filter(commands, (command) => command.source === "skill"),
		(command): GuideFile => ({
			kind: "skill",
			name: Str.startsWith(skillPrefix)(command.name) ? Str.slice(skillPrefix.length)(command.name) : command.name,
			path: command.sourceInfo.path,
		}),
	);

const countOf = (index: Index, kind: GuideKind) => Arr.length(Arr.filter(index.guides, (guide) => guide.kind === kind));

const labelOf = (index: Index, ctx: ExtensionContext): ContextLabel => ({
	loaded: inContext({ index, entries: ctx.sessionManager.buildSessionProjection().entries }),
	available: {
		skill: countOf(index, "skill"),
		principle: countOf(index, "principle"),
		playbook: countOf(index, "playbook"),
	},
});

interface Publisher {
	index: Option.Option<Index>;
	published: string;
}

export const guideFiles = Effect.fn("guideFiles")(function* (commands: ReadonlyArray<SlashCommandInfo>) {
	const principles = yield* guideFilesIn("principle", `${getAgentDir()}/principles`);
	const playbooks = yield* guideFilesIn("playbook", `${getAgentDir()}/playbooks`);

	return [...skillFiles(commands), ...principles, ...playbooks];
});

const load = Effect.fn("load")(function* (publisher: Publisher, commands: ReadonlyArray<SlashCommandInfo>) {
	const files = yield* guideFiles(commands);
	const index = yield* loadGuides(files);

	publisher.index = Option.some(index);
});

const refresh = Effect.fn("refresh")(function* (publisher: Publisher, ctx: ExtensionContext) {
	const terminal = yield* ownTerminal;

	if (Option.isNone(terminal) || Option.isNone(publisher.index)) {
		return;
	}

	const text = yield* encodeLabel(labelOf(publisher.index.value, ctx));

	if (text !== publisher.published) {
		yield* labelTerminal({ terminal: terminal.value, labels: { [labelKey]: text } });
		publisher.published = text;
	}
});

const clear = Effect.fn("clear")(function* (publisher: Publisher) {
	const terminal = yield* ownTerminal;

	if (Option.isSome(terminal) && publisher.published !== "") {
		yield* labelTerminal({ terminal: terminal.value, labels: { [labelKey]: "" } });
		publisher.published = "";
	}
});

export const loaded = (pi: Pick<ExtensionAPI, "on" | "getCommands">) => {
	const publisher: Publisher = { index: Option.none(), published: "" };
	const host = piHost(NodeServices.layer);

	const run = <Failure>(effect: Effect.Effect<void, Failure, NodeServices.NodeServices>) =>
		host.run(Effect.ignore(effect, { log: "Warn" }));

	const reload = (ctx: ExtensionContext) => {
		const loadThenRefresh = Effect.andThen(load(publisher, pi.getCommands()), refresh(publisher, ctx));

		return run(loadThenRefresh);
	};

	pi.on("session_start", (_event, ctx) => reload(ctx));
	pi.on("turn_end", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("agent_end", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("session_tree", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("session_compact", (_event, ctx) => reload(ctx));
	pi.on("session_shutdown", () => run(clear(publisher)));
};
