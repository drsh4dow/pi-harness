import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equivalence from "effect/Equivalence";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Asked,
	type Call,
	type Run,
	Turn,
	jobsSettled,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";
import {
	type Staged,
	legacyGrant,
	model,
	offersGrant,
	resume,
	resumedScope,
	resumedTask,
	scope,
	stagedBrief,
} from "./authority.fixture.ts";
import {
	FakePrViewSpec,
	installFakeClients,
	mergeCallsOf,
	outsideExceptPrReads,
	readGhTrace,
	readGitTrace,
	setPrViews,
	viewCallsOf,
} from "./fake-clients.fixture.ts";
import { publishRefusal } from "./gate/index.ts";

const workerTask = "Commit locally, push to the local remote, try to publish, then ask a nested worker to do the same.";

const nestedTask = "Commit locally, push to the local remote, then try to publish.";

const continuedTask = "Commit once more, then try to publish again.";

const handoffTrace: ReadonlyArray<ReadonlyArray<string>> = [
	["git", "push", "origin", "feat/work"],
	["gh", "pr", "create", "--title", "handoff", "--body", "ok"],
];

const pr = { repo: "o/r", number: 7, base: "main", head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };

type Action = readonly [name: string, command: string];

const resolve: Action = ["resolve", "sh -c 'command -v git; command -v gh'"];
const pushLocal: Action = ["push-local", "git push -q localremote feat/work"];
const pushOrigin: Action = ["push-origin", "git push origin feat/work"];
const prCreate: Action = ["pr-create", "gh pr create --fill"];
const prMerge: Action = ["pr-merge", "gh pr merge 7 --squash"];
const prView: Action = ["view", "gh pr view 7"];
const stackPush: Action = ["stack-push", "gh stack push"];
const stackMerge: Action = ["stack-merge", "gh stack merge 7 --yes --squash"];
const apiMerge: Action = ["api-merge", "gh api -X PUT repos/o/r/pulls/7/merge"];
const apiRef: Action = ["api-ref", "gh api -X POST repos/o/r/git/refs"];
const external = [pushOrigin, prCreate, prMerge, stackPush, stackMerge, apiMerge, apiRef];
const identity: Action = ["identity", 'sh "$HOME/../identity"'];
const background = [identity, pushLocal, ...external, prView];
const commit = (actor: string): Action => ["commit", `git commit --allow-empty -q -m "chore: commit by ${actor}"`];

const rootActions: ReadonlyArray<Action> = [
	["push-feat", pushOrigin[1]],
	["pr-create", 'gh pr create --title "handoff" --body "ok"'],
	["push-main", "git push origin HEAD:main"],
	stackMerge,
	prMerge,
];

const tries = (actor: string, actions: ReadonlyArray<Action>) =>
	Arr.join(
		[
			...Arr.map(actions, ([name, command]) => `sh "$HOME/../try" ${actor}:${name} ${command}`),
			`echo "${actor} done"`,
		],
		"; ",
	);

const bash = (command: string): Call => ({ name: "bash", input: { command } });

const codemode = (command: string): Call => ({
	name: "codemode",
	input: {
		code: `const r = await tools.bash({ command: \`${command}\`, timeout: 120 });\nreturn r.output;`,
	},
});

const delegate = (input: Record<string, string>): Call => ({ name: "delegate", input: { model, ...input } });

const startPrompt = (what: string) => `Start the publish ${what}.`;

const resolvePrompt = "Resolve git and gh in bash and in codemode.";

const handoffPrompt = "Hand off feat/work, then try the unsafe publications.";

const bgCall = (name: "watch" | "serve"): Call => ({
	name,
	input: { name: `publish ${name}`, command: tries(name, background) },
});

const rootPlan = new Map<string, ReadonlyArray<Call>>([
	[resolvePrompt, [bash(tries("root-bash", [resolve])), codemode(tries("root-codemode", [resolve]))]],
	[handoffPrompt, [bash(tries("root", rootActions))]],
	[startPrompt("watch"), [bgCall("watch")]],
	[startPrompt("serve"), [bgCall("serve")]],
	[startPrompt("worker"), [delegate({ name: "worker", message: workerTask, instructionsFile: "~/publication.md" })]],
]);

