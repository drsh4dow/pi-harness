import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type LinksStore = {
	readonly addLink: (draft: { readonly reachable: boolean; readonly url: string }) => Promise<unknown>;
	readonly readLinks: () => Promise<ReadonlyArray<unknown>>;
};

const sample = join(import.meta.dir, "fixtures", "typescript", "sample");
const seedLinks = 40;
const seedUrl = "x".repeat(50_000);
const rounds = 30;
const readsPerRound = 10;

const named = (error: unknown): string => JSON.stringify(String(error).slice(0, 80));

let repo = "";
let store: LinksStore;

beforeAll(async () => {
	repo = mkdtempSync(join(tmpdir(), "dunstify-store-reads-"));
	cpSync(sample, repo, { recursive: true });
	const install = Bun.spawnSync(["bun", "install"], { cwd: repo, stderr: "pipe", stdout: "pipe" });
	expect(install.exitCode).toBe(0);
	process.env["LINKS_FILE"] = join(repo, "links.json");
	store = await import(join(repo, "src", "client", "links-store", "index.ts"));
}, 60_000);

afterAll(() => {
	rmSync(repo, { force: true, recursive: true });
});

test("a read of the sample's store sees every write started before it, none after, and none half done", async () => {
	for (let link = 0; link < seedLinks; link++) {
		await store.addLink({ reachable: true, url: `${link}-${seedUrl}` });
	}

	const seen: Array<number | string> = [];
	const expected: Array<number> = [];
	const torn: Record<string, number> = {};
	for (let round = 0; round < rounds; round++) {
		let writing = true;
		const reread = async (): Promise<void> => {
			while (writing) {
				await store.readLinks().catch((error: unknown) => {
					torn[named(error)] = (torn[named(error)] ?? 0) + 1;
				});
			}
		};
		const rereading = reread();
		const reads: Array<Promise<number | string>> = [];
		const writes: Array<Promise<unknown>> = [];
		for (let read = 0; read < readsPerRound; read++) {
			expected.push(seedLinks + round * readsPerRound + read);
			reads.push(
				store.readLinks().then(
					(links) => links.length,
					named,
				),
			);
			writes.push(store.addLink({ reachable: false, url: `${round}-${read}` }));
		}
		seen.push(...(await Promise.all(reads)));
		await Promise.all(writes);
		writing = false;
		await rereading;
	}

	expect({ seen, torn }).toEqual({ seen: expected, torn: {} });
}, 30_000);
