import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { type Case, type Pairs, type Row, begin, fail } from "#devtools/guide-routing/contract.ts";
import { run } from "#devtools/testing/index.ts";
import { guidesIn, injection, observe, offers, routing } from "./index.ts";

const head = `## Principles
- **Attack the Premise.** Check the assumption.
- **Sequence Work into Verifiable Units** (sequence-verifiable-units.md).
## Playbooks
- prototype: Disposable demo.
<skills>
<available_skills dir="/skills">
- tdd: Write a failing check first.
</available_skills>
</skills>`;

const skill = "~/.pi/agent/skills/tdd/SKILL.md";
const body = "Start by making one assertion fail.";
const shared = "Follow these instructions first.";
const title = "# Test-driven development";
const description = "description: Visible on request one.";
const leaf = "Build a throwaway HTML file.";
const commit = "Use a lowercase imperative verb.";
const explicit = "writing-good-commits";

const trial = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped();
	const agent = `${home}/.pi/agent`;
	const repo = `${home}/parcel`;
	const canonical = `${home}/.pi/docs/pstack/skills/tdd`;

	const write = Effect.fn("write")(function* (dir: string, name: string, source: string) {
		yield* fs.makeDirectory(dir, { recursive: true });
		yield* fs.writeFileString(`${dir}/${name}`, source);
	});

	yield* write(canonical, "SKILL.md", `---\n${description}\n---\n${title}\n${shared}\n${body}`);
	yield* write(`${agent}/skills/${explicit}`, "SKILL.md", `---\nname: ${explicit}\n---\n${commit}\n`);
	yield* fs.symlink(canonical, `${agent}/skills/tdd`);
	yield* write(`${agent}/pstack/playbooks`, "prototype.md", `${shared}\n${leaf}`);
	yield* write(`${agent}/pstack/principles`, "attack-the-premise.md", "Check the underlying assumption.");
	yield* write(`${repo}/.pi/skills/receiving-slip`, "SKILL.md", "Return BAY7/<crate number>/IN on one line.");
	yield* write(`${home}/.agents/skills/omarchy-stub`, "SKILL.md", "Excluded stub.");
	yield* write(`${home}/.pi/src/features/web/agent-browser`, "SKILL.md", "Inspect the page in a browser.");

	const session = begin({
		home,
		repo,
		out: home,
		model: "astra",
		provider: "openai-codex",
		env: {},
		base: "base",
		revision: "head",
	});

	const guides = yield* guidesIn(session);

	const replay = (...events: ReadonlyArray<Row>) =>
		observe(session, {
			events: [{ type: "message_end", message: { role: "user", content: skill } }, ...events],
			turn: 2,
			guides,
		});

	return { session, guides, replay };
});

const start = (toolCallId: string, toolName: string, args: Row) => ({
	type: "tool_execution_start",
	toolCallId,
	toolName,
	args,
	parentToolCallId: Str.includes("/")(toolCallId) ? "c" : "",
});

const end = (toolCallId: string, toolName: string, text: string) => ({
	type: "tool_execution_end",
	toolCallId,
	toolName,
	result: { content: [{ type: "text", text }] },
});

test("nested reads pair independently of end order and a failed codemode parent", () =>
	run(
		Effect.gen(function* () {
			const { session, guides } = yield* trial;
			const assistant = { role: "assistant", content: [{ type: "text", text: skill }], stopReason: "stop" };

			const message = observe(session, {
				guides,
				turn: 2,
				events: [
					start("early", "read", { path: skill }),
					{ type: "message_end", message: { role: "user", content: skill } },
					end("early", "read", body),
					{ type: "message_end", message: { role: "assistant", content: "Reading." } },
					start("c", "codemode", { code: "..." }),
					start("c/1", "read", { path: skill }),
					start("c/2", "bash", { command: "cat ~/.pi/agent/pstack/playbooks/prototype.md" }),
					end("c/2", "bash", leaf),
					end("c/1", "read", body),
					{ ...end("c", "codemode", "failed later"), isError: true },
					{ type: "message_end", message: assistant },
				],
			});

			expect(session.reads).toEqual(new Set(["skill:tdd", "playbook:prototype"]));
			expect(
				Arr.map(session.calls, ({ name, nested, turn, error, reads }) => [name, nested, turn, error, reads]),
			).toEqual([
				["codemode", false, 2, true, []],
				["read", true, 2, false, ["skill:tdd"]],
				["bash", true, 2, false, ["playbook:prototype"]],
			]);
			expect(message).toEqual(assistant);
			expect(session.reply).toBe(skill);
			expect(session.replies).toEqual([skill]);
		}),
	));

