import * as Effect from "effect/Effect";

import { stdoutOfBinary } from "#src/client/child-process/index.ts";
import type { Handlers } from "./dispatch.ts";

export type SessionStartServices = Effect.Services<ReturnType<typeof stdoutOfBinary>>;

export const sessionStart: Handlers<SessionStartServices>["SessionStart"] = ({ input, env, agentDir }) =>
	stdoutOfBinary({
		binary: `${agentDir}/bin/agy-prompt`,
		args: [],
		cwd: input.cwd,
		env,
		failed: (why) => why,
	}).pipe(
		Effect.map((systemMessage) => ({ injectSteps: [{ systemMessage: { systemMessage } }] })),
		Effect.orDie,
	);
