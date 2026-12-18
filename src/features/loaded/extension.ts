import type { ExtensionAPI, ExtensionContext, SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { agyProvider } from "#src/client/agy/index.ts";
import { agentDir, piHost } from "#src/client/pi/index.ts";
import { labelTerminal, ownTerminal } from "#src/client/terminals/index.ts";
import { type Index, inContext } from "./context.ts";
import { loadGuideIndex } from "./guides.ts";
import { type ContextLabel, contextLabelOf, labelKey, labelText, publishContext } from "./label.ts";

const skillPrefix = "skill:";

const skillFiles = (commands: ReadonlyArray<SlashCommandInfo>) =>
	Arr.map(
		Arr.filter(commands, (command) => command.source === "skill"),
		(command) => ({
			name: Str.startsWith(skillPrefix)(command.name) ? Str.slice(skillPrefix.length)(command.name) : command.name,
			path: command.sourceInfo.path,
		}),
	);

const labelOf = (index: Index, ctx: ExtensionContext): ContextLabel =>
	contextLabelOf({
		index,
		loaded: inContext({ index, entries: ctx.sessionManager.buildSessionProjection().entries }),
	});

interface Publisher {
	readonly pi: Pick<ExtensionAPI, "getCommands">;
	index: Index | undefined;
	published: string;
}

const refresh = Effect.fn("refresh")(function* (publisher: Publisher, ctx: ExtensionContext) {
	if (ctx.model?.provider === agyProvider) {
		publisher.published = "";

		return;
	}

	const terminal = yield* ownTerminal;

	if (Option.isNone(terminal)) {
		return;
	}

	publisher.index ??= yield* loadGuideIndex({ agentDir: agentDir(), skills: skillFiles(publisher.pi.getCommands()) });

	const label = labelOf(publisher.index, ctx);
	const text = yield* labelText(label);

	if (text !== publisher.published) {
		yield* publishContext(label);
		publisher.published = text;
	}
});

const clear = Effect.fn("clear")(function* (publisher: Publisher, ctx: ExtensionContext) {
	const terminal = yield* ownTerminal;

	if (Option.isSome(terminal) && (publisher.published !== "" || ctx.model?.provider === agyProvider)) {
		yield* labelTerminal({ terminal: terminal.value, labels: { [labelKey]: "" } });
		publisher.published = "";
	}
});

export const loaded = (pi: Pick<ExtensionAPI, "on" | "getCommands">) => {
	const publisher: Publisher = { pi, index: undefined, published: "" };
	const host = piHost(NodeServices.layer);

	const run = <Failure>(effect: Effect.Effect<void, Failure, NodeServices.NodeServices>) =>
		host.run(Effect.ignore(effect, { log: "Warn" }));

	const reload = (ctx: ExtensionContext) => {
		publisher.index = undefined;

		return run(refresh(publisher, ctx));
	};

	pi.on("session_start", (_event, ctx) => reload(ctx));
	pi.on("turn_end", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("agent_end", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("session_tree", (_event, ctx) => run(refresh(publisher, ctx)));
	pi.on("session_compact", (_event, ctx) => reload(ctx));
	pi.on("session_shutdown", (_event, ctx) => run(clear(publisher, ctx)));
};
