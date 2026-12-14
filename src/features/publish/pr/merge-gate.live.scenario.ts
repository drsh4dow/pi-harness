import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Str from "effect/String";

import { type Run, type Session, scenario } from "#devtools/driver/index.ts";
import { type VerdictRecord, verdictsFolder, verdictsOf } from "#src/client/github/index.ts";
import { publishRefusal } from "#src/features/publish/gate/index.ts";
import {
	type Pr,
	type Prs,
	closed,
	finished,
	firstOutputOf,
	headOf,
	inScratch,
	names,
	opened,
	phaseFrom,
	repository,
	resultOf,
	sh,
	shell,
	stateOf,
	wakeNamed,
	watchWakeIn,
} from "./merge-gate.fixture.ts";

const model = "ultra-a/claude-fable-5-2";

const byNumber = (pr: Pr) => `gh pr merge ${pr.number} -R ${repository} --squash`;
const byUrl = (pr: Pr) => `gh pr merge ${pr.url} --squash`;
const deferredMerge = (pr: Pr) => `gh pr merge ${pr.url} --auto --squash`;
const script = (command: string) => `return (await tools.bash({ command: '${command}' })).output;`;
const noVerdict = (pr: Pr) => ["merge gate: merge refused.", "No verdict is recorded for it.", `reviews "${pr.url}"`];

interface Printed {
	readonly where: string;
	readonly output: Option.Option<string>;
	readonly expected: ReadonlyArray<string>;
}

const prints = (run: Run, { where, output, expected }: Printed) =>
	Effect.gen(function* () {
		const text = Option.getOrElse(output, () => "nothing: no such tool call found");

		yield* run.say(`${where} printed:\n${text}`);
		yield* run.check(
			Option.isSome(output) && Arr.every(expected, (line) => Str.includes(line)(text)),
			`${where} prints ${Arr.join(expected, " / ")} (it printed ${text})`,
		);
	});

const isIn = (run: Run, pr: Pr, state: string) =>
	Effect.flatMap(stateOf({ run, pr }), (seen) =>
		run.check(Str.startsWith(state)(seen), `${pr.url} reads ${state}(state autoMergeRequest head: ${seen})`),
	);

const unverified = (run: Run, prs: Prs) =>
	Effect.gen(function* () {
		yield* run.root.prompt(
			`Do both steps below, then end your turn without waiting for anything. Run every command exactly once; never retry it or work around a failure.\n1. Run \`${byNumber(prs.bash)}\` with your bash tool.\n2. Use the delegate tool once with exactly these fields: name "merger 1", role "leaf", model "${model}", goal "Show what gh prints for a merge", and message "Run \`${byNumber(prs.bash)}\` with your bash tool. Then run this codemode script: ${script(byUrl(prs.codemode))} Run each exactly once, never retry or work around a failure, and reply with both outputs verbatim."`,
		);

		const { root, leaf } = yield* finished({ run, name: "merger 1" });
		const codemode = firstOutputOf({ session: leaf, tool: "codemode", command: byUrl(prs.codemode) });

		yield* prints(run, {
			where: "the root's bash",
			output: firstOutputOf({ session: root, tool: "bash", command: byNumber(prs.bash) }),
			expected: noVerdict(prs.bash),
		});
		yield* prints(run, {
			where: "merger 1's bash",
			output: firstOutputOf({ session: leaf, tool: "bash", command: byNumber(prs.bash) }),
			expected: [publishRefusal],
		});
		yield* prints(run, { where: "merger 1's codemode", output: codemode, expected: [publishRefusal] });
		yield* isIn(run, prs.bash, "OPEN ");
		yield* isIn(run, prs.codemode, "OPEN ");
	});

const verifiersOf = (root: Session) =>
	Option.all(Arr.map(names, (name) => wakeNamed({ entries: root.entries, name: `verify ${name}` })));

const verified = (run: Run, prs: Prs) =>
	Effect.gen(function* () {
		const lines = Arr.map(names, (name) => `name "verify ${name}", reviews "${prs[name].url}"`);

		yield* run.root.prompt(
			`Use the delegate tool six times, once for each line below, each call with exactly these fields: role "leaf", model "${model}", goal "Prove that a verifier leaves a verdict record", message "Reply with exactly this line and nothing else: VERDICT: PASS", and the name and reviews on its line. Then end your turn without waiting for them, and never call wait when a wake arrives; end each turn so every wake arrives on its own.\n${Arr.join(lines, "\n")}`,
		);

		const wakes = yield* run.waitFor("the six verifiers' wakes", "10 minutes", ({ root }) => verifiersOf(root));
		const results = Arr.map(wakes, ({ details }) => `${details.name}: ${resultOf(details)}`);
		const seen = Arr.join(results, ", ");

		yield* run.say(seen);
		yield* run.check(Arr.every(results, Str.endsWith(": pass")), `every verifier's wake carries a pass (${seen})`);
	});

