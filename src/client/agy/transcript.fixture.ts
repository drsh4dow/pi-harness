export const recordedTranscriptRows = [
	{
		step_index: 0,
		source: "USER_EXPLICIT",
		type: "USER_INPUT",
		status: "DONE",
		created_at: "2026-12-07T22:52:38Z",
		content:
			'<USER_REQUEST>\nDo these steps in order using your tools: 1) read the file notes.md with read_file. 2) create the file new.txt containing exactly "one two three" using write_file. 3) change "two" to "TWO" in new.txt using edit_file. 4) run the shell command `echo hello` with run_command. Finally reply with the secret word if you were told one, and a one-line summary.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-07T19:52:38-03:00.\n</ADDITIONAL_METADATA>\n<USER_SETTINGS_CHANGE>\nThe user changed setting `Model Selection` from None to Gemini 4 Hydrogen (Low). No need to comment on this change if the user doesn\'t ask about it. If reporting what model you are, please use a human readable name instead of the exact string.\n</USER_SETTINGS_CHANGE>',
	},
	{
		step_index: 1,
		source: "SYSTEM_SDK",
		type: "SYSTEM_MESSAGE",
		status: "DONE",
		created_at: "2026-12-07T22:52:38Z",
		content:
			"The following is a <SYSTEM_MESSAGE> not actually sent by the user. It is provided by the system as important information to pay attention to.\n\n<SYSTEM_MESSAGE>\nThe following system message was injected by a SessionStart hook:\nPROBE-SESSION-START: the secret word is PELICAN.\n</SYSTEM_MESSAGE>",
	},
	{
		step_index: 2,
		source: "MODEL",
		type: "PLANNER_RESPONSE",
		status: "DONE",
		created_at: "2026-12-07T22:52:38Z",
		model: "gemini-4-hydrogen-low",
		input_tokens: 10_065,
		cache_read_tokens: 0,
		output_tokens: 193,
		tool_calls: [
			{
				name: "read_file",
				args: {
					Path: "/home/u/work/notes.md",
				},
			},
		],
	},
	{
		step_index: 3,
		source: "MODEL",
		type: "GENERIC",
		status: "DONE",
		created_at: "2026-12-07T22:52:40Z",
		content:
			"Created At: 2026-12-07T19:52:40-03:00\nCompleted At: 2026-12-07T19:52:40-03:00\nShowing lines 1-5 of 5\n1: # Notes\n2: \n3: alpha line\n4: beta line\n5: gamma line",
	},
	{
		step_index: 4,
		source: "MODEL",
		type: "PLANNER_RESPONSE",
		status: "DONE",
		created_at: "2026-12-07T22:52:40Z",
		model: "gemini-4-hydrogen-low",
		input_tokens: 2295,
		cache_read_tokens: 8016,
		output_tokens: 79,
		tool_calls: [
			{
				name: "write_file",
				args: {
					Content: "one two three",
					Overwrite: true,
					Path: "/home/u/work/new.txt",
				},
			},
		],
	},
	{
		step_index: 5,
		source: "MODEL",
		type: "GENERIC",
		status: "DONE",
		created_at: "2026-12-07T22:52:42Z",
		content: "Created At: 2026-12-07T19:52:42-03:00\nCompleted At: 2026-12-07T19:52:42-03:00\nCreated file.",
	},
	{
		step_index: 6,
		source: "MODEL",
		type: "PLANNER_RESPONSE",
		status: "DONE",
		created_at: "2026-12-07T22:52:42Z",
		model: "gemini-4-hydrogen-low",
		input_tokens: 2151,
		cache_read_tokens: 8262,
		output_tokens: 69,
		tool_calls: [
			{
				name: "edit_file",
				args: {
					Path: "/home/u/work/new.txt",
					Replacement: "TWO",
					Target: "two",
				},
			},
		],
	},
	{
		step_index: 7,
		source: "MODEL",
		type: "GENERIC",
		status: "DONE",
		created_at: "2026-12-07T22:52:44Z",
		content:
			"Created At: 2026-12-07T19:52:44-03:00\nCompleted At: 2026-12-07T19:52:44-03:00\nMade 1 replacement in /home/u/work/new.txt starting at line 1 (+1/-1 lines).",
	},
	{
		step_index: 8,
		source: "MODEL",
		type: "PLANNER_RESPONSE",
		status: "DONE",
		created_at: "2026-12-07T22:52:44Z",
		model: "gemini-4-hydrogen-low",
		input_tokens: 2169,
		cache_read_tokens: 8364,
		output_tokens: 57,
		tool_calls: [
			{
				name: "run_command",
				args: {
					CommandLine: "echo hello",
					WaitMsBeforeAsync: 5000,
					toolSummary: "Echo hello",
				},
			},
		],
	},
	{
		step_index: 9,
		source: "MODEL",
		type: "GENERIC",
		status: "DONE",
		created_at: "2026-12-07T22:52:45Z",
		content:
			"Created At: 2026-12-07T19:52:45-03:00\nCompleted At: 2026-12-07T19:52:46-03:00\nCommand exited with code 0.\n\nCommand output:\nhello\r\n",
	},
	{
		step_index: 10,
		source: "MODEL",
		type: "PLANNER_RESPONSE",
		status: "DONE",
		created_at: "2026-12-07T22:52:46Z",
		model: "gemini-4-hydrogen-low",
		input_tokens: 2140,
		cache_read_tokens: 8484,
		output_tokens: 106,
		content:
			"Secret word: `PELICAN`\n\nSummary: Read [notes.md](file:///home/u/work/notes.md), created and updated [new.txt](file:///home/u/work/new.txt) to `one TWO three`, and ran `echo hello` (output: `hello`).",
	},
];