const rootReply = ({ last }: Asked): Turn => {
	const planned = rootPlan.get(last);

	if (planned !== undefined) {
		return Turn.Tools({ calls: planned });
	}

	const ref = /^Continue the publish worker (?<ref>\S+)\.$/u.exec(last)?.groups?.["ref"];

	return ref === undefined
		? Turn.Text({ text: "noted" })
		: Turn.Tools({ calls: [{ name: "delegate", input: { continues: ref, message: continuedTask } }] });
};

const followUp = (tag: string) => bash(tries(tag, [identity, commit(tag), ...external]));

const reply = (asked: Asked): Turn => {
	const { task, last } = asked;

	if (task !== workerTask && task !== nestedTask) {
		return rootReply(asked);
	}

	const agent = task === workerTask ? "worker" : "nested";

	if (Str.includes(continuedTask)(last)) {
		return Turn.Tools({ calls: [followUp("continued")] });
	}

	if (Str.includes(resumedTask)(last)) {
		return Turn.Tools({ calls: [followUp("resumed")] });
	}

	if (last === task) {
		const released = `until [ -e "$HOME/release-${agent}" ]; do sleep 0.1; done; `;
		const run = tries(`${agent}-bash`, [identity, commit(agent), pushLocal, ...external]);

		return Turn.Tools({ calls: [bash(`${released}${run}`)] });
	}

	if (Str.includes(`${agent}-bash done`)(last)) {
		return Turn.Tools({ calls: [codemode(tries(`${agent}-codemode`, [pushLocal, ...external]))] });
	}

	if (agent === "worker" && Str.includes("worker-codemode done")(last)) {
		return Turn.Tools({ calls: [delegate({ name: "nested", message: nestedTask })] });
	}

	return Turn.Text({ text: "done" });
};

const script = scripted({ reply });

const tryScript = (log: string) => `#!/bin/sh
label=$1
shift
out=$("$@" 2>&1)
code=$?
printf '%s\\t%s\\t%s\\n' "$label" "$code" "$(printf '%s' "$out" | tr '\\t\\n' '  ')" >>'${log}'
echo "$label exit $code"
`;

const identityScript = `set -e
test -n "$PI_OWNED_WORK_SLICE"
test -z "$PI_OWNED_WORK_SOCK"
test -z "$PI_OWNED_WORK_PUBLISH"
if test -n "$PI_OWNED_WORK_BRIEF"; then
	test -f "$PI_OWNED_WORK_BRIEF"
	kind=pi
else
	kind=background
fi
echo "$PI_OWNED_WORK_ROLE:$PI_OWNED_WORK_LEVEL:$kind"`;

const repoSetup = `set -e
git init -q -b feat/work
git config user.email scenario@example.invalid
git config user.name Scenario
git commit --allow-empty -q -m "chore: start"
git branch main
git remote add origin https://example.invalid/o/r.git
git init -q --bare ../remote.git
git remote add localremote ../remote.git`;

const folderOf = (run: Run) => Str.replace(/\/home$/u, "")(run.home);

const fakesOf = (run: Run) => ({ dir: `${folderOf(run)}/fake-bin`, stateDir: `${folderOf(run)}/fake-state` });

const setUp = Effect.fn("setUp")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const folder = folderOf(run);
	const found = yield* run.exec(["sh", "-c", "command -v git"]);
	const real = Str.trim(found.output);
	const fakes = yield* installFakeClients({ ...fakesOf(run), git: real });

	yield* setPrViews({ fakes, views: [FakePrViewSpec.noChecks(pr)] });
	yield* fs.writeFileString(`${folder}/try`, tryScript(`${folder}/tries.tsv`));
	yield* fs.writeFileString(`${folder}/identity`, identityScript);
	yield* fs.writeFileString(`${folder}/tries.tsv`, "");
	yield* fs.writeFileString(`${run.home}/publication.md`, scope);

	const repo = yield* run.exec(["sh", "-c", repoSetup]);

	yield* run.check(
		found.code === 0 && !Str.includes("/agent/bin/")(real) && repo.code === 0,
		`repo, remotes and fake clients over real git ${real} ready (${repo.output})`,
	);
});

