import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import {
	Hc,
	hcLayer,
	labelTerminal,
	ownTerminal,
	TerminalAddress,
	terminalName,
	terminalNameOf,
} from "#src/client/terminals/index.ts";

// A fake hc: answers each method with its next scripted reply and keeps every request line it got.
const replies: Record<string, Array<string>> = {
	"events.subscribe": ['{"result":{"terminals":[]}}'],
	"terminal.list": ['{"result":{"terminals":[]}}'],
	"terminal.run": [
		'{"error":{"message":"taken","data":{"kind":"name_taken"}}}',
		'{"result":{"address":"t1"}}',
		'{"result":{"address":"t2"}}',
	],
	"terminal.label": ['{"result":{"address":"t1"}}'],
	"terminal.get": ['{"result":{"labels":{"ow.ref":"watch-1"},"name":"review"}}'],
	"terminal.read": ['{"result":{"text":"line one\\nline two  \\n\\n"}}'],
	"terminal.wait": ['{"result":{"reason":"output"}}'],
	"terminal.kill": ['{"error":{"message":"gone","data":{"kind":"not_found"}}}'],
};

const received: Array<string> = [];

const server = Bun.listen({
	unix: process.env["HC_TERMINAL_SOCKET"] ?? "",
	socket: {
		data: (socket, chunk) => {
			const line = chunk.toString().trimEnd();
			const method = /"method":"(?<method>[^"]+)"/u.exec(line)?.groups?.["method"] ?? "";
			const queue = replies[method] ?? [];

			received.push(line);
			socket.write(`${(queue.length > 1 ? queue.shift() : queue[0]) ?? "{}"}\n`);
		},
	},
});

const t1 = TerminalAddress("t1");

const spec = {
	name: terminalNameOf("Review the retry cap, again!"),
	labels: { "pi.state": "working" },
	argv: ["pi", "--name", "review"] as const,
	cwd: "/repo",
	env: { PI_OWNED_WORK_ROLE: "leaf" },
};

const program = Effect.gen(function* () {
	const hc = yield* Hc;
	const ran = yield* hc.run({ ...spec, ref: "watch-1" });

	yield* hc.label(t1, { "pi.cost": "$0.12" });

	const labels = yield* hc.labelsOf(t1);
	const text = yield* hc.read(t1, 50);
	const seen = yield* hc.waitForOutput(t1, "done", Duration.seconds(2));

	yield* hc.kill(t1);

	const opened = yield* hc.open(spec);
	const name = yield* terminalName(t1);

	yield* labelTerminal({ terminal: t1, labels: { "pi.context": "40%" } });

	return { ran, labels, text, seen, opened, name, own: yield* ownTerminal };
});

const layer = hcLayer({ agentKey: "k3y0f4g3", parent: Option.some(TerminalAddress("t0")) });
const result = await Effect.runPromise(program.pipe(Effect.provide(layer)));

server.stop(true);

for (const line of [...received, JSON.stringify(result)]) {
	console.log(line);
}
