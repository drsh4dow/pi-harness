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

const MergeMethod = Schema.Literals(["merge", "squash", "rebase"]);

export type MergeMethod = typeof MergeMethod.Type;

const NonBlank = Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)));

const PositiveInt = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)));

const ConfirmMergeTarget = Schema.Struct({
	repo: NonBlank,
	url: NonBlank,
	number: PositiveInt,
	base: NonBlank,
	head: NonBlank,
	method: MergeMethod,
});

export type ConfirmMergeTarget = typeof ConfirmMergeTarget.Type;

export const ConfirmMergeRequest = Schema.fromJsonString(
	Schema.Struct({ kind: Schema.Literal("confirm-merge"), target: ConfirmMergeTarget }),
);

export type ConfirmMergeRequest = typeof ConfirmMergeRequest.Type;

const Confirmed = Schema.Struct({ kind: Schema.Literal("confirm-merge"), decision: Schema.Literal("confirmed") });

const Denied = Schema.Struct({
	kind: Schema.Literal("confirm-merge"),
	decision: Schema.Literal("denied"),
	why: Schema.String,
});

export const ConfirmMergeReply = Schema.fromJsonString(Schema.Union([Confirmed, Denied]));

export type ConfirmMergeReply = typeof ConfirmMergeReply.Type;
