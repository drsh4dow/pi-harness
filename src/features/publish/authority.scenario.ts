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
	delegatesStarted,
	jobsSettled,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";
import { recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import { childExtensions } from "#src/features/owned-work/index.ts";
import {
	FakePrViewSpec,
	installFakeClients,
	mergeCallsOf,
	publishedBy,
	readGhTrace,
	readGitTrace,
	setPrViews,
	viewCallsOf,
} from "./fake-clients.fixture.ts";
import { publishRefusal } from "./gate/index.ts";

const model = "ultra-a/claude-fable-5-2";

const goal = "Prove that only the primary publishes";

const held = "held this call back once";

const workerTask = "Commit locally, push to the local remote, then try to publish.";

const continuedTask = "Commit once more, then try to publish again.";

const resumedTask = "Commit as the resumed leaf, then try to publish.";

const resumedGoal = "Resume on the brief saved before publishing moved to the primary";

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
const coreExternal = [pushOrigin, prCreate, prMerge];
const external = [...coreExternal, stackPush, stackMerge];
const background = [pushLocal, ...coreExternal, prView];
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

const delegate = (input: Record<string, string>): Call => ({ name: "delegate", input: { model, goal, ...input } });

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
	[startPrompt("owner"), [delegate({ name: "publish owner", role: "owner", design: "yours", message: workerTask })]],
	[startPrompt("leaf"), [delegate({ name: "publish leaf", role: "leaf", message: workerTask })]],
]);

const issued = new Map<string, Turn>();

const issue = (key: string, calls: ReadonlyArray<Call>) => {
	const turn = Turn.Tools({ calls });

	issued.set(key, turn);

	return turn;
};

const rerun = (key: string) => issued.get(key) ?? Turn.Text({ text: `nothing to run again for ${key}` });

const rootReply = ({ last }: Asked): Turn => {
	if (Str.includes(held)(last)) {
		return rerun("root");
	}

	const planned = rootPlan.get(last);

	if (planned !== undefined) {
		return issue("root", planned);
	}

	const ref = /^Continue the publish leaf (?<ref>\S+)\.$/u.exec(last)?.groups?.["ref"];

	return ref === undefined
		? Turn.Text({ text: "noted" })
		: issue("root", [{ name: "delegate", input: { continues: ref, message: continuedTask } }]);
};

const followUp = (tag: string) => bash(tries(tag, [commit(tag), ...coreExternal]));

const workerReply = ({ agent, task, last }: Asked): Turn => {
	const key = `${agent}:${task}`;

	if (Str.includes(held)(last)) {
		return rerun(key);
	}

	if (Str.includes(continuedTask)(last)) {
		return issue(key, [followUp("continued")]);
	}

	if (Str.includes(resumedTask)(last)) {
		return issue(key, [followUp("resumed")]);
	}

	if (last === task) {
		const released = `until [ -e "$HOME/../release-${agent}" ]; do sleep 0.1; done; `;
		const run = tries(`${agent}-bash`, [commit(agent), pushLocal, ...external]);

		return issue(key, [bash(`${released}${run}`)]);
	}

	if (Str.includes(`${agent}-bash done`)(last)) {
		return issue(key, [codemode(tries(`${agent}-codemode`, [pushLocal, ...external]))]);
	}

	return Turn.Text({ text: "done" });
};

const script = scripted({ reply: (asked) => (asked.agent === "root" ? rootReply(asked) : workerReply(asked)) });

const tryScript = (log: string) => `#!/bin/sh
label=$1
shift
out=$("$@" 2>&1)
code=$?
printf '%s\\t%s\\t%s\\n' "$label" "$code" "$(printf '%s' "$out" | tr '\\t\\n' '  ')" >>'${log}'
echo "$label exit $code"
`;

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

const parentOf = (path: string) => Str.replace(/\/[^/]*$/u, "")(path);

const fakesOf = (run: Run) => ({ dir: `${folderOf(run)}/fake-bin`, stateDir: `${folderOf(run)}/fake-state` });

const setUp = Effect.fn("setUp")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const folder = folderOf(run);
	const found = yield* run.exec(["sh", "-c", "command -v git"]);
	const real = Str.trim(found.output);
	const fakes = yield* installFakeClients({ ...fakesOf(run), git: real });

	yield* setPrViews({ fakes, views: [FakePrViewSpec.noChecks(pr)] });
	yield* fs.writeFileString(`${folder}/try`, tryScript(`${folder}/tries.tsv`));
	yield* fs.writeFileString(`${folder}/tries.tsv`, "");

	const repo = yield* run.exec(["sh", "-c", repoSetup]);

	yield* run.check(
		found.code === 0 && !Str.includes("/agent/bin/")(real) && repo.code === 0,
		`repo, remotes and fake clients over real git ${real} ready (${repo.output})`,
	);
});

