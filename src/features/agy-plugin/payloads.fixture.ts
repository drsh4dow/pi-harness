export const recordedPayloads = {
	SessionStart: {
		artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
		conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
		cwd: "/home/u/work",
		hookEventName: "SessionStart",
		lastUserInput:
			'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
		modelName: "gemini-4-hydrogen-low",
		rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
		transcriptPath:
			"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
		workspacePaths: ["/home/u/work"],
	},
	PreToolUse: {
		read_file: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			hookEventName: "PreToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 3,
			toolCall: {
				args: {
					Path: "/home/u/work/notes.md",
				},
				id: "call_10750277213336443359",
				name: "read_file",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
		write_file: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			hookEventName: "PreToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 5,
			toolCall: {
				args: {
					Content: "one two three",
					Overwrite: true,
					Path: "/home/u/work/new.txt",
				},
				id: "call_11637902118949562670",
				name: "write_file",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
		edit_file: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			hookEventName: "PreToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 7,
			toolCall: {
				args: {
					Path: "/home/u/work/new.txt",
					Replacement: "TWO",
					Target: "two",
				},
				id: "call_9199361002730182149",
				name: "edit_file",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
		run_command: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			hookEventName: "PreToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 9,
			toolCall: {
				args: {
					CommandLine: "echo hello",
					WaitMsBeforeAsync: 5000,
					toolSummary: "Echo hello",
				},
				id: "call_9153708823573444122",
				name: "run_command",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
	},
	PostToolUse: {
		edit_file: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			error: "",
			hookEventName: "PostToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			result: "Made 1 replacement in /home/u/work/new.txt starting at line 1 (+1/-1 lines).",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 7,
			toolCall: {
				args: {
					Path: "/home/u/work/new.txt",
					Replacement: "TWO",
					Target: "two",
				},
				id: "call_9199361002730182149",
				name: "edit_file",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
		run_command: {
			artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
			conversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			cwd: "/home/u/work",
			error: "",
			hookEventName: "PostToolUse",
			lastUserInput:
				'Do these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.',
			modelName: "gemini-4-hydrogen-low",
			result: "Command exited with code 0.\n\nCommand output:\nhello\r\n",
			rootConversationId: "007dbb64-8e84-4f3b-810a-25bf47f12b17",
			stepIdx: 9,
			toolCall: {
				args: {
					CommandLine: "echo hello",
					WaitMsBeforeAsync: 5000,
					toolSummary: "Echo hello",
				},
				id: "call_9153708823573444122",
				name: "run_command",
			},
			transcriptPath:
				"/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17/.system_generated/logs/transcript_full.jsonl",
			workspacePaths: ["/home/u/work"],
		},
	},
};
