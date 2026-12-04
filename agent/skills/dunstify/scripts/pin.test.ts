import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "pin.ts");

const server = `const file = process.env.NOTE_FILE ?? "";

Bun.serve({
	port: Number(process.env.PORT),
	fetch: async (request) => {
		if (request.method === "POST") {
			const note = await request.text();
			await Bun.write(file, note);
			return Response.json({ id: crypto.randomUUID(), note }, { status: 201 });
		}
		return new Response(await Bun.file(file).text());
	},
});
`;

const notesScenario = `env PORT={port}
env NOTE_FILE={dir}/note.txt
serve http://localhost:{port} bun server.ts
header content-type
header x-request-id
mask [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

http POST /notes hello from {port}
http GET /notes
run cat {dir}/note.txt
read {dir}/note.txt
read {dir}/absent.txt
`;

const notesPin = `step 1: http POST /notes hello from {port}
status 201
header content-type "application/json;charset=utf-8"
header x-request-id absent
body "{\\"id\\":\\"{masked}\\",\\"note\\":\\"hello from {port}\\"}"
step 2: http GET /notes
status 200
header content-type "text/plain;charset=utf-8"
header x-request-id absent
body "hello from {port}"
step 3: run cat {dir}/note.txt
exit 0
stdout "hello from {port}"
step 4: read {dir}/note.txt
bytes "hello from {port}"
step 5: read {dir}/absent.txt
missing
`;

const withRepo = (body: (repo: string) => void) => {
	const repo = mkdtempSync(join(tmpdir(), "pin-repo-"));
	mkdirSync(join(repo, "pins"));
	try {
		body(repo);
	} finally {
		rmSync(repo, { force: true, recursive: true });
	}
};

const pin = (repo: string, ...args: string[]) => {
	const done = Bun.spawnSync(["bun", script, ...args], { cwd: repo, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, stderr: done.stderr.toString(), stdout: done.stdout.toString() };
};

test(
	"record pins what each step returns in the working directory's repo, and compare fails on one changed byte, naming the step",
	() => {
		withRepo((repo) => {
			writeFileSync(join(repo, "server.ts"), server);
			writeFileSync(join(repo, "pins/notes.scenario"), notesScenario);

			expect(pin(repo, "record", "pins/notes.scenario")).toMatchObject({
				code: 0,
				stdout: "wrote pins/notes.pin\n",
			});
			expect(readFileSync(join(repo, "pins/notes.pin"), "utf8")).toBe(notesPin);
			expect(pin(repo, "compare", "pins/notes.scenario")).toMatchObject({
				code: 0,
				stdout: "pins/notes.pin matches, byte for byte\n",
			});

			writeFileSync(join(repo, "server.ts"), server.replace("status: 201", "status: 200"));
			expect(pin(repo, "compare", "pins/notes.scenario")).toMatchObject({
				code: 1,
				stderr: expect.stringContaining(
					"pins/notes.pin differs at line 2, column 10, in step 1: http POST /notes hello from {port}",
				),
			});
		});
	},
	{ timeout: 30_000 },
);

test("a verb other than record or compare, or a file not named .scenario, exits 2 with the usage", () => {
	withRepo((repo) => {
		writeFileSync(join(repo, "pins/notes.txt"), "run true\n");
		const runs = [pin(repo, "list", "pins/notes.scenario"), pin(repo, "record", "pins/notes.txt"), pin(repo)];
		expect(runs.map((run) => ({ code: run.code, usage: run.stderr.includes("usage: ") }))).toEqual([
			{ code: 2, usage: true },
			{ code: 2, usage: true },
			{ code: 2, usage: true },
		]);
	});
});

test("a line that is no scenario line fails the run with its file and line number, and writes no pin", () => {
	withRepo((repo) => {
		writeFileSync(join(repo, "pins/bad.scenario"), "run true\nfetch /notes\n");
		const run = pin(repo, "record", "pins/bad.scenario");
		expect({
			code: run.code,
			named: run.stderr.includes('pins/bad.scenario:2: "fetch /notes" is no scenario line'),
		}).toEqual({
			code: 1,
			named: true,
		});
		expect(() => readFileSync(join(repo, "pins/bad.pin"))).toThrow();
	});
});

test("an http step without a serve line fails the run", () => {
	withRepo((repo) => {
		writeFileSync(join(repo, "pins/unserved.scenario"), "http GET /notes\n");
		const run = pin(repo, "record", "pins/unserved.scenario");
		expect({ code: run.code, named: run.stderr.includes("it needs a serve line") }).toEqual({ code: 1, named: true });
	});
});
