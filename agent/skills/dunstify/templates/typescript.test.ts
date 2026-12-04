import { expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fixtures = join(import.meta.dir, "fixtures", "typescript");
const sample = join(fixtures, "sample");
const sampleExemptions = join(fixtures, "sample-exemptions.txt");
const noExemptions = "const approvedExemptions: readonly Exemption[] = [];\n";
const kit = join(import.meta.dir, "..", "scripts", "kit.ts");
const baselineFiles = ["budget.txt", "oxlint-suppressions.json", ".dependency-cruiser-known-violations.json"];

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, env: { ...process.env, XDG_CONFIG_HOME: cwd }, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, output: `${done.stdout.toString()}${done.stderr.toString()}` };
};

const keptLines = (output: string) => output.split("\n").filter((line) => line.startsWith("kept "));

const kitOnSample = (): string => {
	const repo = mkdtempSync(join(tmpdir(), "dunstify-kit-"));
	cpSync(sample, repo, { recursive: true });
	run(["git", "init", "-q"], repo);

	const install = run(["bun", kit, "typescript", repo], repo);
	expect(install.code).toBe(0);
	expect(install.output).toContain("merged package.json");
	expect(keptLines(install.output)).toEqual(["kept src/registry.ts: bun tools/registry.ts writes it"]);
	const again = run(["bun", kit, "typescript", repo], repo).output;
	expect(again).not.toMatch(/^(copied|merged) /mu);
	expect(keptLines(again)).toEqual(keptLines(install.output));

	const ledger = join(repo, "oxlint.config.ts");
	const shipped = readFileSync(ledger, "utf8");
	expect(shipped).toContain(noExemptions);
	const inThirtyDays = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
	const exemptions = readFileSync(sampleExemptions, "utf8").replaceAll("UNTIL", inThirtyDays);
	writeFileSync(ledger, shipped.replace(noExemptions, exemptions));

	expect(run(["bun", "install"], repo).code).toBe(0);
	expect(run(["bun", join(fixtures, "fill.ts"), repo, join(fixtures, "sample-fills.json")], repo).code).toBe(0);
	expect(run(["node_modules/.bin/oxfmt", "package.json", "tsconfig.json", "oxlint.config.ts"], repo).code).toBe(0);
	run(["git", "add", "-A"], repo);
	return repo;
};

test(
	"the kit's check passes raw on the sample, and its gates test fails each gate on a fixture",
	() => {
		const repo = kitOnSample();
		try {
			const check = run(["bun", "run", "check"], repo);
			expect(check).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });
		} finally {
			rmSync(repo, { force: true, recursive: true });
		}
	},
	{ timeout: 240_000 },
);

test(
	"an exemption on an owner's file keeps that owner's API allowed there and still bans the other owners' APIs",
	() => {
		const repo = kitOnSample();
		const store = "src/client/links-store/index.ts";
		try {
			writeFileSync(join(repo, store), `${readFileSync(join(repo, store), "utf8")}\nexport const probe = fetch;\n`);
			const lint = run(["node_modules/.bin/oxlint", store], repo);
			const reports = (use: string) => lint.output.split("\n").filter((line) => line.includes(`Call ${use}`)).length;
			expect({ code: lint.code, fetch: reports("isReachable"), store: reports("readLinks or addLink") }).toEqual({
				code: 1,
				fetch: 1,
				store: 0,
			});
		} finally {
			rmSync(repo, { force: true, recursive: true });
		}
	},
	{ timeout: 240_000 },
);

const linksScenario = `env PORT={port}
env LINKS_FILE={dir}/links.json
serve http://localhost:{port} bun src/index.ts
header content-type
mask [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
http POST /links {"url":"http://localhost:{port}/health"}
http POST /links {"url":"not a url"}
http GET /links
read {dir}/links.json
`;

const linkJson = String.raw`{\"id\":\"{masked}\",\"reachable\":true,\"url\":\"http://localhost:{port}/health\"}`;

