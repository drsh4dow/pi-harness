import type { ExtensionContext, ToolCallEvent, ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Host } from "#src/client/agy/index.ts";
import { type StagedBrief, piHost, readStagedBrief } from "#src/client/pi/index.ts";
import { type Role, selfFromEnv } from "#src/features/owned-work/index.ts";
import { type ToolUse, publishes } from "./publish.ts";

type Env = Readonly<Record<string, string | undefined>>;

interface Caller {
	readonly cwd: string;
	readonly sessionManager: Pick<ExtensionContext["sessionManager"], "getSessionDir" | "getSessionId">;
}

export interface Session<Failure = never, Services = never> {
	readonly host: Host;
	readonly role: Role;
	readonly cwd: string;
	readonly home: Option.Option<string>;
	readonly sessionFolder: Option.Option<string>;
	readonly brief: Effect.Effect<StagedBrief, Failure, Services>;
}

interface Edit {
	readonly tool: "edit" | "write";
	readonly path: string;
}

const unicodeSpaces = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu;

const pathOf = Schema.decodeUnknownOption(Schema.Struct({ path: Schema.String }));

const editOf = ({ toolName, input }: ToolUse): Option.Option<Edit> =>
	toolName === "edit" || toolName === "write"
		? Option.map(pathOf(input), ({ path }) => ({ tool: toolName, path }))
		: Option.none();

const targetOf = Effect.fn("targetOf")(function* ({
	typed,
	cwd,
	home,
}: {
	readonly typed: string;
	readonly cwd: string;
	readonly home: string;
}) {
	const path = yield* Path.Path;
	const input = Str.replace(/^@/u, "")(Str.replaceAll(unicodeSpaces, " ")(typed));

	if (Str.startsWith("file://")(input)) {
		const url = yield* Effect.try({ try: () => new URL(input), catch: () => "not a URL" });

		return yield* path.fromFileUrl(url);
	}

	if (input === "~" || Str.startsWith("~/")(input)) {
		return path.resolve(home, Str.slice(2)(input));
	}

	return path.resolve(cwd, input);
});

const isOwnState = Effect.fn("isOwnState")(function* ({
	edit,
	cwd,
	home,
	sessionFolder,
}: {
	readonly edit: Edit;
	readonly cwd: string;
	readonly home: string;
	readonly sessionFolder: Option.Option<string>;
}) {
	const path = yield* Path.Path;
	const target = yield* targetOf({ typed: edit.path, cwd, home });
	const own = [`${home}/.local/state/pi-agent`, ...Option.toArray(sessionFolder), "/tmp"];

	return Arr.some(Arr.filter(own, Str.isNonEmpty), (folder) => {
		const resolved = path.resolve(folder);

		return target === resolved || Str.startsWith(`${resolved}/`)(target);
	});
});

const handOver: Readonly<Record<Host, string>> = {
	pi: "Hand it over with the `delegate` tool, role leaf, in a brief that names the file and the change, then judge its result.",
	agy: 'Hand it over to a leaf: write a brief that names the file and the change, start ow-spawn with `--role leaf` through `hc run --bg`, wait with `hc wait --children all`, read its result with `hc read <name> | grep "^ow-spawn:"`, then judge it.',
	"agy-in-pi":
		"Hand it over to a leaf: write a brief that names the file and the change, start it with `ow delegate --role leaf`, end your turn, then judge its result when pi wakes you with it.",
};

export const refusalOf = ({ tool, path, host }: Edit & { readonly host: Host }) =>
	`The harness refused this ${tool} of ${path}. A root or an owner edits only its own state: ~/.local/state/pi-agent/, its session folder and /tmp. Any other edit is hands-on work for a leaf. ${handOver[host]}`;

export const publishRefusal =
	"The harness refused this command. Your brief does not allow committing or publishing, so you run no `git commit`, `git push`, `gh pr create` or `gh pr merge`. Name the needed action in your answer instead, and your parent takes it.";

const allowsPublish = <Failure, Services>(brief: Session<Failure, Services>["brief"]) =>
	brief.pipe(
		Effect.map((staged) => staged.role === "leaf" && staged.allowPublish === true),
		Effect.orElseSucceed(() => false),
	);

export const refusal = Effect.fn("refusal")(function* <Failure, Services>({
	session,
	call,
}: {
	readonly session: Session<Failure, Services>;
	readonly call: ToolUse;
}) {
	if (session.role === "leaf") {
		return publishes(call) && !(yield* allowsPublish(session.brief)) ? Option.some(publishRefusal) : Option.none();
	}

	const edit = editOf(call);

	if (Option.isNone(edit)) {
		return Option.none();
	}

	const own =
		Option.isSome(session.home) &&
		(yield* Effect.orElseSucceed(
			isOwnState({
				edit: edit.value,
				cwd: session.cwd,
				home: session.home.value,
				sessionFolder: session.sessionFolder,
			}),
			() => false,
		));

	return own ? Option.none() : Option.some(refusalOf({ ...edit.value, host: session.host }));
});

const decide = Effect.fn("decide")(function* ({
	env,
	event,
	ctx,
}: {
	readonly env: Env;
	readonly event: ToolCallEvent;
	readonly ctx: Caller;
}) {
	const { role } = yield* selfFromEnv(env);
	const { cwd, sessionManager } = ctx;

	const reason = yield* refusal({
		session: {
			host: "pi",
			role,
			cwd,
			home: Option.fromNullishOr(env["HOME"]),
			sessionFolder: Option.some(sessionManager.getSessionDir()),
			brief: readStagedBrief({ dir: sessionManager.getSessionDir(), id: sessionManager.getSessionId() }),
		},
		call: event,
	});

	return Option.map(reason, (why): ToolCallEventResult => ({ block: true, reason: why }));
});

export const orchestratorGuard =
	(env: Env) =>
	(pi: {
		readonly on: (
			event: "tool_call",
			handler: (event: ToolCallEvent, ctx: Caller) => Promise<ToolCallEventResult | undefined>,
		) => void;
	}) => {
		const host = piHost(NodeServices.layer);

		pi.on("tool_call", (event, ctx) =>
			host.run(
				decide({ env, event, ctx }).pipe(
					Effect.catchCause((cause) =>
						Effect.as(
							Effect.logWarning("the orchestrator guard failed and let the call through", cause),
							Option.none<ToolCallEventResult>(),
						),
					),
					Effect.map(Option.getOrUndefined),
				),
			),
		);
	};
