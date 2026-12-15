import * as Schema from "effect/Schema";

export const PI_OWNED_WORK_SOCK = "PI_OWNED_WORK_SOCK";

export const ControlTool = Schema.Literals([
	"select_work",
	"delegate",
	"watch",
	"serve",
	"group",
	"cancel",
	"wait",
	"ls",
]);

export type ControlTool = typeof ControlTool.Type;

export const ControlRequest = Schema.fromJsonString(
	Schema.Struct({ tool: ControlTool, params: Schema.Unknown, cwd: Schema.String }),
);

export const ControlReply = Schema.fromJsonString(Schema.Struct({ isError: Schema.Boolean, details: Schema.Json }));