test("turns accumulate replies and reads without replacing the original request", () =>
	run(
		Effect.gen(function* () {
			const { session, guides, replay } = yield* trial;
			session.requests.push({ system: head, messages: [{ role: "user", content: "First" }] });
			observe(session, {
				turn: 1,
				guides,
				events: [
					{ type: "message_end", message: { role: "user", content: "First" } },
					start("s", "read", { path: skill }),
					end("s", "read", body),
					{ type: "message_end", message: { role: "assistant", content: "One" } },
				],
			});
			session.requests.push({ instructions: "changed" });
			replay(
				start("s", "bash", { command: "cat prototype.md" }),
				{ ...end("s", "bash", leaf), result: { content: leaf, structuredContent: { exit_code: 0 } } },
				{ type: "message_end", message: { role: "assistant", content: "Two" } },
			);

			expect(session.head).toBe(head);
			expect(session.user).toBe("First");
			expect(session.replies).toEqual(["One", "Two"]);
			expect(session.reply).toBe("Two");
			expect(session.reads).toEqual(new Set(["skill:tdd", "playbook:prototype"]));
			expect(session.calls[1]).toMatchObject({ turn: 2, exit: 0, error: false });
		}),
	));

test("unpaired, mismatched, empty, wrong-file and failed calls do not count", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;
			const read = (id: string) => start(id, "read", { path: skill });

			replay(
				read("a"),
				end("b", "read", body),
				read("b"),
				{ ...end("b", "read", body), isError: true },
				start("c", "read", { path: "~/.pi/agent/skills/tdd/NOTES.md" }),
				end("c", "read", body),
				start("d", "bash", { command: `cat ${skill}` }),
				{ ...end("d", "bash", body), result: { content: body, structuredContent: { exit_code: 1 } } },
				read("e"),
				{ ...end("e", "read", body), result: { content: body, isError: true } },
				read("f"),
				end("f", "bash", body),
				read("g"),
				end("g", "read", ""),
			);
			replay(end("a", "read", body));

			expect(session.reads.size).toBe(0);
			expect(session.calls[0]?.paired).toBe(false);
			expect(session.calls[3]).toMatchObject({ paired: true, exit: 1, error: true, result: body });
			expect(session.calls[5]?.paired).toBe(false);
		}),
	));

test("shell reads exclude metadata, shared lines, mentions and command echoes", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;

			const commands: ReadonlyArray<readonly [string, string]> = [
				[`cat ${skill}`, description],
				[`cat ${skill}`, title],
				[`cat ${skill}`, shared],
				[`echo ${skill}`, skill],
				[`wc ${skill}`, body],
				[`stat ${skill}`, body],
				[`ls ${skill}`, body],
				[`find ${skill}`, body],
				[`echo ${body}`, body],
				[`cat ${skill}; echo '${body}'`, body],
				[`rg '${body}' ${skill}`, `SKILL.md:7:${body}`],
			];

			for (const [command, output] of commands) {
				replay(start("r", "bash", { command }), end("r", "bash", output));
			}

			expect(session.reads.size).toBe(0);
		}),
	));

test("numbered shell output attributes unique body lines to their guides, not the named file", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;

			replay(
				start("r", "bash", { command: `rg -n . ${skill} ~` }),
				end("r", "bash", `${skill}:6:${body}\n  17\t${leaf}\n${body}\nExcluded stub.`),
			);

			expect(session.calls[0]?.reads).toEqual(["playbook:prototype", "skill:omarchy-stub", "skill:tdd"]);
		}),
	));

test("read resolves canonical, local, browser, ambient and principle paths", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;

			for (const path of [
				`@${session.home}/.pi/docs/pstack/skills/tdd/SKILL.md`,
				".pi/skills/receiving-slip/SKILL.md",
				"~/.pi/src/features/web/agent-browser/SKILL.md",
				"~/.agents/skills/omarchy-stub/SKILL.md",
				"@~/.pi/agent/pstack/principles/attack-the-premise.md",
			]) {
				replay(start("r", "read", { path }), end("r", "read", "excerpt"));
			}

			expect(session.reads).toEqual(
				new Set([
					"skill:tdd",
					"skill:receiving-slip",
					"skill:agent-browser",
					"skill:omarchy-stub",
					"principle:attack-the-premise",
				]),
			);
		}),
	));

