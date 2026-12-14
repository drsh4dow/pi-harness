import { expect, test } from "bun:test";

import { checks } from "./index.ts";

const bin = `${import.meta.dirname}/../../../agent/bin/check`;

const routed = (env: Readonly<Record<string, string | undefined>>, toolName: string) => {
	const call = { toolName, input: { command: "bun test" } };

	checks(env)({
		on: (_event, handler) => {
			handler(call);
		},
	});

	return call.input.command;
};

const command = { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_SLICE: "pi-ow-command" };

const worker = { ...command, PI_OWNED_WORK_BRIEF: "/s/id.delegate-1.brief.json" };

test.each(["bash", "watch"])("%s wraps project checks at lower priority for either worker depth", (tool) => {
	const root = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/run/pi.sock" };

	expect(routed({}, tool)).toBe(`'${bin}' -- bun test`);
	expect(routed(root, tool)).toBe(`'${bin}' -- bun test`);
	expect(routed({ ...worker, PI_OWNED_WORK_LEVEL: "2" }, tool)).toBe(`'${bin}' --nice -- bun test`);
	expect(routed(worker, tool)).toBe(`'${bin}' --nice -- bun test`);
	expect(routed(command, tool)).toBe(`'${bin}' --nice -- bun test`);
});

test("another tool's command is left alone", () => {
	expect(routed({}, "custom")).toBe("bun test");
});
