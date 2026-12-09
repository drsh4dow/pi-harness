import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { globalRuleTextMessage, settingsNotObjectMessage, syncPlugin } from "#src/client/agy/index.ts";

const [binDir = ""] = process.argv.slice(2);
const home = process.env["HOME"] ?? "";

const program = syncPlugin({ binDir, home }).pipe(
	Effect.as("synced"),
	Effect.catchTags({
		GlobalRuleText: (error) => Effect.succeed(globalRuleTextMessage(error)),
		SettingsNotObject: (error) => Effect.succeed(settingsNotObjectMessage(error)),
		AgyError: ({ args, why }) => Effect.succeed(`AgyError ${JSON.stringify({ args, why })}`),
	}),
);

console.log(await Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer))));
