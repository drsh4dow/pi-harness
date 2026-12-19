import { afterAll, expect, test } from "bun:test";

import { type Api, type JsonObject, type Model, validateToolArguments } from "@earendil-works/pi-ai";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type BriefRow,
	body,
	callerOf,
	delegate,
	fixtures,
	handed,
	proxied,
	refused,
	runBriefRow,
	runtime,
	started,
} from "#src/features/owned-work/brief.fixture.ts";

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${fixtures}`.quiet())));

const choices =
	"a `provider/id` or an alias: `astra` (openai-codex/gpt-6.3-astra), `neon` (antigravity/gemini-4-neon), `opus` (ultra-a/claude-opus-5-5), `fable` (ultra-a/claude-fable-5-2)";

const Described = Schema.Struct({ description: Schema.String });

test("the model parameter names each alias with the exact model it runs", () =>
	runtime.runPromise(
		Effect.map(Schema.decodeUnknownEffect(Described)(delegate.parameters.properties.model), ({ description }) => {
			expect(Str.includes(choices)(description)).toBe(true);
		}),
	));

const astraOn = (provider: string): Model<Api> => ({ ...proxied, provider, id: "gpt-6.3-astra" });

const fileOf = (name: string) => ({ file: `${fixtures}/${name}.md`, text: body });

const plain = { name: "m", message: "m", model: "openai/gpt-6-luna" };

const briefRows: ReadonlyArray<BriefRow> = [
	{
		name: "a delegate cannot authorize fast mode when the user has not enabled it",
		call: { ...plain, fast: true },
		expect: refused("Fast mode requires the user's active /fast authorization."),
	},
	{
		name: "a worker starts under the name the caller gives, on the model it names, at Pi's default thinking",
		call: { ...plain, name: "retry cap" },
		expect: handed({ name: "retry cap" }),
	},
	{
		name: "a call that names no model, with no instructions file, is a tool error that lists the aliases",
		call: { name: "m", message: "m" },
		expect: refused(`name a model: ${choices}`),
	},
	{
		name: "a call that names no model, with an instructions file that names none, is a tool error",
		call: { name: "m", message: "m", instructionsFile: "../slow.md" },
		expect: refused(`name a model: ${choices}`),
	},
	{
		name: "a call's thinking level reaches the worker",
		call: { ...plain, thinking: "low" },
		expect: handed({ thinking: "low" }),
	},
	{
		name: "a model whose provider id holds a slash is found whole",
		call: { ...plain, model: "proxy/openai/gpt-6-luna" },
		expect: handed({ model: "proxy/openai/gpt-6-luna" }),
	},
	{
		name: "a routed pair overrides both profile defaults without dropping read-only tools",
		call: { ...plain, model: "fable", thinking: "high", instructionsFile: "../profiled.md" },
		expect: handed({
			model: "ultra-a/claude-fable-5-2",
			thinking: "high",
			readOnly: true,
			instructions: fileOf("profiled"),
		}),
	},
	{
		name: "the opus alias runs ultra-a/claude-opus-5-5",
		call: { ...plain, model: "opus" },
		expect: handed({ model: "ultra-a/claude-opus-5-5" }),
	},
	{
		name: "the astra alias runs openai-codex/gpt-6.3-astra",
		call: { ...plain, model: "astra" },
		expect: handed({ model: "openai-codex/gpt-6.3-astra" }),
	},
	{
		name: "an alias runs on the caller's provider when that provider serves the alias's model",
		call: { ...plain, model: "astra" },
		caller: {
			...callerOf(() => [astraOn("openai"), astraOn("openai-codex")]),
			model: astraOn("openai"),
		},
		expect: handed({ model: "openai/gpt-6.3-astra" }),
	},
	{
		name: "an alias runs on its own provider when the caller's provider lacks the alias's model",
		call: { ...plain, model: "opus" },
		caller: { model: proxied },
		expect: handed({ model: "ultra-a/claude-opus-5-5" }),
	},
	{
		name: "an instructions file is read at the call, relative to the working directory",
		call: { ...plain, instructionsFile: "../plain.md" },
		expect: handed({ instructions: fileOf("plain") }),
	},
	{
		name: "an instructions file under ~/ is read from the home folder",
		call: { ...plain, instructionsFile: "~/plain.md" },
		expect: handed({ instructions: fileOf("plain") }),
	},
	{
		name: "an instructions file's frontmatter picks the model, thinking level and read-only tools, and stays out of the instructions",
		call: { name: "m", message: "m", instructionsFile: "../profiled.md" },
		expect: handed({
			model: "ultra-a/claude-opus-5-5",
			thinking: "medium",
			readOnly: true,
			instructions: fileOf("profiled"),
		}),
	},
	{
		name: "the call's model wins over the instructions file's, and the file's thinking level and read-only tools still hold",
		call: { ...plain, model: "proxy/openai/gpt-6-luna", instructionsFile: "../profiled.md" },
		expect: handed({
			model: "proxy/openai/gpt-6-luna",
			thinking: "medium",
			readOnly: true,
			instructions: fileOf("profiled"),
		}),
	},
	{
		name: "the call's thinking level wins over the instructions file's",
		call: { name: "m", message: "m", instructionsFile: "../profiled.md", thinking: "high" },
		expect: handed({
			model: "ultra-a/claude-opus-5-5",
			thinking: "high",
			readOnly: true,
			instructions: fileOf("profiled"),
		}),
	},
	{
		name: "an instructions file that names only a thinking level runs the call's model at that level",
		call: { ...plain, instructionsFile: "../slow.md" },
		expect: handed({ thinking: "medium", instructions: fileOf("slow") }),
	},
	{
		name: "an instructions file may name a thinking level above high",
		call: { ...plain, instructionsFile: "../heated.md" },
		expect: handed({ thinking: "xhigh", instructions: fileOf("heated") }),
	},
	{
		name: "a worker with a cwd starts in that folder, relative to the caller's",
		call: { ...plain, cwd: ".." },
		expect: handed({ cwd: fixtures }),
	},
	{
		name: "a cwd through a symlink starts in the real folder, where the child's session says it ran",
		call: { ...plain, cwd: "link" },
		caller: { cwd: fixtures },
		expect: handed({ cwd: `${fixtures}/work` }),
	},
	{
		name: "a model the registry lacks is a tool error",
		call: { ...plain, model: "anthropic/nope" },
		expect: refused("model anthropic/nope is not in the model registry"),
	},
	{
		name: "an alias whose model the registry lacks is a tool error that names both, and runs no other family",
		call: { ...plain, model: "astra" },
		caller: callerOf(() => [proxied]),
		expect: refused("model openai-codex/gpt-6.3-astra, which the alias astra names, is not in the model registry"),
	},
	{
		name: "a name that is no alias and no provider/id is a tool error that lists the aliases",
		call: { ...plain, model: "scout" },
		expect: refused(`scout is not an alias: name ${choices}`),
	},
	{
		name: "a retired alias is a tool error that lists the aliases",
		call: { ...plain, model: "code" },
		expect: refused(`code is not an alias: name ${choices}`),
	},
	{
		name: "an instructions file that names a retired alias is a tool error",
		call: { name: "m", message: "m", instructionsFile: "../retired.md" },
		expect: refused(`lead is not an alias: name ${choices}`),
	},
	{
		name: "an instructions file that cannot be read is a tool error",
		call: { ...plain, instructionsFile: "missing.md" },
		expect: refused("cannot read instructionsFile missing.md: NotFound"),
	},
	{
		name: "a cwd that does not exist is a tool error",
		call: { ...plain, cwd: "nowhere" },
		expect: refused("cannot start in cwd nowhere: NotFound"),
	},
	{
		name: "a cwd that is a file is a tool error",
		call: { ...plain, cwd: "../plain.md" },
		expect: refused("cannot start in cwd ../plain.md: not a folder"),
	},
];

test.each(briefRows)("$name", (row) => runBriefRow(row));

const Refusal = Schema.Struct({ message: Schema.String });

const badFrontmatterRows = [
	{ name: "a misspelt key", file: "../misspelt.md", names: "read-only" },
	{ name: "a thinking level pi does not have", file: "../loud.md", names: "thinking" },
	{ name: "a legacy leaf role", file: "../leaf.md", names: "role" },
	{ name: "a worker role", file: "../worker.md", names: "role" },
	{ name: "a frontmatter block that never closes", file: "../unclosed.md", names: "frontmatter block" },
	{ name: "a frontmatter block below the first line", file: "../late.md", names: "frontmatter block" },
];

test.each(badFrontmatterRows)(
	"an instructions file with $name is a tool error that names it, and starts nothing",
	(row) =>
		runtime.runPromise(
			Effect.gen(function* () {
				const call = { ...plain, instructionsFile: row.file };

				const { isError, details } = yield* Effect.promise(() =>
					delegate.execute("call", call, undefined, undefined, callerOf()),
				);

				const { message } = yield* Schema.decodeUnknownEffect(Refusal)(details);

				expect({ isError, started: started.splice(0), names: Str.includes(row.names)(message) }).toEqual({
					isError: true,
					started: [],
					names: true,
				});
			}),
		),
);

const validated = (args: JsonObject) => () => {
	validateToolArguments(delegate, { type: "toolCall", id: "c", name: delegate.name, arguments: args });
};

test.each([
	{ field: "goal", value: "Cap the retries." },
	{ field: "state", value: "/state" },
	{ field: "role", value: "leaf" },
	{ field: "design", value: "yours" },
	{ field: "allowPublish", value: true },
	{ field: "reviews", value: "7" },
	{ field: "readOnly", value: false },
	{ field: "effort", value: "high" },
])("pi refuses a delegate call that still sends $field, which the worker brief no longer has", ({ field, value }) => {
	expect(validated({ ...plain, [field]: value })).toThrow(field);
	expect(validated(plain)).not.toThrow();
});

test("pi refuses a thinking level it does not have, and passes each one it has", () => {
	expect(validated({ ...plain, thinking: "loud" })).toThrow("thinking");

	for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"]) {
		expect(validated({ ...plain, thinking: level })).not.toThrow();
	}
});
