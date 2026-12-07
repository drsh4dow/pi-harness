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

const SessionStartInput = Schema.Struct({ hookEventName: Schema.Literal("SessionStart"), ...session });

const PreToolUseInput = Schema.Struct({ hookEventName: Schema.Literal("PreToolUse"), ...session, toolCall: ToolCall });

const PostToolUseInput = Schema.Struct({
	hookEventName: Schema.Literal("PostToolUse"),
	...session,
	toolCall: ToolCall,
	error: Schema.optionalKey(Schema.String),
});

export type SessionStartInput = typeof SessionStartInput.Type;

export type PreToolUseInput = typeof PreToolUseInput.Type;

export type PostToolUseInput = typeof PostToolUseInput.Type;

export const HookInput = Schema.Union([SessionStartInput, PreToolUseInput, PostToolUseInput]);

const SystemMessageStep = Schema.Struct({ systemMessage: Schema.Struct({ systemMessage: Schema.String }) });

export const HookOutput = {
	SessionStart: Schema.Struct({ injectSteps: SystemMessageStep.pipe(Schema.Array, Schema.optionalKey) }),
	PreToolUse: Schema.Struct({
		decision: Schema.Literals(["allow", "deny"]),
		reason: Schema.optionalKey(Schema.String),
	}),
	PostToolUse: Schema.Struct({}),
};

export type HookOutput = { readonly [Event in keyof typeof HookOutput]: (typeof HookOutput)[Event]["Type"] };
