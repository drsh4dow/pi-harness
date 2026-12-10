import * as Rec from "effect/Record";

const conversationId = "007dbb64-8e84-4f3b-810a-25bf47f12b17";

const brain = `/home/u/.gemini/antigravity-cli/brain/${conversationId}`;

const session = {
	artifactDirectoryPath: brain,
	conversationId,
	cwd: "/home/u/work",
	lastUserInput:
		'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
	modelName: "gemini-4-hydrogen-low",
	rootConversationId: conversationId,
	transcriptPath: `${brain}/.system_generated/logs/transcript_full.jsonl`,
	workspacePaths: ["/home/u/work"],
};

const steps = {
	read_file: {
		stepIdx: 3,
		toolCall: { args: { Path: "/home/u/work/notes.md" }, id: "call_10750277213336443359", name: "read_file" },
	},
	write_file: {
		stepIdx: 5,
		toolCall: {
			args: { Content: "one two three", Overwrite: true, Path: "/home/u/work/new.txt" },
			id: "call_11637902118949562670",
			name: "write_file",
		},
	},
	edit_file: {
		stepIdx: 7,
		toolCall: {
			args: { Path: "/home/u/work/new.txt", Replacement: "TWO", Target: "two" },
			id: "call_9199361002730182149",
			name: "edit_file",
		},
	},
	multi_edit_file: {
		stepIdx: 8,
		toolCall: {
			args: {
				Path: "/home/u/work/new.txt",
				Edits: [
					{ Target: "one", Replacement: "ONE" },
					{ Target: "three", Replacement: "THREE" },
				],
			},
			id: "call_9199361002730182150",
			name: "edit_file",
		},
	},
	run_command: {
		stepIdx: 9,
		toolCall: {
			args: { CommandLine: "echo hello", WaitMsBeforeAsync: 5000, toolSummary: "Echo hello" },
			id: "call_9153708823573444122",
			name: "run_command",
		},
	},
};

export const recordedPayloads = {
	SessionStart: { ...session, hookEventName: "SessionStart" },
	PreToolUse: Rec.map(steps, (step) => ({ ...session, ...step, hookEventName: "PreToolUse" })),
	PostToolUse: {
		run_command: {
			...session,
			...steps.run_command,
			hookEventName: "PostToolUse",
			error: "",
			result: "Command exited with code 0.\n\nCommand output:\nhello\r\n",
		},
	},
};