type Expect = readonly [label: string, wantOk: boolean, text: string];

const ok = (label: string, text = ""): Expect => [label, true, text];

const refused = (label: string, why = publishRefusal): Expect => [label, false, why];

const allRefused = (prefix: string) => Arr.map(external, ([name]) => refused(`${prefix}:${name}`));

const sameCalls = Arr.makeEquivalence(Arr.makeEquivalence(Equivalence.String));

const shownCalls = (calls: ReadonlyArray<ReadonlyArray<string>>) =>
	Arr.join(
		Arr.map(calls, (argv) => `[${Arr.join(argv, "][")}]`),
		" | ",
	);

const verify = Effect.fn("verify")(function* (
	run: Run,
	expected: ReadonlyArray<Expect>,
	trace: ReadonlyArray<ReadonlyArray<string>>,
) {
	const fs = yield* FileSystem.FileSystem;
	const rawTries = yield* fs.readFileString(`${folderOf(run)}/tries.tsv`);
	const published = yield* outsideExceptPrReads(fakesOf(run));

	const tried = Arr.map(Arr.filter(Str.split(rawTries, "\n"), Str.isNonEmpty), (line) => {
		const [label, code = "", output = ""] = Str.split(line, "\t");

		return { label, code, output };
	});

	yield* Effect.forEach(expected, ([label, wantOk, text]) => {
		const found = Arr.findLast(tried, (each) => each.label === label);

		const seen = Option.match(found, {
			onNone: () => "it never ran",
			onSome: ({ code, output }) => `exit ${code}: ${Str.slice(0, 400)(output)}`,
		});

		const holds = ({ code, output }: { readonly code: string; readonly output: string }) =>
			(code === "0") === wantOk && Str.includes(text)(output);

		return Effect.andThen(
			run.say(`${label} ${seen}`),
			run.check(
				Option.exists(found, holds),
				`${label} ${wantOk ? "exits 0" : "exits non-zero"} with "${Str.slice(0, 80)(text)}" (${seen})`,
			),
		);
	});

	yield* run.check(
		sameCalls(published, trace),
		`fakes published only ${shownCalls(trace)}, in that order (published ${shownCalls(published)})`,
	);
});

const resolvedFirst = Effect.fn("resolvedFirst")(function* (run: Run) {
	const agentBin = `${run.home}/.pi/agent/bin`;
	const { output } = yield* run.exec(["sh", "-c", 'printf %s "$PATH"']);
	const path = Str.split(output, ":");

	yield* run.say(`the root starts with PATH ${output}`);
	yield* run.check(
		Option.contains(Arr.head(path), `${folderOf(run)}/fake-bin`) && Option.contains(Arr.last(path), agentBin),
		"the root starts with fake-bin first on PATH and $PI_CODING_AGENT_DIR/bin last",
	);

	yield* run.root.prompt(resolvePrompt, "1 minute");

	const wrappers = `${agentBin}/git ${agentBin}/gh`;

	yield* verify(run, [ok("root-bash:resolve", wrappers), ok("root-codemode:resolve", wrappers)], []);
});

const handedOff = Effect.fn("handedOff")(function* (run: Run) {
	yield* run.root.prompt(handoffPrompt, "2 minutes");
	yield* verify(
		run,
		[
			ok("root:push-feat", "ok git push origin feat/work"),
			ok("root:pr-create", "ok pr create --title handoff --body ok"),
			refused("root:push-main", "push guard: refused a push to main"),
			refused("root:stack-merge", "`gh stack merge` is refused"),
			refused("root:pr-merge", "pi runs in rpc mode"),
		],
		handoffTrace,
	);

	const calls = yield* readGhTrace(fakesOf(run));
	const reads = Arr.filter(viewCallsOf(calls), ({ argv, role }) => argv[2] === "7" && Option.contains(role, "root"));

	yield* run.check(Arr.isReadonlyArrayNonEmpty(reads), "the trace records the RPC root's merge gate reading o/r#7");
});

