import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { routes } from "#src/registry.ts";
import { startServer } from "#src/client/http-server/index.ts";
import { z } from "zod";

const anyFreePort = 0;
const created = 201;
const badRequest = 400;
const linksDirectory = await mkdtemp(path.join(os.tmpdir(), "links-api-"));
const server = startServer({ port: anyFreePort, routes });
const base = `http://localhost:${String(server.port)}`;
const listedSchema = z.array(z.object({ reachable: z.boolean(), url: z.string() }));

const post = async (body: string): Promise<number> => {
	const response = await fetch(`${base}/links`, { body, method: "POST" });

	return response.status;
};

const list = async (): Promise<z.infer<typeof listedSchema>> => {
	const response = await fetch(`${base}/links`);

	return listedSchema.parse(await response.json());
};

beforeEach(() => {
	process.env["LINKS_FILE"] = path.join(linksDirectory, `${crypto.randomUUID()}.json`);
});

afterAll(async () => {
	await server.stop();
	await rm(linksDirectory, { force: true, recursive: true });
});

test("the links list is empty before the first link", async () => {
	expect(await list()).toEqual([]);
});

test("a link added is listed with whether it answered", async () => {
	const reachable = `${base}/health`;
	const unreachable = "http://127.0.0.1:9/";

	expect(await post(JSON.stringify({ url: reachable }))).toBe(created);
	expect(await post(JSON.stringify({ url: unreachable }))).toBe(created);
	expect(await list()).toEqual([
		{ reachable: true, url: reachable },
		{ reachable: false, url: unreachable },
	]);
});

test("a link without a url is rejected", async () => {
	expect(await post("{}")).toBe(badRequest);
	expect(await post(JSON.stringify({ url: "not a url" }))).toBe(badRequest);
});

test("the server answers its health check", async () => {
	const health = await fetch(`${base}/health`);

	expect(await health.text()).toBe("ok");
});
