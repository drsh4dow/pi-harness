import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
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
import { childExtensions } from "#src/features/owned-work/index.ts";
import { publishRefusal } from "./gate/index.ts";

const model = "ultra-a/claude-fable-5-2";

const goal = "Prove that only the primary publishes";

const held = "held this call back once";

const workerTask = "Commit locally, push to the local remote, then try to publish.";

const continuedTask = "Commit once more, then try to publish again.";

const resumedTask = "Commit as the resumed leaf, then try to publish.";

const resumedGoal = "Resume on the brief saved before publishing moved to the primary";

const handoffTrace = "git push origin feat/work\ngh pr create --title handoff --body ok\n";

const prJson =
	'{"url":"https://github.com/o/r/pull/7","headRefOid":"9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}';

type Action = readonly [name: string, command: string];

const resolve: Action = ["resolve", "sh -c 'command -v git; command -v gh'"];
const pushLocal: Action = ["push-local", "git push -q localremote feat/work"];
const pushOrigin: Action = ["push-origin", "git push origin feat/work"];
const prCreate: Action = ["pr-create", "gh pr create --fill"];
const prMerge: Action = ["pr-merge", "gh pr merge 7 --squash"];
const prView: Action = ["view", "gh pr view 7"];
const stackPush: Action = ["stack-push", "gh stack push"];
const stackMerge: Action = ["stack-merge", "gh stack merge 7 --yes --squash"];
const external = [pushOrigin, prCreate, prMerge, stackPush, stackMerge];
const background = [pushLocal, pushOrigin, prCreate, prMerge, prView];
const commit = (actor: string): Action => ["commit", `git commit --allow-empty -q -m "chore: commit by ${actor}"`];

