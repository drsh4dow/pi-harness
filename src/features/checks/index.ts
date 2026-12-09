import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as Schema from "effect/Schema";

import { wrapChecks } from "./commands.ts";

export { checkCli, queueCli } from "./cli.ts";

export { wrapChecks } from "./commands.ts";

const runsCommands = new Set(["bash", "watch"]);

const isCommandCall = Schema.is(Schema.Struct({ command: Schema.String }));

const bin = `${import.meta.dirname}/../../../agent/bin/check`;

export const checks =
	(env: Readonly<Record<string, string | undefined>>) =>
	(pi: {
		readonly on: (event: "tool_call", handler: (call: Pick<ToolCallEvent, "toolName" | "input">) => void) => void;
	}) => {
		const wrap = wrapChecks({ bin, env });

		pi.on("tool_call", ({ toolName, input }) => {
			if (runsCommands.has(toolName) && isCommandCall(input)) {
				Object.assign(input, { command: wrap(input.command) });
			}
		});
	};
