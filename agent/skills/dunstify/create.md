# Create

Set up the base of a new repo on dunst from the user's prompt. The run ends with the layout, every gate of [`references/gates.md`](references/gates.md), one check command, an exemplar of each noun the repo will repeat, `AGENTS.md` and `CODING_STANDARDS.md`.

The prompt names the language. When it names none, ask for it and end your turn, since every scout depends on it. That question fills a missing input and is not the stop.

## 1. Scout

Write `facts.md` in the work's state folder. It holds the language, the repo's purpose in the user's words, each stack choice the prompt makes, the path of `templates/<language>/` when that kit exists, this skill's folder, the folder the new repo goes in, which is the one the prompt names or else the current folder, and a scratch folder outside the repo where scouts prove tools.

**Fan out.** Start in one turn every scout that waits on no other.

- One `stack-scout` ([`roles/stack-scout.md`](roles/stack-scout.md)) for the whole stack, since its choices constrain each other. Start none when the prompt leaves no choice open.
- One `gate-scout` ([`roles/gate-scout.md`](roles/gate-scout.md)) per gate whose tool depends on the stack: Format, Lint ceiling, Types, Boundaries, Bans, Comments and Reserved files. Start one more for the optional Dead code gate. The Reserved files and Lint ceiling scouts wait for the stack scout's framework pick when the prompt names no framework, since the framework decides the discovered files and the lint plugins. Start none when the kit exists, since it maps every gate at pinned versions.

| Role                                             | Send                                                                                                            | Why                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `stack-scout`                                    | Each choice the prompt leaves open that the first feature cannot be written without, the test runner among them | It picks only what is open, and each choice the prompt makes constrains the rest        |
| `gate-scout`                                     | The gate's name                                                                                                 | It reads that gate's row and its section of the language reference, so you read neither |
| `gate-scout` for Reserved files and Lint ceiling | The framework                                                                                                   | The framework decides which files are found by name and which lint plugins fit          |

**Returns.** Each role's Answer: from the stack scout a pick per choice at a version, and from each gate scout a tool proven on a file it rejects, or a named gap.

**Root checks.** Every checklist item carries its evidence. Run each gate scout's breaking file through its tool yourself and read the message. Confirm no gate scout's tool contradicts a stack pick, such as a linter plugin for another framework.

**Done when** every open choice has a pick, and every stack-dependent gate has a tool that rejects its breaking file or is a named gap for the stop.

## 2. The stop

Draft the design as `design.md` in the state folder, from the scouts' answers, the repo's purpose and the `Source root and edge file` section of the language reference, with its `Kit` section when the kit exists, since that section lists the rules the kit turns off. It holds six items, each with your pick:

1. **The stack.** Each choice the prompt made, each pick of the stack scout with its reason and runner-up, and the CI host or none.
2. **The layout map.** One row per noun of codebase-design this repo uses and per noun of its own.

   | Noun | Place | Holds | Writes | May import | Reserved file |
   | ---- | ----- | ----- | ------ | ---------- | ------------- |

   Writes names the durable values the row writes, or none. Reserved file names the filename the stack discovers for a noun that new product work adds, or the registry that stays and why.

3. **The first feature.** The thinnest feature of the repo's purpose that touches every noun the repo will repeat, such as a route, a table, a job or a client. Give its name, what it does in one sentence, and each part with its place. Each part is the **exemplar** of its noun.
4. **The bans.** Each API the first feature calls that takes nuance to use well, with its owner and the function its message names.
5. **The rules off.** Each rule a scout wants off, with what it flags, whether its fix adds lines, and your pick. A collision a scout proved is settled, so list it as done.
6. **The gaps.** Each gate with no tool, and the script or rule you will build in its place.

For a repo with a web UI, add the properties that [`references/ui.md`](references/ui.md) asks for.

Check the draft against dunst's five rules. Each rule names the map row or the gate that holds it, and a rule that names none is one more gap.

Send the design as one message, worded so one yes approves every pick, and end your turn. Nothing runs through this stop, since every later step builds on the approved map.