const linksPin = `step 1: http POST /links {"url":"http://localhost:{port}/health"}
status 201
header content-type "application/json;charset=utf-8"
body "${linkJson}"
step 2: http POST /links {"url":"not a url"}
status 400
header content-type "text/plain;charset=utf-8"
body "url required"
step 3: http GET /links
status 200
header content-type "application/json;charset=utf-8"
body "[${linkJson}]"
step 4: read {dir}/links.json
bytes "[${linkJson}]"
`;

test(
	"tools/pin.ts records what a scenario's steps return and fails compare on one changed byte, naming the step",
	() => {
		const repo = kitOnSample();
		const route = join(repo, "src/features/links/route.ts");
		const pin = (verb: string) => run(["bun", "tools/pin.ts", verb, "pins/links.scenario"], repo);
		try {
			mkdirSync(join(repo, "pins"));
			writeFileSync(join(repo, "pins/links.scenario"), linksScenario);

			expect(pin("record").code).toBe(0);
			expect(readFileSync(join(repo, "pins/links.pin"), "utf8")).toBe(linksPin);
			expect(pin("compare")).toMatchObject({ code: 0, output: "pins/links.pin matches, byte for byte\n" });

			const source = readFileSync(route, "utf8");
			writeFileSync(route, source.replace('"url required"', '"url Required"'));
			expect(pin("compare")).toMatchObject({
				code: 1,
				output: expect.stringContaining('line 8, column 11, in step 2: http POST /links {"url":"not a url"}'),
			});

			writeFileSync(route, source);
			expect(pin("compare").code).toBe(0);
			expect(run(["bun", "run", "check"], repo)).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });
		} finally {
			rmSync(repo, { force: true, recursive: true });
		}
	},
	{ timeout: 240_000 },
);

test(
	"tools/budget.ts records a baseline that only falls, and finish deletes the pins and restores the raw check",
	() => {
		const repo = kitOnSample();
		const read = (file: string) => readFileSync(join(repo, file), "utf8");
		const plant = (file: string, text: string) => {
			writeFileSync(join(repo, file), text);
			expect(run(["node_modules/.bin/oxfmt", file], repo).code).toBe(0);
		};
		const check = () => run(["bun", "run", "check"], repo);
		const budget = (...verb: string[]) => run(["bun", "tools/budget.ts", ...verb], repo);
		try {
			const rawManifest = read("package.json");
			plant("src/planted.ts", '// planted\nexport * from "#src/features/links/route.ts";\n\ndebugger;\n');

			expect(budget("record").code).toBe(0);
			expect(read("package.json")).toContain('"check": "oxfmt --check && bun tools/budget.ts && sh tools/width.sh');
			expect(read("budget.txt")).toBe("src/planted.ts no-comments 1\n");
			expect(read("oxlint-suppressions.json")).toContain('"no-debugger"');
			expect(read(".dependency-cruiser-known-violations.json")).toContain('"name": "edge-file"');
			expect(check()).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });

			const recorded = baselineFiles.map((file) => read(file));
			plant("src/planted-two.ts", "debugger;\n");
			expect(check().code).not.toBe(0);
			expect(budget("record")).toMatchObject({ code: 1, output: expect.stringContaining("record only lowers the baseline") });
			expect(baselineFiles.map((file) => read(file))).toEqual(recorded);

			rmSync(join(repo, "src/planted.ts"));
			rmSync(join(repo, "src/planted-two.ts"));
			expect(check()).toMatchObject({ code: 1, output: expect.stringContaining("Run bun tools/budget.ts record") });
			expect(budget("record").code).toBe(0);
			expect(baselineFiles.map((file) => read(file).trim())).toEqual(["", "{}", "[]"]);
			expect(check()).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });

			mkdirSync(join(repo, "pins"));
			writeFileSync(join(repo, "pins/links.scenario"), linksScenario);
			expect(run(["bun", "tools/pin.ts", "record", "pins/links.scenario"], repo).code).toBe(0);
			expect(budget("finish").code).toBe(0);
			expect([...baselineFiles, "pins", "tools/pin.ts", "tools/budget.ts"].filter((file) => existsSync(join(repo, file)))).toEqual([]);
			expect(read("package.json")).toBe(rawManifest);
			expect(check()).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });
		} finally {
			rmSync(repo, { force: true, recursive: true });
		}
	},
	{ timeout: 240_000 },
);
