import { expect, test } from "bun:test";

import { PublishActor, publishActorOf, publishAllowed } from "./index.ts";

const standalone = PublishActor.cases.Standalone.make({});

const primary = PublishActor.cases.Primary.make({});

const worker = PublishActor.cases.Worker.make({});

const sock = { PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-42.sock" };

const acpRoot = { PI_OWNED_WORK_ROLE: "root", ...sock };

const level2 = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "pi-ow-1" };

const rows: ReadonlyArray<{
	readonly name: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly actor: PublishActor;
}> = [
	{ name: "a human shell", env: { HOME: "/h", PATH: "/usr/bin" }, actor: standalone },
	{ name: "a direct pi root", env: { HOME: "/h", PI_OWNED_WORK_ROLE: undefined }, actor: standalone },
	{ name: "a forked root tab", env: { PI_OWNED_WORK_DRAFT: "draft text" }, actor: standalone },
	{ name: "an ACP root", env: acpRoot, actor: primary },
	{ name: "an ACP root with a draft", env: { ...acpRoot, PI_OWNED_WORK_DRAFT: "d" }, actor: primary },
	{ name: "a direct owner", env: { ...level2, PI_OWNED_WORK_ROLE: "owner" }, actor: worker },
	{ name: "an ACP owner", env: { ...level2, PI_OWNED_WORK_ROLE: "owner", ...sock }, actor: worker },
	{ name: "a direct leaf", env: { ...level2, PI_OWNED_WORK_ROLE: "leaf" }, actor: worker },
	{
		name: "an ACP leaf",
		env: {
			PI_OWNED_WORK_ROLE: "leaf",
			PI_OWNED_WORK_BRIEF: "/s/d1.brief.json",
			PI_OWNED_WORK_AGY_AGENT: "pi-leaf",
			PI_OWNED_WORK_AGY_LOG: "/s/d1.agy.log",
		},
		actor: worker,
	},
	{
		name: "a leaf with a stale publish grant",
		env: { ...level2, PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_PUBLISH: "1" },
		actor: worker,
	},
	{
		name: "a watch or serve",
		env: { PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_LEVEL: "3" },
		actor: worker,
	},
	{ name: "an empty role", env: { PI_OWNED_WORK_ROLE: "" }, actor: worker },
	{ name: "an unknown role", env: { PI_OWNED_WORK_ROLE: "unknown", ...sock }, actor: worker },
	{ name: "a root role without a socket", env: { PI_OWNED_WORK_ROLE: "root" }, actor: worker },
	{
		name: "a root role with a blank socket",
		env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: " " },
		actor: worker,
	},
	{ name: "a socket without a role", env: sock, actor: worker },
	{ name: "a level alone", env: { PI_OWNED_WORK_LEVEL: "2" }, actor: worker },
	{ name: "a slice alone", env: { PI_OWNED_WORK_SLICE: "pi-ow-1" }, actor: worker },
	{ name: "a brief alone", env: { PI_OWNED_WORK_BRIEF: "/s/d1.brief.json" }, actor: worker },
	{ name: "an agy agent alone", env: { PI_OWNED_WORK_AGY_AGENT: "pi-leaf" }, actor: worker },
	{ name: "an agy log alone", env: { PI_OWNED_WORK_AGY_LOG: "/s/d1.agy.log" }, actor: worker },
	{ name: "a publish grant alone", env: { PI_OWNED_WORK_PUBLISH: "1" }, actor: worker },
	{ name: "an unknown owned-work variable", env: { PI_OWNED_WORK_NEW: "x" }, actor: worker },
	{
		name: "an ACP root with a level",
		env: { ...acpRoot, PI_OWNED_WORK_LEVEL: "2" },
		actor: worker,
	},
	{
		name: "a root role with a level",
		env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_LEVEL: "2" },
		actor: worker,
	},
];

test.each(rows)("$name is the publish actor $actor._tag", (row) => {
	expect(publishActorOf(row.env)).toEqual(row.actor);
	expect(publishAllowed(row.env)).toBe(!PublishActor.guards.Worker(row.actor));
});