Once the user answers, change `design.md` to match, and add its path and the stack to `facts.md`.

**Done when** the user has approved every item, and `design.md` holds the design as approved.

## 3. Base

Create the repo with one empty commit on its default branch, and cut the run's branch from it. Every builder's branch is cut from the run's branch and folds back into it.

**Fan out.** One `base-builder` ([`roles/base-builder.md`](roles/base-builder.md)), alone, since every later builder starts from its commit.

| Send                                                     | Why                                                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The repo's path and the run's branch                     | Its commit there is the base of every later branch                                                         |
| Each gate scout's tool, version, config path and command | It installs each proven config and writes the whole check command, so no later builder edits a shared file |

**Returns.** Its Answer: the base commit, the check command, and the check's wall time and CPU time with the machine's core count.

**Root checks.** Every checklist item carries its evidence. Clone the base commit to a fresh folder, install, and run the check. Set the **builder slots** to the core count divided by the cores one check run keeps busy, which is its CPU time over its wall time, rounded up. Add the check command, the path of `CODING_STANDARDS.md`, the base commit and the builder slots to `facts.md`, and name the check command as the builder check, since a new repo's check takes seconds.

**Done when** the check exits 0 on a fresh clone of the base commit, and `facts.md` holds the builder slots.

## 4. Gates and exemplars

**Fan out.** Run both kinds together, up to the builder slots. Cut each builder's branch and worktree from the tip of the run's branch.

- One `gate-builder` ([`roles/gate-builder.md`](roles/gate-builder.md)) per config file that holds a stack-dependent gate, so gates that share a file share a builder. Start none when the kit exists, since the base filled it. Start one more for UI properties when the stop approved that gate, with the specification file of [`references/ui.md`](references/ui.md) as its config file.
- One `exemplar-builder` ([`roles/exemplar-builder.md`](roles/exemplar-builder.md)) per part of the first feature. Start with the gate builders each part that calls no other part, such as a client, a primitive or a contract type. Start a part that calls others once those parts and every gate have folded, so the feature is written under the finished gates.
- One `doc-builder` ([`roles/doc-builder.md`](roles/doc-builder.md)) once every gate and every part has folded. It edits only `AGENTS.md` and `CODING_STANDARDS.md`.

| Role               | Send                                                                                          | Why                                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| each               | Its branch and worktree                                                                       | Builders commit at once, and a branch each keeps them apart                                                            |
| `gate-builder`     | Its config file and the gates that file holds                                                 | It edits that file and its own fixtures only, so its branch folds with no conflict                                     |
| `exemplar-builder` | The part's name, and the path of each folded part it calls                                    | It finds its place and noun in `CODING_STANDARDS.md`, and calls those parts through their edge files                   |
| `doc-builder`      | The pass `gate`, and each tool message a gate builder paired with its fix, or none with a kit | Its other passes clean up docs a legacy repo has, and it writes each pairing where an agent looks after a failed check |

**Returns.** Each role's Answer: a branch whose head passes the check, holding a fixture per gate, an exemplar with its interface test, or the two finished docs.

**Root checks.** Every checklist item carries its evidence. Fold each branch into the run's branch as it returns, and run the check on the new tip. Read each exemplar whole, since every later feature copies each line of it, and give what a copy should not carry to a fresh `exemplar-builder` for that part. Give a failed check, and each change a builder needed outside its own files, to a fresh builder of the same role with the output.

**Done when** each of the twelve gates fails on its fixture inside the check's test run, each optional gate fails on its fixture where it runs, every part of the first feature has an interface test, and the check exits 0 on the tip of the run's branch.

## 5. Probe and hand back

Probe the repo as [`references/probes.md`](references/probes.md) says. A fresh builder of step 4 fixes each fault a probe shows.

Then reply with the layout map as built, each gate with its message, each exemplar's path, each rule off with its reason, each probe's prompt with its result, and the run's branch.

**Done when** every prompt's latest probe passes all five points on the tip of the run's branch, the check exits 0 on a fresh clone of that tip, and your reply holds the list above.
