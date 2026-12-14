import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { passthrough } from "#src/client/child-process/index.ts";
import { type ConfirmMergeTarget, PI_OWNED_WORK_SOCK, confirmMerge } from "#src/client/control-socket/index.ts";
import { publishActorOf, publishRefusal } from "#src/features/publish/gate/index.ts";
import { Authorization, gate } from "./gate.ts";
import { mergeRequestOf, publishesPr } from "./merge-request.ts";

const refused = (why: string) => Effect.as(Console.error(why), 1);

export const mergeGateCli = ({
	args,
	env,
}: {
	readonly args: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string | undefined>>;
}) =>
	Effect.gen(function* () {
		const [real = "gh", ...ghArgs] = args;
		const runReal = (argv: ReadonlyArray<string>) => passthrough({ binary: real, args: argv });
		const actor = publishActorOf(env);

		if (actor === "worker") {
			return yield* publishesPr(ghArgs) ? refused(publishRefusal) : runReal(ghArgs);
		}

		const request = mergeRequestOf(ghArgs);

		if (Option.isNone(request)) {
			return yield* runReal(ghArgs);
		}

		const path = env[PI_OWNED_WORK_SOCK] ?? "";
		const confirm = (target: ConfirmMergeTarget) => confirmMerge({ path, target });

		const authorization = yield* gate({ actor, confirm })(request.value);

		return yield* Authorization.$match(authorization, {
			Allow: ({ args: dispatched }) => runReal(dispatched),
			Refuse: ({ why }) => refused(why),
		});
	});
