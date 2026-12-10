import * as ChildProcess from "effect/process/ChildProcess";

import { spawnerAs } from "./fake-spawner.ts";

const answers = {
	ready: '{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[]}}}',
	"logged out": '{"status":"ERROR","error":"You are not logged in."}',
};

export const fakeAgy = (state: keyof typeof answers) =>
	spawnerAs((command) =>
		command.command === "agy" ? ChildProcess.make("printf", ["%s", answers[state]], { stdin: "ignore" }) : command,
	);