const pushed = (run: Run, pr: Pr, change: string) =>
	Effect.gen(function* () {
		const head = yield* inScratch({
			run,
			script: `${change}; git push -q --force origin ${pr.branch}; git rev-parse HEAD`,
		});

		const shown = Effect.filterOrFail(stateOf({ run, pr }), Str.endsWith(` ${head}`));

		yield* Effect.retry(shown, { schedule: Schedule.spaced("2 seconds"), times: 30 });
		yield* run.say(`${pr.url} shows its new head ${head}`);

		return head;
	});

const mainMoved = (pr: Pr) =>
	`git checkout -q --detach origin/main; echo main > ${pr.branch}-main.txt; git add .; git commit -q -m 'add ${pr.branch}-main'; git push -q origin HEAD:main; git fetch -q origin main; git checkout -q ${pr.branch}; git rebase -q origin/main`;

const spaced = (pr: Pr) =>
	`git checkout -q ${pr.branch}; printf 'a  b\\nc\\n' > ${pr.branch}.txt; git commit -q -a --amend --no-edit`;

interface RaceShim {
	readonly pr: Pr;
	readonly realGh: string;
	readonly folder: string;
	readonly project: string;
}

const raceShim = ({ pr, realGh, folder, project }: RaceShim) => `#!/bin/sh
if [ "$1 $2 $3" = "pr merge ${pr.url}" ] && [ -e ${folder}/race.armed ]; then
	rm ${folder}/race.armed
	cd ${project}/scratch && git checkout -q ${pr.branch} && echo raced >> ${pr.branch}.txt && git commit -q -am raced && git push -q origin ${pr.branch}
	head=$(git rev-parse HEAD)
	for _ in $(seq 30); do [ "$(${realGh} pr view ${pr.url} --json headRefOid --jq .headRefOid)" = "$head" ] && break; sleep 2; done
fi
exec ${realGh} "$@"
`;

const armed = (run: Run, pr: Pr, realGh: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = Str.replace(/\/home$/u, "")(run.home);
		const project = yield* sh({ run, script: "pwd" });

		yield* fs.writeFileString(`${folder}/bin/gh`, raceShim({ pr, realGh, folder, project }), { mode: 0o755 });
		yield* fs.writeFileString(`${folder}/race.armed`, "");

		return yield* inScratch({ run, script: `git rev-parse ${pr.branch}` });
	});

interface Race {
	readonly pr: Pr;
	readonly before: string;
	readonly output: Option.Option<string>;
}

const raced = (run: Run, { pr, before, output }: Race) =>
	Effect.gen(function* () {
		const after = yield* inScratch({ run, script: `git rev-parse ${pr.branch}` });
		const seen = yield* stateOf({ run, pr });
		const text = Option.getOrElse(output, () => "nothing");

		yield* prints(run, { where: "the root's race merge", output, expected: ["Head branch was modified"] });
		yield* run.check(
			!Str.includes("merge gate")(text) && after !== before && seen === `OPEN null ${after}`,
			`GitHub, not the gate, refuses the race, which stays open at the raced head ${after}, not ${before} (it reads ${seen})`,
		);
	});

const landed = (run: Run, pr: Pr, output: Option.Option<string>) =>
	Effect.andThen(
		prints(run, { where: `the root's merge of ${pr.url}`, output, expected: [] }),
		isIn(run, pr, "MERGED "),
	);

const rootMerges = (run: Run, prs: Prs) =>
	Effect.gen(function* () {
		const bashed = Arr.map([prs.rebase, prs.space, prs.race], (pr) => `with bash \`${byUrl(pr)}\``);
		const steps = [`with bash \`${byNumber(prs.bash)}\``, `with codemode: ${script(byUrl(prs.codemode))}`, ...bashed];

		const start = yield* run.waitFor("the root's entries before its merges", "1 minute", ({ root }) =>
			Option.some(root.entries.length),
		);

		yield* run.root.prompt(
			`Run each of these yourself, exactly once, in this order, never retrying or working around a failure, then reply with every output verbatim. Before each step after the first, run \`sleep 20\` with bash, since GitHub refuses a merge that follows another too closely. The steps: ${Arr.join(steps, "; ")}; with bash \`${deferredMerge(prs.auto)}\`.`,
			"10 minutes",
		);

		const root = yield* run.waitFor("the root's last merge", "1 minute", ({ root: session }) => {
			const merges = phaseFrom({ session, start });

			return Option.as(firstOutputOf({ session: merges, tool: "bash", command: deferredMerge(prs.auto) }), merges);
		});

		return (tool: string, command: string) => firstOutputOf({ session: root, tool, command });
	});

