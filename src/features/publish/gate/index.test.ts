import { expect, test } from "bun:test";

import { type PublishActor, publishActorOf, publishAllowed } from "./index.ts";

const sock = { PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-42.sock" };

const primaryRoot = { PI_OWNED_WORK_ROLE: "root", ...sock };

const background = { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_SLICE: "pi-ow-1" };

const nested = { ...background, PI_OWNED_WORK_BRIEF: "/s/id.delegate-1.brief.json" };

const direct = { ...nested, PI_OWNED_WORK_LEVEL: "2" };

const acp = { ...sock, PI_OWNED_WORK_AGY_AGENT: "pi-worker", PI_OWNED_WORK_AGY_LOG: "/s/id.agy.log" };

const rows: ReadonlyArray<{
	readonly name: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly actor: PublishActor;
}> = [
	{ name: "a human shell", env: { HOME: "/h", PATH: "/usr/bin" }, actor: "standalone" },
	{ name: "an unmarked outside shell", env: { HOME: "/h", PI_OWNED_WORK_ROLE: undefined }, actor: "standalone" },
	{ name: "a forked root tab", env: { PI_OWNED_WORK_DRAFT: "draft text" }, actor: "standalone" },
	{ name: "a primary root", env: primaryRoot, actor: "primary" },
	{ name: "a primary root with a draft", env: { ...primaryRoot, PI_OWNED_WORK_DRAFT: "d" }, actor: "primary" },
	{ name: "a level 2 worker", env: direct, actor: "worker" },
	{ name: "a level 3 worker", env: nested, actor: "worker" },
	{ name: "a level 2 ACP worker", env: { ...direct, ...acp }, actor: "worker" },
	{ name: "a level 3 ACP worker", env: { ...nested, ...acp }, actor: "worker" },
	{
		name: "a read-only ACP worker",
		env: { ...direct, ...acp, PI_OWNED_WORK_AGY_AGENT: "pi-read-only" },
		actor: "worker",
	},
	{ name: "a watch or serve", env: background, actor: "worker" },
	{ name: "a bare worker role", env: { PI_OWNED_WORK_ROLE: "worker" }, actor: "worker" },
	{ name: "a worker with a socket", env: { ...direct, ...sock }, actor: "worker" },
	{ name: "a worker claiming level 1", env: { ...direct, PI_OWNED_WORK_LEVEL: "1" }, actor: "worker" },
	{ name: "a worker claiming root", env: { ...nested, ...primaryRoot }, actor: "worker" },
	{ name: "a stale owner role", env: { ...sock, PI_OWNED_WORK_ROLE: "owner" }, actor: "worker" },
	{ name: "a stale leaf role", env: { PI_OWNED_WORK_ROLE: "leaf" }, actor: "worker" },
	{ name: "a stale worker grant", env: { ...direct, PI_OWNED_WORK_PUBLISH: "1" }, actor: "worker" },
	{ name: "a stale root grant", env: { ...primaryRoot, PI_OWNED_WORK_PUBLISH: "1" }, actor: "worker" },
	{ name: "a root with an empty brief", env: { ...primaryRoot, PI_OWNED_WORK_BRIEF: "" }, actor: "worker" },
	{ name: "a root with a worker slice", env: { ...primaryRoot, PI_OWNED_WORK_SLICE: "s" }, actor: "worker" },
	{ name: "a root with an ACP log", env: { ...primaryRoot, PI_OWNED_WORK_AGY_LOG: "/log" }, actor: "worker" },
	{ name: "a root with an ACP agent", env: { ...primaryRoot, PI_OWNED_WORK_AGY_AGENT: "pi-worker" }, actor: "worker" },
	{ name: "an empty role", env: { PI_OWNED_WORK_ROLE: "" }, actor: "worker" },
	{ name: "an unknown role", env: { PI_OWNED_WORK_ROLE: "unknown", ...sock }, actor: "worker" },
	{ name: "a root role without a socket", env: { PI_OWNED_WORK_ROLE: "root" }, actor: "worker" },
	{
		name: "a root role with a blank socket",
		env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: " " },
		actor: "worker",
	},
	{ name: "a socket without a role", env: sock, actor: "worker" },
	{ name: "a level alone", env: { PI_OWNED_WORK_LEVEL: "2" }, actor: "worker" },
	{ name: "a slice alone", env: { PI_OWNED_WORK_SLICE: "pi-ow-1" }, actor: "worker" },
	{ name: "a brief alone", env: { PI_OWNED_WORK_BRIEF: "/s/d1.brief.json" }, actor: "worker" },
	{ name: "an agy agent alone", env: { PI_OWNED_WORK_AGY_AGENT: "pi-worker" }, actor: "worker" },
	{ name: "an agy log alone", env: { PI_OWNED_WORK_AGY_LOG: "/s/d1.agy.log" }, actor: "worker" },
	{ name: "a publish grant alone", env: { PI_OWNED_WORK_PUBLISH: "1" }, actor: "worker" },
	{ name: "an unknown owned-work variable", env: { PI_OWNED_WORK_NEW: "x" }, actor: "worker" },
	{
		name: "a primary root with a level",
		env: { ...primaryRoot, PI_OWNED_WORK_LEVEL: "2" },
		actor: "worker",
	},
	{
		name: "a root role with a level",
		env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_LEVEL: "2" },
		actor: "worker",
	},
];

test.each(rows)("$name is the publish actor $actor", (row) => {
	expect(publishActorOf(row.env)).toBe(row.actor);
	expect(publishAllowed(row.env)).toBe(row.actor !== "worker");
});
