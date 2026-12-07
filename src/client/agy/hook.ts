import * as Schema from "effect/Schema";

const session = {
	conversationId: Schema.String,
	cwd: Schema.String,
	transcriptPath: Schema.String,
	workspacePaths: Schema.Array(Schema.String),
};

const ToolCall = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	args: Schema.Record(Schema.String, Schema.Unknown),
});

const toolEvent = { ...session, artifactDirectoryPath: Schema.optionalKey(Schema.String), toolCall: ToolCall };

const SessionStartInput = Schema.Struct({ hookEventName: Schema.Literal("SessionStart"), ...session });

const PreToolUseInput = Schema.Struct({ hookEventName: Schema.Literal("PreToolUse"), ...toolEvent });

const PostToolUseInput = Schema.Struct({
	hookEventName: Schema.Literal("PostToolUse"),
	...toolEvent,
	result: Schema.optionalKey(Schema.String),
	error: Schema.optionalKey(Schema.String),
});

export type SessionStartInput = typeof SessionStartInput.Type;

export type PreToolUseInput = typeof PreToolUseInput.Type;

export type PostToolUseInput = typeof PostToolUseInput.Type;

export const HookInput = Schema.Union([SessionStartInput, PreToolUseInput, PostToolUseInput]);

const SystemMessageStep = Schema.Struct({ systemMessage: Schema.Struct({ systemMessage: Schema.String }) });

const Deny = Schema.Struct({ decision: Schema.Literal("deny"), reason: Schema.String });

const Overwrite = Schema.Struct({ CommandLine: Schema.String });

const Allow = Schema.Struct({ decision: Schema.Literal("allow"), overwrite: Schema.optionalKey(Overwrite) });

export const HookOutput = {
	SessionStart: Schema.Struct({ injectSteps: SystemMessageStep.pipe(Schema.Array, Schema.optionalKey) }),
	PreToolUse: Schema.Union([Deny, Allow]),
	PostToolUse: Schema.Struct({ overwriteResult: Schema.optionalKey(Schema.String) }),
};

export type HookOutput = { readonly [Event in keyof typeof HookOutput]: (typeof HookOutput)[Event]["Type"] };