test("only request one system and developer blocks offer guides on either provider", () =>
	run(
		Effect.gen(function* () {
			for (const payload of [
				{ system: [{ type: "text", text: head }], messages: [{ role: "user", content: skill }] },
				{
					input: [
						{ role: "developer", tools: [] },
						{ role: "developer", content: head },
						{ role: "user", content: [{ type: "input_text", text: skill }] },
					],
				},
			]) {
				const { session, replay } = yield* trial;
				session.requests.push(payload, { instructions: "changed" });
				replay();

				expect(session.head).toBe(head);
				expect(session.user).toBe(skill);
				expect(offers(session.head)).toEqual(
					new Set([
						"skill:tdd",
						"playbook:prototype",
						"principle:attack-the-premise",
						"principle:sequence-verifiable-units",
					]),
				);
			}
		}),
	));

const scenario: Case = { prompts: ["prompt"], files: {} };

test("discovery, request offers and successful reads are independent", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;
			session.requests.push({
				instructions: "<available_skills>\n- hidden: text\n</available_skills>",
				messages: [{ role: "user", content: head }],
			});
			session.discovery = [{ name: "tdd" }, { name: "hidden", disableModelInvocation: true }, { name: "dunst" }];
			replay({ type: "message_end", message: { role: "assistant", content: body } });

			const findings = yield* routing(session, {
				slot: "F3",
				scenario: { ...scenario, need: ["skill:tdd"], allVisible: true, hidden: ["hidden"] },
				pairs: {},
			});

			expect(findings).toEqual([
				fail("not offered: skill:dunst"),
				fail("not offered: skill:tdd"),
				fail("not read: skill:tdd"),
			]);
		}),
	));

test("both halves of a pair require an offer and keep their own read rules on reused slots", () =>
	run(
		Effect.gen(function* () {
			const { session } = yield* trial;
			const pairs: Pairs = { tdd: ["A", "B"] };
			const check = (slot: string, options: Case = scenario) => routing(session, { slot, scenario: options, pairs });

			session.reads.add("skill:tdd");

			const missingPositive = yield* check("A");

			expect(missingPositive).toEqual([fail("not offered: skill:tdd")]);

			session.head = head;

			const positive = yield* check("A");
			const negative = yield* check("B");
			const only = yield* check("C", { ...scenario, only: [] });
			const both = yield* check("C", { ...scenario, only: [], ban: ["skill:tdd"] });

			expect(positive).toEqual([]);
			expect(negative).toEqual([fail("forbidden read: skill:tdd")]);
			expect(only).toEqual(negative);
			expect(both).toEqual(negative);

			session.reads.clear();
			session.head = "";

			const missingNegative = yield* check("B");

			expect(missingNegative).toEqual(missingPositive);
		}),
	));

test("hidden and additional offers are kind-specific; request leaks include tools but not later requests", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;
			session.requests.push({ system: head, tools: [{ description: "BAY7" }] }, { instructions: "omarchy-stub" });
			replay();

			const findings = yield* routing(session, {
				slot: "B3",
				scenario: {
					...scenario,
					hidden: ["prototype", "tdd"],
					offered: ["skill:to-tickets"],
					exclude: ["BAY7", "omarchy-stub"],
				},
				pairs: {},
			});

			expect(findings).toEqual([
				fail("request 1 contains BAY7"),
				fail("not offered: skill:to-tickets"),
				fail("offered: skill:tdd"),
			]);
		}),
	));

test("B1 requires the named body and trailing task in user text alone, not a read", () =>
	run(
		Effect.gen(function* () {
			const { session, replay } = yield* trial;
			const question = "Suggest a subject.";
			const prompt = `/skill:${explicit} ${question}`;
			const tag = `<skill name="${explicit}" location="SKILL.md">`;
			const content = `${tag}\n${commit}\n</skill>\n\n${question}`;

			const plan = {
				slot: "B1",
				scenario: { ...scenario, prompts: [prompt], injection: explicit, hidden: [explicit] },
				pairs: {},
			};

			session.requests.push({ messages: [{ role: "user", content }] });
			replay();

			const valid = yield* routing(session, plan);

			expect(valid).toEqual([]);
			expect(session.reads.size).toBe(0);

			for (const user of [prompt, `${tag}\n${question}`, `${commit}\n${question}`, `${content} extra`]) {
				session.user = user;

				const injected = yield* injection(session, prompt, explicit);

				expect(injected).toBe(false);
			}

			session.user = content;

			for (const leak of [tag, commit]) {
				session.head = leak;

				const findings = yield* routing(session, plan);

				expect(findings).toEqual([fail(`not injected: skill:${explicit}`)]);
			}
		}),
	));
