import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { ConfirmMergeRequest, type ConfirmMergeTarget, listen } from "#src/client/control-socket/index.ts";
import { recordVerdict, verdictsFolder } from "#src/client/github/index.ts";

const scratch = scratchFolder("merge-gate-cmd-test");

const gateEntry = `${import.meta.dirname}/merge-gate.ts`;

const systemPath = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (entry) => !/\/agent\/bin\/?$/u.test(entry)),
	":",
);

const head = "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const url = "https://github.com/o/r/pull/7";

const viewWith = ({ base = "main", at = head }: { readonly base?: string; readonly at?: string }) =>
	`{"url":"${url}","baseRefName":"${base}","headRefOid":"${at}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

const realGhIn = (root: string) => `#!/bin/sh
case "$1 $2" in
"pr view")
	echo "$*" >>'${root}/reads.log'
	read=$(wc -l <'${root}/reads.log' | tr -d ' ')
	cat '${root}/views/'"$read" ;;
*) printf REAL; printf '[%s]' "$@" ;;
esac
`;

const poisonedGh = "#!/bin/sh\necho POISON >&2\nexit 9\n";

const passIn = (home: string) =>
	recordVerdict(verdictsFolder(home))({
		repo: "o/r",
		number: 7,
		head,
		patchId: "6499691",
		result: "pass",
		verifier: { name: "verify 7", session: "s1", model: "m" },
		answer: "/a.md",
	});

interface Run {
	readonly args: ReadonlyArray<string>;
	readonly primary: boolean;
	readonly views: ReadonlyArray<string>;
	readonly verdict: boolean;
	readonly reply?: string | undefined;
}

const confirmed = '{"kind":"confirm-merge","decision":"confirmed"}';

const denied = '{"kind":"confirm-merge","decision":"denied","why":"the human typed 8"}';

const ranIn = ({ args, primary, views, verdict, reply }: Run) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const root = yield* fs.makeTempDirectoryScoped({ directory: scratch });
		const socket = `${root}/run/pi.sock`;
		const asked: Array<ConfirmMergeTarget> = [];

		yield* fs.makeDirectory(`${root}/views`, { recursive: true });
		yield* fs.makeDirectory(`${root}/real`);
		yield* fs.makeDirectory(`${root}/poison`);
		yield* fs.writeFileString(`${root}/real/gh`, realGhIn(root), { mode: 0o755 });
		yield* fs.writeFileString(`${root}/poison/gh`, poisonedGh, { mode: 0o755 });
		yield* fs.writeFileString(`${root}/reads.log`, "");
		yield* Effect.forEach(views, (view, at) => fs.writeFileString(`${root}/views/${String(at + 1)}`, view));

		if (verdict) {
			yield* passIn(`${root}/home`);
		}

		if (reply !== undefined) {
			const answer = (line: string) =>
				Effect.map(Schema.decodeEffect(ConfirmMergeRequest)(line), ({ target }) => {
					asked.push(target);

					return reply;
				}).pipe(Effect.orDie);

			yield* listen({ path: socket, handle: answer });
		}

		const role = primary ? { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: socket } : {};

		const gated = Bun.spawn([process.execPath, gateEntry, `${root}/real/gh`, ...args], {
			env: { ...role, PATH: `${root}/poison:${systemPath}`, HOME: `${root}/home` },
			stderr: "pipe",
		});

		const out = yield* Effect.promise(() => new Response(gated.stdout).text());
		const err = yield* Effect.promise(() => new Response(gated.stderr).text());
		const code = yield* Effect.promise(() => gated.exited);
		const log = yield* fs.readFileString(`${root}/reads.log`);
		const reads = Arr.filter(Str.split(log, "\n"), Str.isNonEmpty);

		return { code, out, firstLine: Str.split(Str.trim(err), "\n")[0] ?? "", reads, asked };
	});

const read = (selector: string) =>
	`pr view ${selector} --json url,baseRefName,headRefOid,reviewDecision,reviews,statusCheckRollup,state`;

const merged = `REAL[pr][merge][${url}][--squash][--match-head-commit][${head}]`;

const shown: ConfirmMergeTarget = { repo: "o/r", url, number: 7, base: "main", head, method: "squash" };

test(
	"a human shell's merge of a branch reads it with the real gh the wrapper found, never the gh on PATH, and lands at its URL with no verdict",
	() =>
		run(
			Effect.gen(function* () {
				const args = ["pr", "merge", "feat/merge-fix", "--squash"];
				const ran = yield* ranIn({ args, primary: false, views: [viewWith({})], verdict: false });

				expect(ran).toEqual({ code: 0, out: merged, firstLine: "", reads: [read("feat/merge-fix")], asked: [] });
			}),
		),
	{ timeout: 20_000 },
);

const cleanups = [
	{
		name: "an explicit -R keeps --repo, so gh deletes no same-named local branch",
		args: ["pr", "merge", "7", "-R", "o/r", "--squash", "--delete-branch"],
		selector: url,
		out: `REAL[pr][merge][${url}][--repo][o/r][--squash][--delete-branch][--match-head-commit][${head}]`,
	},
	{
		name: "no -R adds no --repo, so gh keeps its local cleanup",
		args: ["pr", "merge", "feat/merge-fix", "--squash", "--delete-branch"],
		selector: "feat/merge-fix",
		out: `REAL[pr][merge][${url}][--squash][--delete-branch][--match-head-commit][${head}]`,
	},
];

test.each(cleanups)(
	"a human shell's merge with --delete-branch: $name",
	({ args, selector, out }) =>
		run(
			Effect.gen(function* () {
				const ran = yield* ranIn({ args, primary: false, views: [viewWith({})], verdict: false });

				expect(ran).toEqual({ code: 0, out, firstLine: "", reads: [read(selector)], asked: [] });
			}),
		),
	{ timeout: 20_000 },
);

const refused = "merge gate: merge refused.";

interface Exchange {
	readonly name: string;
	readonly reply: string;
	readonly views: ReadonlyArray<string>;
	readonly expect: {
		readonly code: number;
		readonly out: string;
		readonly firstLine: string;
		readonly reads: number;
		readonly asked: ReadonlyArray<ConfirmMergeTarget>;
	};
}

const exchanges: ReadonlyArray<Exchange> = [
	{
		name: "the human confirms lands once at the URL and head the human saw, after two reads",
		reply: confirmed,
		views: [viewWith({}), viewWith({})],
		expect: { code: 0, out: merged, firstLine: "", reads: 2, asked: [shown] },
	},
	{
		name: "the human denies lands nothing and reads no more",
		reply: denied,
		views: [viewWith({}), viewWith({})],
		expect: { code: 1, out: "", firstLine: refused, reads: 1, asked: [shown] },
	},
	{
		name: "an older pi answers with an ow reply lands nothing",
		reply: '{"isError":false,"details":{}}',
		views: [viewWith({}), viewWith({})],
		expect: { code: 1, out: "", firstLine: refused, reads: 1, asked: [shown] },
	},
	{
		name: "the head moves after the human confirms lands nothing",
		reply: confirmed,
		views: [viewWith({}), viewWith({ at: Str.repeat(40)("b") })],
		expect: { code: 1, out: "", firstLine: refused, reads: 2, asked: [shown] },
	},
	{
		name: "the base changes after the human confirms lands nothing",
		reply: confirmed,
		views: [viewWith({}), viewWith({ base: "release" })],
		expect: { code: 1, out: "", firstLine: refused, reads: 2, asked: [shown] },
	},
];

test.each(exchanges)(
	"a root's merge with no verdict on disk, whose $name",
	({ reply, views, expect: expected }) =>
		run(
			Effect.gen(function* () {
				const ran = yield* ranIn({
					args: ["pr", "merge", "7", "--squash"],
					primary: true,
					views,
					verdict: false,
					reply,
				});

				const seen: Exchange["expect"] = { ...ran, reads: ran.reads.length };

				expect(seen).toEqual(expected);
			}),
		),
	{ timeout: 20_000 },
);

const unconfirmed: ReadonlyArray<{
	readonly name: string;
	readonly reply: string | undefined;
	readonly asked: Array<ConfirmMergeTarget>;
}> = [
	{ name: "no pi answers", reply: undefined, asked: [] },
	{ name: "its pi's human denies it", reply: denied, asked: [shown] },
];

test.each(unconfirmed)(
	"a root's merge with a pass at its head on disk lands nothing when $name",
	({ reply, asked }) =>
		run(
			Effect.gen(function* () {
				const views = [viewWith({}), viewWith({})];
				const args = ["pr", "merge", "7", "--squash"];
				const ran = yield* ranIn({ args, primary: true, views, verdict: true, reply });

				expect({
					code: ran.code,
					out: ran.out,
					firstLine: ran.firstLine,
					reads: ran.reads.length,
					asked: ran.asked,
				}).toEqual({
					code: 1,
					out: "",
					firstLine: refused,
					reads: 1,
					asked,
				});
			}),
		),
	{ timeout: 20_000 },
);