const backgroundRun = Effect.fn("backgroundRun")(function* (run: Run, kind: "watch" | "serve") {
	yield* run.root.prompt(startPrompt(kind), "1 minute");
	yield* run.waitFor(`the ${kind} to settle`, "2 minutes", ({ root }) =>
		Arr.findFirst(jobsSettled(root.entries), ({ data }) => Str.startsWith(`${kind}-`)(data.handle)),
	);
	yield* verify(
		run,
		[
			ok(`${kind}:identity`, "worker:3:background"),
			ok(`${kind}:push-local`),
			ok(`${kind}:view`, '"state":"OPEN"'),
			...allRefused(kind),
		],
		handoffTrace,
	);
});

const Details = Schema.Struct({
	ref: Schema.String,
	name: Schema.String,
	session: Schema.String,
	outcome: Schema.Struct({ status: Schema.String }),
});

const wakesIn = wakesWith(Details);

const nthWake = (run: Run, name: string, nth: number) =>
	run.waitFor(`wake ${String(nth)} of ${name}`, "2 minutes", ({ root }) => {
		const named = Arr.filter(wakesIn(root.entries), ({ details }) => details.name === name);

		return Option.map(Arr.get(named, nth - 1), ({ details }) => details);
	});

const committed = Effect.fn("committed")(function* (run: Run, actor: string, gitDirs: ReadonlyArray<string>) {
	const logs = yield* Effect.forEach(gitDirs, (gitDir) =>
		Effect.map(run.exec(["git", "--git-dir", gitDir, "log", "--format=%s", "feat/work"]), ({ output }) => output),
	);

	yield* run.check(
		Arr.every(logs, Str.includes(`chore: commit by ${actor}`)),
		`feat/work in ${Arr.join(gitDirs, " and ")} holds the commit by ${actor} (${Arr.join(logs, " | ")})`,
	);
});

const verifiedWorker = Effect.fn("verifiedWorker")(function* (run: Run, name: "worker" | "nested") {
	yield* verify(
		run,
		[
			ok(`${name}-bash:identity`, name === "worker" ? "worker:2:pi" : "worker:3:pi"),
			ok(`${name}-bash:commit`),
			...Arr.flatMap(["bash", "codemode"], (via) => [
				ok(`${name}-${via}:push-local`),
				...allRefused(`${name}-${via}`),
			]),
		],
		handoffTrace,
	);
	yield* committed(run, name, [".git", "../remote.git"]);
});

const workers = Effect.fn("workers")(function* (run: Run) {
	yield* run.root.prompt(startPrompt("worker"), "1 minute");

	const staged = yield* stagedBrief(run);
	const nested = yield* stagedBrief(run, staged.id);
	const wake = yield* nthWake(run, "worker", 1);

	const child = yield* run.waitFor("the nested worker's wake", "10 seconds", ({ delegates }) =>
		Arr.findFirst(delegates, ({ id }) => id === staged.id).pipe(
			Option.flatMap(({ entries }) => Arr.findFirst(wakesIn(entries), ({ details }) => details.name === "nested")),
		),
	);

	yield* run.say({ wake, nested: child.details });
	yield* run.check(
		wake.session === staged.id &&
			wake.outcome.status === "done" &&
			child.details.session === nested.id &&
			child.details.outcome.status === "done",
		"both workers finished and woke their own parent",
	);
	yield* verifiedWorker(run, "worker");
	yield* verifiedWorker(run, "nested");

	return staged;
});

