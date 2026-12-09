import { mkdirSync, writeFileSync } from "node:fs";

import type { AutocompleteProviderFactory, SlashCommandInfo } from "@earendil-works/pi-coding-agent";

import { hidesFromMenu, skillMenu } from "#src/features/skill-menu/index.ts";

type AutocompleteProvider = Parameters<AutocompleteProviderFactory>[0];

const scratch = `${process.env["TMPDIR"] ?? ""}/skill-menu`;

mkdirSync(scratch, { recursive: true });

const skillFile = (frontmatter: string) => `---\nname: x\ndescription: Does x.\n${frontmatter}---\n\nBody.\n`;

const hideCases: ReadonlyArray<readonly [string, string]> = [
	["user-invocable: false", skillFile("user-invocable: false\n")],
	["user-invocable: true", skillFile("user-invocable: true\n")],
	["key absent", skillFile("")],
	['quoted "false"', skillFile('user-invocable: "false"\n')],
	["unparseable frontmatter", "---\nname: [x\n---\nBody.\n"],
];

for (const [name, text] of hideCases) {
	console.log(JSON.stringify({ case: `hidesFromMenu ${name}`, hides: hidesFromMenu(text) }));
}

const command = (name: string, path: string): SlashCommandInfo => ({
	name: `skill:${name}`,
	source: "skill",
	sourceInfo: { path, source: "local", scope: "user", origin: "top-level" },
});

const fixedProvider = (values: ReadonlyArray<string>): AutocompleteProvider => ({
	getSuggestions: () => Promise.resolve({ prefix: "/", items: values.map((value) => ({ value, label: value })) }),
	applyCompletion: (lines, cursorLine, cursorCol) => ({ lines, cursorLine, cursorCol }),
});

const startSession = (commands: ReadonlyArray<SlashCommandInfo>, hasUI: boolean) => {
	const factories: Array<AutocompleteProviderFactory> = [];
	const ctx = {
		hasUI,
		ui: {
			addAutocompleteProvider: (factory: AutocompleteProviderFactory) => {
				factories.push(factory);
			},
		},
	};

	skillMenu({
		getCommands: () => [...commands],
		on: (_event, handler) => {
			handler({ type: "session_start", reason: "startup" }, ctx);
		},
	});

	return factories;
};

const suggest = async (factory: AutocompleteProviderFactory | undefined, values: ReadonlyArray<string>) => {
	const suggestions = await factory?.(fixedProvider(values)).getSuggestions(["/"], 0, 1, {
		signal: new AbortController().signal,
	});

	return suggestions?.items.map((item) => item.value) ?? null;
};

writeFileSync(`${scratch}/hidden.md`, skillFile("user-invocable: false\n"));
writeFileSync(`${scratch}/shown.md`, skillFile(""));

const [menu] = startSession(
	[
		command("hidden", `${scratch}/hidden.md`),
		command("shown", `${scratch}/shown.md`),
		command("unreadable", `${scratch}/missing.md`),
	],
	true,
);

console.log(
	JSON.stringify({
		case: "menu over hidden, shown and missing skills",
		shown: await suggest(menu, ["model", "skill:hidden", "skill:shown", "skill:unreadable"]),
	}),
);

const edited = `${scratch}/edited.md`;

writeFileSync(edited, skillFile("user-invocable: false\n"));

const [live] = startSession([command("edited", edited)], true);

console.log(JSON.stringify({ case: "live reread before edit", shown: await suggest(live, ["skill:edited"]) }));

writeFileSync(edited, skillFile(""));

console.log(JSON.stringify({ case: "live reread after edit", shown: await suggest(live, ["skill:edited"]) }));

console.log(
	JSON.stringify({ case: "hasUI false", providersAdded: startSession([command("hidden", edited)], false).length }),
);