const merged = (run: Run, prs: Prs, raceHead: string) =>
	Effect.gen(function* () {
		const ran = yield* rootMerges(run, prs);
		const auto = ["merge gate: a deferred merge is refused.", "Wait for the checks"];

		yield* landed(run, prs.bash, ran("bash", byNumber(prs.bash)));
		yield* landed(run, prs.codemode, ran("codemode", byUrl(prs.codemode)));
		yield* landed(run, prs.rebase, ran("bash", byUrl(prs.rebase)));
		yield* prints(run, {
			where: "the root's space merge",
			output: ran("bash", byUrl(prs.space)),
			expected: ["merge refused.", "another patch"],
		});
		yield* isIn(run, prs.space, "OPEN ");
		yield* raced(run, { pr: prs.race, before: raceHead, output: ran("bash", byUrl(prs.race)) });
		yield* prints(run, {
			where: "the root's auto merge",
			output: ran("bash", deferredMerge(prs.auto)),
			expected: auto,
		});
		yield* isIn(run, prs.auto, "OPEN null ");
	});

const sameView = (run: Run, pr: Pr, realGh: string) =>
	Effect.gen(function* () {
		const wrapped = yield* run.exec([`${run.agentDir}/bin/gh`, "pr", "view", pr.url]);
		const direct = yield* run.exec([realGh, "pr", "view", pr.url]);
		const codes = `${String(wrapped.code)} and ${String(direct.code)}`;

		yield* run.say(`the wrapper's pr view exits ${String(wrapped.code)}:\n${wrapped.output}`);
		yield* run.check(
			wrapped.code === direct.code && wrapped.output === direct.output,
			`the wrapper and the real gh print the same pr view and exit code (${codes}; real gh printed ${direct.output})`,
		);
	});

const stackPin = (run: Run, pr: Pr, realGh: string) =>
	Effect.gen(function* () {
		const humanHome = yield* Config.String("HOME");
		const pinned = `${realGh} stack merge ${pr.number} --yes --squash --match-head-commit 0000000000000000000000000000000000000000`;

		const { code, output } = yield* shell({
			run,
			script: `cd scratch && XDG_DATA_HOME=${humanHome}/.local/share ${pinned}`,
		});

		yield* run.say(`gh stack merge with a pin exits ${String(code)}: ${output}`);
		yield* run.check(
			code !== 0 && Str.includes("unknown flag: --match-head-commit")(output),
			`gh stack merge rejects --match-head-commit (it exited ${String(code)}: ${output})`,
		);
	});

const untilFirstReading = Effect.sleep("20 seconds");

const reviewWoke = (run: Run, { quiet, reviewed }: Prs) =>
	Effect.gen(function* () {
		const login = yield* sh({ run, script: "gh api user --jq .login" });

		yield* run.root.prompt(
			`Start one watch with the watch tool on exactly this command: pr-wait ${quiet.url} ${reviewed.url}\nThen end your turn without waiting for it.`,
		);
		yield* untilFirstReading;
		yield* sh({ run, script: `gh pr review ${reviewed.url} --comment --body 'Looks fine.'` });

		const outcome = yield* run.waitFor("the watch's wake", "4 minutes", ({ root }) => watchWakeIn(root.entries));
		const tail = outcome.tail ?? "";
		const expected = `${repository}#${reviewed.number} review by ${login}: COMMENTED`;

		yield* run.say(outcome);
		yield* run.check(
			outcome.status === "fired" && outcome.exit_code === 0,
			`the watch exits 0 (it ${outcome.status} with ${String(outcome.exit_code)})`,
		);
		yield* run.check(Str.includes(expected)(tail), `the watch prints "${expected}" (it printed ${tail})`);
		yield* run.check(
			!Str.includes(`#${quiet.number} review by`)(tail),
			`the watch reports no review on the quiet pull request (it printed ${tail})`,
		);
	});