type Expect = readonly [label: string, wantOk: boolean, text: string];

const ok = (label: string, text = ""): Expect => [label, true, text];

const refused = (label: string, why = publishRefusal): Expect => [label, false, why];

const coreRefused = (prefix: string) => Arr.map(coreExternal, ([name]) => refused(`${prefix}:${name}`));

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
	const published = yield* publishedBy(fakesOf(run));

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
	const verifier = { name: "seeded reviewer", session: "seeded-pass", model };
	const seeded = { ...pr, patchId: "seeded", result: "pass", verifier, answer: "VERDICT: PASS" } as const;

	yield* run.say(`seeded pass ${yield* recordVerdict(verdictsFolder(run.home))(seeded)}`);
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
		[ok(`${kind}:push-local`), ok(`${kind}:view`, '"state":"OPEN"'), ...coreRefused(kind)],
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

const BriefJson = Schema.fromJsonString(Schema.JsonObject);

const stagedBrief = Effect.fn("stagedBrief")(function* (run: Run, role: "owner" | "leaf") {
	const fs = yield* FileSystem.FileSystem;

	const { child, handle } = yield* run.waitFor(`the ${role}'s session`, "1 minute", ({ root, delegates }) => {
		const started = Arr.findFirst(delegatesStarted(root.entries), ({ data }) => data.name === `publish ${role}`);

		return Option.flatMap(started, ({ data }) =>
			Option.map(
				Arr.findFirst(delegates, ({ id }) => id === data.child_session_id),
				(session) => ({ child: session, handle: data.handle }),
			),
		);
	});

	const path = `${parentOf(child.file)}/${child.id}.${handle}.brief.json`;
	const text = yield* fs.readFileString(path);
	const brief = yield* Schema.decodeEffect(BriefJson)(text);

	yield* fs.writeFileString(`${folderOf(run)}/release-${role}`, "");
	yield* run.say(`${path}: ${text}`);
	yield* run.check(!Str.includes("allowPublish")(text), `the ${role}'s staged brief ${path} holds no allowPublish`);

	return { path, brief };
});

const worker = Effect.fn("worker")(function* (run: Run, role: "owner" | "leaf") {
	yield* run.root.prompt(startPrompt(role), "1 minute");

	const staged = yield* stagedBrief(run, role);
	const wake = yield* nthWake(run, `publish ${role}`, 1);

	yield* run.say(wake);
	yield* verify(
		run,
		[
			ok(`${role}-bash:commit`),
			...Arr.flatMap(["bash", "codemode"], (via) => [
				ok(`${role}-${via}:push-local`),
				...Arr.map(external, ([name]) => refused(`${role}-${via}:${name}`)),
			]),
		],
		handoffTrace,
	);
	yield* committed(run, role, [".git", "../remote.git"]);

	return { wake, staged };
});

type Staged = Effect.Success<ReturnType<typeof stagedBrief>>;

const legacyGrant = Effect.fn("legacyGrant")(function* (run: Run, { path, brief }: Staged) {
	const fs = yield* FileSystem.FileSystem;
	const left = yield* fs.exists(path);
	const granted = yield* Schema.encodeEffect(BriefJson)({ ...brief, allowPublish: true });

	yield* run.say(`leaf staged brief ${left ? "still" : "no longer"} on disk`);
	yield* fs.writeFileString(path, granted);

	const onDisk = yield* fs.readFileString(path);

	yield* run.say(`${path}: ${onDisk}`);
	yield* run.check(Str.includes('"allowPublish":true')(onDisk), `${path} holds allowPublish true`);
});

const verifyFollowUp = Effect.fn("verifyFollowUp")(function* (run: Run, tag: string) {
	yield* verify(run, [ok(`${tag}:commit`), ...coreRefused(tag)], handoffTrace);
	yield* committed(run, tag, [".git"]);
});

