import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { hostOf } from "#src/client/agy/index.ts";
import { passthrough } from "#src/client/child-process/index.ts";
import { verdictsFolder } from "#src/client/github/index.ts";
import { publishAllowed, publishRefusal } from "#src/features/publish/gate/index.ts";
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

		if (!publishAllowed(env) && publishesPr(ghArgs)) {
			return yield* refused(publishRefusal);
		}

		const request = mergeRequestOf(ghArgs);

		if (Option.isNone(request)) {
			return yield* runReal(ghArgs);
		}

		const home = yield* Config.String("HOME");
		const authorization = yield* gate({ root: verdictsFolder(home), host: hostOf(env) })(request.value);

		return yield* Authorization.$match(authorization, {
			Allow: ({ headPinArgs }) => runReal([...ghArgs, ...headPinArgs]),
			Refuse: ({ why }) => refused(why),
		});
	});