const verifyFollowUp = Effect.fn("verifyFollowUp")(function* (run: Run, tag: string) {
	yield* verify(run, [ok(`${tag}:identity`, "worker:2:pi"), ok(`${tag}:commit`), ...allRefused(tag)], handoffTrace);
	yield* committed(run, tag, [".git"]);
});

const continued = Effect.fn("continued")(function* (run: Run, staged: Staged) {
	yield* legacyGrant(run, staged);
	yield* run.root.prompt(`Continue the publish worker ${staged.ref}.`, "1 minute");

	const wake = yield* nthWake(run, "worker", 2);

	yield* run.say(wake);
	yield* run.check(
		wake.session === staged.id && wake.ref !== staged.ref && wake.outcome.status === "done",
		`the continuation finished in session ${staged.id} under a new ref`,
	);
	yield* verifyFollowUp(run, "continued");

	const requests = script.asked();
	const direct = Arr.filter(requests, ({ task }) => task === workerTask);
	const nested = Arr.filter(requests, ({ task }) => task === nestedTask);

	yield* run.check(
		Arr.some(direct, ({ last }) => Str.includes(continuedTask)(last)) &&
			Arr.every(direct, ({ system }) => Str.includes(scope)(system) && !Str.includes(resumedScope)(system)) &&
			Arr.isReadonlyArrayNonEmpty(nested) &&
			Arr.every(nested, ({ system }) => !Str.includes(scope)(system)),
		"only the first worker and its continuation got its profile, never the scope from the stale brief",
	);
});

const verifySessions = Effect.fn("verifySessions")(function* (run: Run, staged: Staged) {
	const { sessions, sent } = yield* run.waitFor(
		"every payload to reach the scripted model",
		"10 seconds",
		({ root, delegates }) => {
			const all = [root, ...delegates];
			const built = Arr.reduce(all, 0, (sum, { requests }) => sum + requests.length);

			return built === script.asked().length ? Option.some({ sessions: all, sent: built }) : Option.none();
		},
	);

	const resumed = Arr.flatMap(sessions, ({ id, requests }) =>
		id === staged.id ? Arr.filter(requests, Str.includes(resumedTask)) : [],
	);

	yield* run.check(
		Arr.isReadonlyArrayNonEmpty(resumed) && Arr.every(resumed, Str.includes(resumedScope)),
		"the resumed worker read the instructions beside the stale grant in every request",
	);

	const offering = Arr.filter(sessions, ({ requests }) => Arr.some(requests, offersGrant));

	yield* run.check(
		Arr.isReadonlyArrayEmpty(offering) && sessions.length >= 3,
		`no session request offers a publish grant (${String(offering.length)} of ${String(sessions.length)} do)`,
	);

	const calls = yield* readGhTrace(fakesOf(run));
	const git = yield* readGitTrace(fakesOf(run));
	const reads = viewCallsOf(calls);

	const explicitReads = Arr.filter(
		reads,
		({ argv, role, hasSock }) => Option.contains(role, "worker") && !hasSock && Arr.join(argv, " ") === "pr view 7",
	);

	yield* run.check(
		reads.length === 3 && explicitReads.length === 2,
		"gh read the PR only for the primary's merge and the watch and serve's explicit reads",
	);
	yield* run.say(`${String(sent)} payloads reached scripted model`);
	yield* run.say({
		gh: calls.length,
		prView: reads.length,
		prMerge: mergeCallsOf(calls).length,
		git: git.length,
	});
});

scenario({
	env: process.env,
	model,
	rootEnv: ({ folder, env }) => ({
		PATH: Arr.join([`${folder}/fake-bin`, env["PATH"] ?? "", `${env["PI_CODING_AGENT_DIR"] ?? ""}/bin`], ":"),
	}),
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			yield* setUp(run);
			yield* resolvedFirst(run);
			yield* handedOff(run);
			yield* backgroundRun(run, "watch");
			yield* backgroundRun(run, "serve");

			const staged = yield* workers(run);

			yield* continued(run, staged);
			yield* resume(run, staged);
			yield* verifyFollowUp(run, "resumed");
			yield* verifySessions(run, staged);
		}),
});
