import {
	type ExtensionContext,
	isToolCallEventType,
	type ToolCallEvent,
	type ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { piHost, readStagedBrief } from "#src/client/pi/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { publishes } from "./publish.ts";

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

const editOf = (event: ToolCallEvent): Option.Option<Edit> =>
	isToolCallEventType("edit", event) || isToolCallEventType("write", event)
		? Option.some({ tool: event.toolName, path: event.input.path })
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
	ctx,
	home,
}: {
	readonly edit: Edit;
	readonly ctx: Caller;
	readonly home: string;
}) {
	const path = yield* Path.Path;
	const target = yield* targetOf({ typed: edit.path, cwd: ctx.cwd, home });
	const own = [`${home}/.local/state/pi-agent`, ctx.sessionManager.getSessionDir(), "/tmp"];

	return Arr.some(Arr.filter(own, Str.isNonEmpty), (folder) => {
		const resolved = path.resolve(folder);

		return target === resolved || Str.startsWith(`${resolved}/`)(target);
	});
});

export const refusalOf = ({ tool, path }: Edit) =>
	`The harness refused this ${tool} of ${path}. A root or an owner edits only its own state: ~/.local/state/pi-agent/, its session folder and /tmp. Any other edit is hands-on work for a leaf. Hand it over with the \`delegate\` tool, role leaf, in a brief that names the file and the change, then judge its result.`;

export const publishRefusal =
	"The harness refused this command. Your brief does not allow committing or publishing, so you run no `git commit`, `git push`, `gh pr create` or `gh pr merge`. Name the needed action in your answer instead, and your parent takes it.";

const allowsPublish = ({ sessionManager }: Caller) =>
	readStagedBrief({ dir: sessionManager.getSessionDir(), id: sessionManager.getSessionId() }).pipe(
		Effect.map((brief) => brief.role === "leaf" && brief.allowPublish === true),
		Effect.orElseSucceed(() => false),
	);

const leafDecision = Effect.fn("leafDecision")(function* (event: ToolCallEvent, ctx: Caller) {
	return publishes(event) && !(yield* allowsPublish(ctx))
		? Option.some<ToolCallEventResult>({ block: true, reason: publishRefusal })
		: Option.none();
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

	if (role === "leaf") {
		return yield* leafDecision(event, ctx);
	}

	const edit = editOf(event);
	const home = env["HOME"];

	if (Option.isNone(edit)) {
		return Option.none();
	}

	const own =
		home !== undefined && (yield* Effect.orElseSucceed(isOwnState({ edit: edit.value, ctx, home }), () => false));

	return own ? Option.none() : Option.some<ToolCallEventResult>({ block: true, reason: refusalOf(edit.value) });
});

export const orchestratorGuard = (env: Env) => {
	const host = piHost(NodeServices.layer);

	return (event: ToolCallEvent, ctx: Caller): Promise<ToolCallEventResult | undefined> =>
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
		);
};
