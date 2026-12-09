import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { PiSessions, piSessionsLayer } from "#src/client/pi/index.ts";

const [command = "", dir = "", source = ""] = process.argv.slice(2);
const session = { id: "00000000-0000-7000-8000-000000000001", cwd: dir, dir };

const answer = Effect.flatMap(PiSessions, (sessions) => sessions.readAnswer(session));

const branch = Effect.flatMap(PiSessions, (sessions) =>
	sessions.branch({
		source,
		dir,
		leaf: "ans00002",
		note: Option.some({ customType: "owned-work", content: "delegate-3 kept running in the source." }),
	}),
);

const program: Effect.Effect<unknown, unknown, PiSessions> = command === "answer" ? answer : branch;

console.log(
	JSON.stringify(
		await Effect.runPromise(program.pipe(Effect.provide(Layer.provide(piSessionsLayer, NodeServices.layer)))),
	),
);