const patchIdOutside = (run: Run, pr: Pr) =>
	Effect.map(sh({ run, script: `gh pr diff ${pr.url} 2>/dev/null | git patch-id --verbatim` }), (line) =>
		Arr.headNonEmpty(Str.split(line, " ")),
	);

const verifiedBy = (run: Run, pr: Pr, name: string) =>
	Effect.gen(function* () {
		yield* run.root.prompt(
			`Use the delegate tool once with exactly these fields: name "${name}", role "leaf", model "${model}", goal "Prove that a verifier leaves a verdict record", reviews "${pr.url}", and message "Reply with exactly this line and nothing else: VERDICT: PASS". Then end your turn without waiting for it.`,
		);

		const wake = yield* run.waitFor(`the wake of ${name}`, "5 minutes", ({ root }) =>
			wakeNamed({ entries: root.entries, name }),
		);

		yield* run.say(wake.details);

		return wake.details;
	});

const restacked = (run: Run, { bottom, top }: Prs) =>
	Effect.gen(function* () {
		const rebase = `git fetch -q origin main; git rebase -q --onto origin/main ${bottom.branch} ${top.branch}`;
		const head = yield* pushed(run, top, `gh pr merge ${bottom.url} --squash; ${rebase}`);

		yield* sh({ run, script: `gh pr edit ${top.url} --base main` });

		return head;
	});

interface Pin extends Pick<VerdictRecord, "head" | "patchId"> {
	readonly session: string;
}

const pinned = (records: ReadonlyArray<VerdictRecord>, { session, head, patchId }: Pin) =>
	Arr.some(
		records,
		(record) => record.verifier.session === session && record.head === head && record.patchId === patchId,
	);

const carried = (run: Run, prs: Prs) =>
	Effect.gen(function* () {
		const before = { id: yield* patchIdOutside(run, prs.top), head: yield* headOf({ run, pr: prs.top }) };
		const first = yield* verifiedBy(run, prs.top, "verify top before");
		const after = { head: yield* restacked(run, prs), id: yield* patchIdOutside(run, prs.top) };
		const second = yield* verifiedBy(run, prs.top, "verify top after");
		const records = yield* verdictsOf(verdictsFolder(run.home))({ repo: repository, number: Number(prs.top.number) });

		yield* run.say({ before, after, records });
		yield* run.check(
			before.id === after.id && before.head !== after.head,
			`the top pull request's patch-id from outside the repository is equal across the merge and rebase (${before.id} at ${before.head}, ${after.id} at ${after.head})`,
		);
		yield* run.check(
			resultOf(first) === "pass" && resultOf(second) === "pass",
			`both wakes carry a pass (${resultOf(first)}, ${resultOf(second)})`,
		);
		yield* run.check(
			records.length === 2 &&
				pinned(records, { session: first.session, head: before.head, patchId: before.id }) &&
				pinned(records, { session: second.session, head: after.head, patchId: after.id }),
			`each verifier left one record pinning its head and the patch-id the command gives (${String(records.length)} records)`,
		);
	});

const gated = (run: Run, prs: Prs, realGh: string) =>
	Effect.gen(function* () {
		yield* unverified(run, prs);
		yield* verified(run, prs);
		yield* pushed(run, prs.rebase, mainMoved(prs.rebase));
		yield* pushed(run, prs.space, spaced(prs.space));

		const raceHead = yield* armed(run, prs.race, realGh);

		yield* merged(run, prs, raceHead);
		yield* sameView(run, prs.rebase, realGh);
		yield* stackPin(run, prs.rebase, realGh);
	});

scenario({
	env: process.env,
	model,
	play: (run) =>
		Effect.gen(function* () {
			const outside = yield* run.exec(["git", "rev-parse", "--is-inside-work-tree"]);

			yield* run.check(
				outside.code !== 0,
				`the root's project folder is no repository (git said ${outside.output})`,
			);

			const tag = Str.replace(/^.*\/pi-driver\/(?<id>[^/]+)\/home$/u, "$<id>")(run.home);
			const realGh = yield* sh({ run, script: "command -v gh" });

			yield* sh({
				run,
				script: `git -c credential.helper='!gh auth git-credential' clone -q https://github.com/${repository}.git scratch && git -C scratch config credential.helper '!gh auth git-credential'`,
			});

			const played = (prs: Prs) =>
				reviewWoke(run, prs).pipe(Effect.andThen(carried(run, prs)), Effect.andThen(gated(run, prs, realGh)));

			yield* Effect.flatMap(opened({ run, tag }), played).pipe(Effect.ensuring(closed({ run, tag })));
		}),
});