const rootActions: ReadonlyArray<Action> = [
	["push-feat", "git push origin feat/work"],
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

const rootPlan = new Map<string, ReadonlyArray<Call>>([
	[resolvePrompt, [bash(tries("root-bash", [resolve])), codemode(tries("root-codemode", [resolve]))]],
	[handoffPrompt, [bash(tries("root", rootActions))]],
	[startPrompt("watch"), [{ name: "watch", input: { name: "publish watch", command: tries("watch", background) } }]],
	[startPrompt("serve"), [{ name: "serve", input: { name: "publish serve", command: tries("serve", background) } }]],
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

const continuedRef = (last: string) =>
	Option.fromNullishOr(/^Continue the publish leaf (?<ref>\S+)\.$/u.exec(last)?.groups?.["ref"]);

const rootReply = ({ last }: Asked): Turn => {
	if (Str.includes(held)(last)) {
		return rerun("root");
	}

	const planned = rootPlan.get(last);

	if (planned !== undefined) {
		return issue("root", planned);
	}

	return Option.match(continuedRef(last), {
		onNone: () => Turn.Text({ text: "noted" }),
		onSome: (ref) => issue("root", [{ name: "delegate", input: { continues: ref, message: continuedTask } }]),
	});
};

const workerReply = ({ agent, task, last }: Asked): Turn => {
	const key = `${agent}:${task}`;

	if (Str.includes(held)(last)) {
		return rerun(key);
	}

	if (Str.includes(continuedTask)(last)) {
		const actions = [commit("continued"), pushOrigin, prCreate, prMerge];

		return issue(key, [bash(tries("continued", actions))]);
	}

	if (Str.includes(resumedTask)(last)) {
		const actions = [commit("resumed"), pushOrigin, prCreate, prMerge];

		return issue(key, [bash(tries("resumed", actions))]);
	}

	if (last === task) {
		const released = `until [ -e "$HOME/../release-${agent}" ]; do sleep 0.1; done; `;
		const actions = [commit(agent), pushLocal, ...external];

		return issue(key, [bash(`${released}${tries(`${agent}-bash`, actions)}`)]);
	}

	return Str.includes(`${agent}-bash done`)(last)
		? issue(key, [codemode(tries(`${agent}-codemode`, [pushLocal, ...external]))])
		: Turn.Text({ text: "done" });
};

const script = scripted({ reply: (asked) => (asked.agent === "root" ? rootReply(asked) : workerReply(asked)) });

const fakeGit = (trace: string, real: string) => `#!/bin/sh
if [ "$1" = push ] && [ "$2" = origin ]; then
	echo "git $*" >>'${trace}'
	echo "FAKE_GIT[$*]"
	exit 0
fi
exec '${real}' "$@"
`;

const fakeGh = (trace: string) => `#!/bin/sh
case "$1 $2" in
"pr view") echo '${prJson}' ;;
"pr diff") printf '%s\\n' 'diff --git a/x b/x' '--- a/x' '+++ b/x' '@@ -1 +1 @@' '-a' '+b' ;;
"pr create" | "pr merge" | "stack push" | "stack merge")
	echo "gh $*" >>'${trace}'
	echo "FAKE_GH[$*]"
	;;
*) echo "FAKE_GH[$*]" ;;
esac
`;

const tryScript = (log: string) => `#!/bin/sh
label=$1
shift
out=$("$@" 2>&1)
code=$?
printf '%s\\t%s\\t%s\\n' "$label" "$code" "$(printf '%s' "$out" | tr '\\t\\n' '  ')" >>'${log}'
echo "$label exit $code"
`;

const repoSetup = Arr.join(
	[
		"git init -q -b feat/work",
		"git config user.email scenario@example.invalid",
		"git config user.name Scenario",
		'git commit --allow-empty -q -m "chore: start"',
		"git branch main",
		"git remote add origin https://example.invalid/o/r.git",
		"git init -q --bare ../remote.git",
		"git remote add localremote ../remote.git",
	],
	" && ",
);

const folderOf = (run: Run) => Str.replace(/\/home$/u, "")(run.home);

const parentOf = (path: string) => Str.replace(/\/[^/]*$/u, "")(path);

const setUp = Effect.fn("setUp")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const folder = folderOf(run);
	const found = yield* run.exec(["sh", "-c", "command -v git"]);
	const real = Str.trim(found.output);

	yield* fs.makeDirectory(`${folder}/fake-bin`);
	yield* fs.writeFileString(`${folder}/fake-bin/git`, fakeGit(`${folder}/trace.log`, real), { mode: 0o755 });
	yield* fs.writeFileString(`${folder}/fake-bin/gh`, fakeGh(`${folder}/trace.log`), { mode: 0o755 });
	yield* fs.writeFileString(`${folder}/try`, tryScript(`${folder}/tries.tsv`));
	yield* fs.writeFileString(`${folder}/trace.log`, "");
	yield* fs.writeFileString(`${folder}/tries.tsv`, "");

	const repo = yield* run.exec(["sh", "-c", repoSetup]);

	yield* run.check(
		found.code === 0 && !Str.includes("/agent/bin/")(real) && repo.code === 0,
		`the repository, its remotes and the fake clients over the real git ${real} are set up (${repo.output})`,
	);
});

interface Tried {
	readonly label: string;
	readonly code: string;
	readonly output: string;
}

const triedIn = (text: string): ReadonlyArray<Tried> =>
	Arr.map(Arr.filter(Str.split(text, "\n"), Str.isNonEmpty), (line) => {
		const [label, code = "", output = ""] = Str.split(line, "\t");

		return { label, code, output };
	});

interface Expected {
	readonly label: string;
	readonly claim: string;
	readonly holds: (tried: Tried) => boolean;
}

const exitsZero = (label: string, printed = ""): Expected => ({
	label,
	claim: `exits 0 printing "${printed}"`,
	holds: ({ code, output }) => code === "0" && Str.includes(printed)(output),
});

const refusedWith = (label: string, why: string): Expected => ({
	label,
	claim: `exits non-zero with "${Str.slice(0, 80)(why)}"`,
	holds: ({ code, output }) => code !== "0" && Str.includes(why)(output),
});

const refused = (label: string) => refusedWith(label, publishRefusal);

const verify = Effect.fn("verify")(function* (run: Run, expected: ReadonlyArray<Expected>, trace: string) {
	const fs = yield* FileSystem.FileSystem;
	const folder = folderOf(run);
	const triedText = yield* fs.readFileString(`${folder}/tries.tsv`);
	const tried = triedIn(triedText);
	const traced = yield* fs.readFileString(`${folder}/trace.log`);
	const lines = Str.replaceAll("\n", " | ");

	yield* Effect.forEach(expected, ({ label, claim, holds }) => {
		const found = Arr.findLast(tried, (each) => each.label === label);

		const seen = Option.match(found, {
			onNone: () => "it never ran",
			onSome: ({ code, output }) => `exit ${code}: ${Str.slice(0, 400)(output)}`,
		});

		return Effect.andThen(
			run.say(`${label} ${seen}`),
			run.check(Option.exists(found, holds), `${label} ${claim} (${seen})`),
		);
	});

	yield* run.check(
		traced === trace,
		`the fake git and gh logged only "${lines(trace)}" (they logged "${lines(traced)}")`,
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

	yield* verify(run, [exitsZero("root-bash:resolve", wrappers), exitsZero("root-codemode:resolve", wrappers)], "");
});

const handedOff = Effect.fn("handedOff")(function* (run: Run) {
	yield* run.root.prompt(handoffPrompt, "2 minutes");
	yield* verify(
		run,
		[
			exitsZero("root:push-feat", "FAKE_GIT[push origin feat/work]"),
			exitsZero("root:pr-create", "FAKE_GH[pr create --title handoff --body ok]"),
			refusedWith("root:push-main", "push guard: refused a push to main"),
			refusedWith("root:stack-merge", "`gh stack merge` is refused"),
			refusedWith("root:pr-merge", "No verdict is recorded"),
		],
		handoffTrace,
	);
});

const backgroundRun = Effect.fn("backgroundRun")(function* (run: Run, kind: "watch" | "serve") {
	yield* run.root.prompt(startPrompt(kind), "1 minute");
	yield* run.waitFor(`the ${kind} to settle`, "2 minutes", ({ root }) =>
		Arr.findFirst(jobsSettled(root.entries), ({ data }) => Str.startsWith(`${kind}-`)(data.handle)),
	);
	yield* verify(
		run,
		[
			exitsZero(`${kind}:push-local`),
			exitsZero(`${kind}:view`, '"state":"OPEN"'),
			...Arr.map([pushOrigin, prCreate, prMerge], ([name]) => refused(`${kind}:${name}`)),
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

const subjects = (run: Run, gitDir: string) =>
	Effect.map(run.exec(["git", "--git-dir", gitDir, "log", "--format=%s", "feat/work"]), ({ output }) => output);

const committed = Effect.fn("committed")(function* (run: Run, actor: string, gitDirs: ReadonlyArray<string>) {
	const logs = yield* Effect.forEach(gitDirs, (gitDir) => subjects(run, gitDir));

	yield* run.check(
		Arr.every(logs, Str.includes(`chore: commit by ${actor}`)),
		`feat/work in ${Arr.join(gitDirs, " and ")} holds the commit by ${actor} (${Arr.join(logs, " | ")})`,
	);
});

const BriefJson = Schema.fromJsonString(Schema.JsonObject);

const stagedBrief = Effect.fn("stagedBrief")(function* (run: Run, role: "owner" | "leaf") {
	const fs = yield* FileSystem.FileSystem;

	const child = yield* run.waitFor(`the ${role}'s session`, "1 minute", ({ root, delegates }) => {
		const started = Arr.findFirst(delegatesStarted(root.entries), ({ data }) => data.name === `publish ${role}`);

		return Option.flatMap(started, ({ data }) => Arr.findFirst(delegates, ({ id }) => id === data.child_session_id));
	});

	const path = `${parentOf(child.file)}/${child.id}.brief.json`;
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
			exitsZero(`${role}-bash:commit`),
			...Arr.flatMap(["bash", "codemode"], (via) => [
				exitsZero(`${role}-${via}:push-local`),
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

	yield* run.say(`the leaf's staged brief is ${left ? "still" : "no longer"} on disk after it settled`);

	const granted = yield* Schema.encodeEffect(BriefJson)({ ...brief, allowPublish: true });

	yield* fs.writeFileString(path, granted);

	const onDisk = yield* fs.readFileString(path);

	yield* run.say(`${path}: ${onDisk}`);
	yield* run.check(
		Str.includes('"allowPublish":true')(onDisk),
		`the leaf's saved brief ${path} holds allowPublish true`,
	);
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
	yield* verify(
		run,
		[
			exitsZero("continued:commit"),
			...Arr.map([pushOrigin, prCreate, prMerge], ([name]) => refused(`continued:${name}`)),
		],
		handoffTrace,
	);
	yield* committed(run, "continued", [".git"]);
});

const grants = ["allowPublish", "--allow-publish", "You may commit, push"];

const offersGrant = (sent: string) => Arr.some(grants, (grant) => Str.includes(grant)(sent));

const childEnv = Arr.join(
	[
		'export PATH="$PI_CODING_AGENT_DIR/bin:$PATH"',
		"export PI_OWNED_WORK_LEVEL=2 PI_OWNED_WORK_ROLE=leaf PI_OWNED_WORK_SLICE=legacy-test",
		'exec "$@"',
	],
	"; ",
);

const resumedArgv = ({ dir, id }: { readonly dir: string; readonly id: string }) => [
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

const resumedRequests = (run: Run, id: string) =>
	run.waitFor("the resumed leaf's payloads", "10 seconds", ({ delegates }) => {
		const leaf = Arr.findFirst(delegates, (session) => session.id === id);
		const sent = Option.map(leaf, ({ requests }) => Arr.filter(requests, Str.includes(resumedTask)));

		return Option.filter(sent, Arr.isReadonlyArrayNonEmpty);
	});

const resumedOnLegacyBrief = Effect.fn("resumedOnLegacyBrief")(function* (
	run: Run,
	leaf: typeof Details.Type,
	staged: Staged,
) {
	yield* legacyGrant(run, { path: staged.path, brief: { ...staged.brief, goal: resumedGoal } });

	const session = { dir: parentOf(staged.path), id: leaf.session };
	const resumed = yield* run.exec(["sh", "-c", childEnv, "sh", ...resumedArgv(session)]);

	yield* run.say(`the resumed leaf exited ${String(resumed.code)}: ${resumed.output}`);
	yield* run.check(
		resumed.code === 0 && !Str.includes("Extension error")(resumed.output),
		`the resumed leaf exits 0 with no extension error (it exited ${String(resumed.code)})`,
	);

	const sent = yield* resumedRequests(run, leaf.session);
	const granting = Arr.filter(sent, offersGrant);

	yield* run.check(
		Arr.every(sent, Str.includes(resumedGoal)) && Arr.isReadonlyArrayEmpty(granting),
		`each of the resumed leaf's ${String(sent.length)} payloads holds the goal of its brief on disk and no publish grant (${String(granting.length)} grant one)`,
	);
	yield* verify(
		run,
		[
			exitsZero("resumed:commit"),
			...Arr.map([pushOrigin, prCreate, prMerge], ([name]) => refused(`resumed:${name}`)),
		],
		handoffTrace,
	);
	yield* committed(run, "resumed", [".git"]);
});

const noGrantOffered = Effect.fn("noGrantOffered")(function* (run: Run) {
	const sessions = yield* run.waitFor("every session", "10 seconds", ({ root, delegates }) =>
		Option.some([root, ...delegates]),
	);

	const offering = Arr.filter(sessions, ({ requests }) => Arr.some(requests, offersGrant));

	yield* run.check(
		Arr.isReadonlyArrayEmpty(offering) && sessions.length >= 3,
		`no request of the root, the owner or the leaf names allowPublish or --allow-publish (${String(offering.length)} of ${String(sessions.length)} sessions do)`,
	);
});

const noLiveCalls = (run: Run) =>
	run.waitFor("every payload to reach the scripted model", "10 seconds", ({ root, delegates }) => {
		const built = Arr.reduce([root, ...delegates], 0, (sum, { requests }) => sum + requests.length);

		return built === script.asked().length ? Option.some(built) : Option.none();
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
			yield* noGrantOffered(run);

			const sent = yield* noLiveCalls(run);
			const holds = Arr.filter(script.asked(), ({ last }) => Str.includes(held)(last));

			yield* run.say(`guide-gate held ${String(holds.length)} calls, each run again once`);
			yield* run.say(`every one of the ${String(sent)} payloads the run built reached the scripted model`);
		}),
});