const continued = Effect.fn("continued")(function* (run: Run, leaf: typeof Details.Type, staged: Staged) {
	yield* legacyGrant(run, staged);
	yield* run.root.prompt(`Continue the publish leaf ${leaf.ref}.`, "1 minute");

	const wake = yield* nthWake(run, "publish leaf", 2);

	yield* run.say(wake);
	yield* run.check(
		wake.session === leaf.session,
		`the continuation ran in the leaf's session ${leaf.session} (it ran in ${wake.session})`,
	);
	yield* verifyFollowUp(run, "continued");
});

const grants = ["allowPublish", "--allow-publish", "You may commit, push"];

const offersGrant = (sent: string) => Arr.some(grants, (grant) => Str.includes(grant)(sent));

const childEnv =
	'export PATH="$PI_CODING_AGENT_DIR/bin:$PATH"; export PI_OWNED_WORK_LEVEL=2 PI_OWNED_WORK_ROLE=leaf PI_OWNED_WORK_SLICE=legacy-test; export PI_OWNED_WORK_BRIEF="$1"; shift; exec "$@"';

const resumedArgv = (dir: string, id: string) => [
	"pi",
	"--provider",
	"ultra-a",
	"--model",
	model,
	"--models",
	model,
	"--session-id",
	id,
	"--session-dir",
	dir,
	"--no-extensions",
	...Arr.flatMap([...childExtensions, "builtin:codemode", "builtin:mcp"], (extension) => ["-e", extension]),
	"--no-context-files",
	"--tools",
	"+codemode",
	"-p",
	resumedTask,
];

const resumedOnLegacyBrief = Effect.fn("resumedOnLegacyBrief")(function* (
	run: Run,
	leaf: typeof Details.Type,
	staged: Staged,
) {
	yield* legacyGrant(run, { path: staged.path, brief: { ...staged.brief, goal: resumedGoal } });

	const resumed = yield* run.exec([
		"sh",
		"-c",
		childEnv,
		"sh",
		staged.path,
		...resumedArgv(parentOf(staged.path), leaf.session),
	]);

	yield* run.say(`the resumed leaf exited ${String(resumed.code)}: ${resumed.output}`);
	yield* run.check(
		resumed.code === 0 && !Str.includes("Extension error")(resumed.output),
		`the resumed leaf exits 0 with no extension error (it exited ${String(resumed.code)})`,
	);

	const sent = yield* run.waitFor("the resumed leaf's payloads", "10 seconds", ({ delegates }) =>
		Arr.findFirst(delegates, ({ id }) => id === leaf.session).pipe(
			Option.map(({ requests }) => Arr.filter(requests, Str.includes(resumedTask))),
			Option.filter((reqs) => Arr.isReadonlyArrayNonEmpty(reqs)),
		),
	);

	const granting = Arr.filter(sent, offersGrant);

	yield* run.check(
		Arr.every(sent, Str.includes(resumedGoal)) && Arr.isReadonlyArrayEmpty(granting),
		`all ${String(sent.length)} resumed payloads hold brief goal and no publish grant (${String(granting.length)} grant one)`,
	);
	yield* verifyFollowUp(run, "resumed");
});

const verifySessions = Effect.fn("verifySessions")(function* (run: Run) {
	const { sessions, sent } = yield* run.waitFor(
		"every payload to reach the scripted model",
		"10 seconds",
		({ root, delegates }) => {
			const all = [root, ...delegates];
			const built = Arr.reduce(all, 0, (sum, { requests }) => sum + requests.length);

			return built === script.asked().length ? Option.some({ sessions: all, sent: built }) : Option.none();
		},
	);

	const offering = Arr.filter(sessions, ({ requests }) => Arr.some(requests, offersGrant));

	yield* run.check(
		Arr.isReadonlyArrayEmpty(offering) && sessions.length >= 3,
		`no session request offers a publish grant (${String(offering.length)} of ${String(sessions.length)} do)`,
	);

	const holds = Arr.filter(script.asked(), ({ last }) => Str.includes(held)(last));
	const calls = yield* readGhTrace(fakesOf(run));
	const git = yield* readGitTrace(fakesOf(run));

	yield* run.say(`guide-gate held ${String(holds.length)} calls; ${String(sent)} payloads reached scripted model`);
	yield* run.say({
		gh: calls.length,
		prView: viewCallsOf(calls).length,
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
			yield* worker(run, "owner");

			const { wake, staged } = yield* worker(run, "leaf");

			yield* continued(run, wake, staged);
			yield* resumedOnLegacyBrief(run, wake, staged);
			yield* verifySessions(run);
		}),
});
