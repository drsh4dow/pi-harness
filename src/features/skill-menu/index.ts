import type {
	AutocompleteProviderFactory,
	ExtensionAPI,
	ExtensionContext,
	SessionStartEvent,
	SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type PiHost, agentFileText, piHost } from "#src/client/pi/index.ts";
import { parseFrontmatter } from "#src/primitives/frontmatter.ts";

type AutocompleteProvider = Parameters<AutocompleteProviderFactory>[0];

const Frontmatter = Schema.Struct({ "user-invocable": Schema.optional(Schema.Boolean) });

const frontmatterOf = Option.liftThrowable((skillFile: string) => parseFrontmatter(skillFile).frontmatter);

export const hidesFromMenu = (skillFile: string) =>
	frontmatterOf(skillFile).pipe(
		Option.flatMap(Schema.decodeUnknownOption(Frontmatter)),
		Option.exists((fields) => fields["user-invocable"] === false),
	);

const hiddenCommands = Effect.fn("hiddenCommands")(function* (commands: ReadonlyArray<SlashCommandInfo>) {
	const skills = Arr.filter(commands, (command) => command.source === "skill");

	const hidden = yield* Effect.forEach(
		skills,
		(command) =>
			agentFileText(command.sourceInfo.path).pipe(
				Effect.map((text) => (hidesFromMenu(text) ? [command.name] : [])),
				Effect.orElseSucceed(() => []),
			),
		{ concurrency: "unbounded" },
	);

	return new Set(Arr.flatten(hidden));
});

const isSkillCommand = Str.startsWith("skill:");

export const withoutHiddenSkills =
	({
		host,
		commands,
	}: {
		readonly host: PiHost<NodeServices.NodeServices, never>;
		readonly commands: () => ReadonlyArray<SlashCommandInfo>;
	}) =>
	(current: AutocompleteProvider): AutocompleteProvider => ({
		getSuggestions: (lines, cursorLine, cursorCol, options) =>
			host.run(
				Effect.gen(function* () {
					const suggestions = yield* Effect.promise(() =>
						current.getSuggestions(lines, cursorLine, cursorCol, options),
					);

					if (suggestions === null || !Arr.some(suggestions.items, (item) => isSkillCommand(item.value))) {
						return suggestions;
					}

					const names = yield* hiddenCommands(commands());

					return { ...suggestions, items: Arr.filter(suggestions.items, (item) => !names.has(item.value)) };
				}),
			),
		applyCompletion: (lines, cursorLine, cursorCol, item, prefix) =>
			current.applyCompletion(lines, cursorLine, cursorCol, item, prefix),
		shouldTriggerFileCompletion: (lines, cursorLine, cursorCol) =>
			current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true,
	});

interface Session {
	readonly hasUI: boolean;
	readonly ui: Pick<ExtensionContext["ui"], "addAutocompleteProvider">;
}

export const skillMenu = (
	pi: Pick<ExtensionAPI, "getCommands"> & {
		readonly on: (event: "session_start", handler: (event: SessionStartEvent, ctx: Session) => void) => void;
	},
) => {
	const host = piHost(NodeServices.layer);

	pi.on("session_start", (_event, ctx) => {
		if (ctx.hasUI) {
			ctx.ui.addAutocompleteProvider(withoutHiddenSkills({ host, commands: () => pi.getCommands() }));
		}
	});
};
