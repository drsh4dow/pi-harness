import type { ExtensionContext, ToolCallEvent, ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { piHost, readStagedBrief } from "#src/client/pi/index.ts";
import { type Role, selfFromEnv } from "#src/features/owned-work/index.ts";
import { type ToolUse, publishes } from "./publish.ts";

export { publishes } from "./publish.ts";

type Env = Readonly<Record<string, string | undefined>>;

interface Caller {
	readonly cwd: string;
	readonly sessionManager: Pick<ExtensionContext["sessionManager"], "getSessionDir" | "getSessionId">;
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
	readonly sessionFolder: string;
}) {
	const path = yield* Path.Path;
	const target = yield* targetOf({ typed: edit.path, cwd, home });
	const own = [`${home}/.local/state/pi-agent`, sessionFolder];

	return Arr.some(Arr.filter(own, Str.isNonEmpty), (folder) => {
		const resolved = path.resolve(folder);

		return target === resolved || Str.startsWith(`${resolved}/`)(target);
	});
});

export const refusalOf = ({ tool, path }: Edit) =>
	`The harness refused this ${tool} of ${path}. A root or an owner edits only its own state: ~/.local/state/pi-agent/ and its session folder. Any other edit is hands-on work for a leaf. Hand it over with the \`delegate\` tool, role leaf, in a brief that names the file and the change, then judge its result.`;

export const publishRefusal =
	"The harness refused this command. Your brief does not allow committing or publishing, so you run no `git commit`, `git push`, `gh pr create` or `gh pr merge`. Name the needed action in your answer instead, and your parent takes it.";

const allowsPublish = ({ sessionManager }: Caller) =>
	readStagedBrief({ dir: sessionManager.getSessionDir(), id: sessionManager.getSessionId() }).pipe(
		Effect.map((staged) => staged.role === "leaf" && staged.allowPublish === true),
		Effect.orElseSucceed(() => false),
	);

export const editRefusal = Effect.fn("editRefusal")(function* ({
	call,
	cwd,
	home,
	sessionFolder,
}: {
	readonly call: ToolUse;
	readonly cwd: string;
	readonly home: string | undefined;
	readonly sessionFolder: string;
}) {
	const edit = editOf(call);

	if (Option.isNone(edit)) {
		return Option.none<string>();
	}

	const own =
		home !== undefined &&
		(yield* Effect.orElseSucceed(isOwnState({ edit: edit.value, cwd, home, sessionFolder }), () => false));

	return own ? Option.none<string>() : Option.some(refusalOf(edit.value));
});

const refusal = Effect.fn("refusal")(function* ({
	role,
	env,
	ctx,
	call,
}: {
	readonly role: Role;
	readonly env: Env;
	readonly ctx: Caller;
	readonly call: ToolUse;
}) {
	if (role === "leaf") {
		return publishes(call) && !(yield* allowsPublish(ctx)) ? Option.some(publishRefusal) : Option.none();
	}

	return yield* editRefusal({
		call,
		cwd: ctx.cwd,
		home: env["HOME"],
		sessionFolder: ctx.sessionManager.getSessionDir(),
	});
});

interface Guarded {
	readonly env: Env;
	readonly event: ToolCallEvent;
	readonly ctx: Caller;
}

const decide = Effect.fn("decide")(function* ({ env, event, ctx }: Guarded) {
	const { role } = yield* selfFromEnv(env);
	const reason = yield* refusal({ role, env, ctx, call: event });

	return Option.map(reason, (why): ToolCallEventResult => ({ block: true, reason: why }));
});

const verdict = (guarded: Guarded) =>
	decide(guarded).pipe(
		Effect.catchCause((cause) =>
			Effect.as(
				Effect.logWarning("the orchestrator guard failed and let the call through", cause),
				Option.none<ToolCallEventResult>(),
			),
		),
	);

export const refuses = (guarded: Guarded) => Effect.map(verdict(guarded), Option.isSome);

export const orchestratorGuard =
	(env: Env) =>
	(pi: {
		readonly on: (
			event: "tool_call",
			handler: (event: ToolCallEvent, ctx: Caller) => Promise<ToolCallEventResult | undefined>,
		) => void;
	}) => {
		const host = piHost(NodeServices.layer);

		pi.on("tool_call", (event, ctx) => host.run(Effect.map(verdict({ env, event, ctx }), Option.getOrUndefined)));
	};
