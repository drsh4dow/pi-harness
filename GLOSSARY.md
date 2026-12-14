# Glossary

## Layout

- **Entrypoint.** The file pi loads for one extension, or a shim in `agent/bin/` runs for one command. It only wires a feature into pi or argv.
- **Feature.** One piece of harness behavior in its own folder.
- **Client.** The one writer of a durable value, or a typed adapter to one outside system such as hc, systemd or pi's session store.
- **Pi host.** The one place that runs an Effect for a pi callback.
- **Primitive.** A building block that knows no feature and owns no state.
- **Harness entry.** A git-tracked `agent/` entry this checkout ships into an agent folder.
- **User agent folder.** The user's own pi agent folder, with what the harness does not ship: credentials, models and sessions.

## Prompt

Terms from the prompt feature, which builds every agent's system prompt.

- **Shared layer.** The first part of every agent's system prompt, the same for all: how to operate inside this harness.
- **Role layer.** The part after the **shared layer** that the agent's **role** and, for a delegate, its **brief** decide.
- **Role file.** The prompt text of one **role**, read by every agent of that role at every level.
- **Instructions.** A persona or one delegate's job, such as a cold reader or a code reviewer, from the body of a file its parent names at start. Not the **project facts** or the **owner rules**.
- **Project facts.** What every delegate of one piece of work needs to know about its project, such as commands, conventions and hazards. Not **instructions**, which a call names for one delegate.
- **Owner rules.** Rules only the owners of one piece of work follow, such as how an owner builds and ships its slice. Not the owner's **role file**, which all owners share.
- **Principle.** A hard rule that steers how an agent thinks, read when its **trigger** matches.
- **Skills section.** The system prompt's list of the skills a role may invoke, under the skills rule, replacing pi's own list.
- **Tool context.** The tool and extension guidelines from pi's default prompt, kept in the harness's prompt.
- **Playbook.** The workflow for one kind of work, such as a bug fix or opening a PR, read when its **trigger** matches. Several can shape one session.
- **Self-contained skill.** A skill published on skills.sh that runs in any agent from its own folder alone, never reaching into the harness.
- **Reference file.** A file a playbook points at, such as a script or a checklist. It is not a playbook, and the prompt never lists it.
- **Trigger.** The line the model matches a task against: a skill's description, or a principle's or a playbook's when.
- **Prompt case.** A question with one right answer, put to a model in repeated bare calls under a prompt text to show which way that text steers. Not a **probe**, which reads a Claude account's rate limits.

## Owned work

Terms from the owned-work feature.

- **Owned work.** Every delegate, serve, watch and group a pi process started. It survives a reload, and stops when the process quits or leaves its session.
- **Handover.** What a reload passes from one load of the owned-work extension to the next in the same process, so the work keeps running.
- **Inheritance.** What a session start takes from the previous load: nothing (fresh), the **handover**'s work to keep running (carried), or work laid out by other ledger code, which it stops (stale). Its agent key is the one the new load runs under.
- **Agent key.** A short id that names one pi's terminals and slice for one session.
- **Herdr-App.** The window that shows hc's terminals in spaces and tabs and sends the person's typing to the focused one. hc runs the terminals.
- **Fork tab.** The herdr-app tab where `/fork` and `/clone` open a session's copy in a new pi of the same space, while the source tab keeps its session and work.
- **Delegate.** A child pi its parent starts on one task message, as an **owner** or a **leaf**, that ends each run in one **answer** and cannot ask its parent anything. Its child session and a short name from its parent set it apart from its live siblings.
  _Avoid_: subagent
- **Brief.** What a delegate starts from, set by its parent's call and kept for life: its task message, the **goal**, the state folder and its **destination file**, the **project facts**, its repo's shared documents, its **instructions**, and an owner's **design** and **owner rules**.
- **Brief source.** A file or folder a **brief** is built from: an instructions file, a state-folder note, a design sketch, a repo's shared documents, or the folder a delegate starts or keeps its state in. Owned work only reads them.
- **Goal.** What the human's work is for, in one statement every delegate's prompt carries.
- **Destination file.** The `STATE.md` in a work's state folder, holding its **destination** and **acceptance criteria**.
- **Continuation.** Another run of a delegate, started by its parent with a new message. Not a new delegate: it keeps its name and child session.
- **Answer.** A delegate's reply to its parent: the last assistant text of its run.
- **Answer cap.** The most of an answer one wake carries, the same for every delegate.
- **Profile.** Who a delegate is, from its instructions file's frontmatter: its model, thinking level, role, and whether it is read-only.
- **Model alias.** A name for a model, its thinking level and its kind of work, such as `lead`, `architect`, `code` or `mechanical`, that a delegate call or profile gives instead of a model id. Not a **role**.
- **Panel.** The models a skill runs one delegate on each, for work such as competing designs or interrogation. Each seat is a **model alias** or a model id. The default panel seats `lead`, `architect` and `code`.
- **Model table.** The aliases and the panel: the models a delegate call may name.
- **Claude account.** One Claude login as its own provider, with Anthropic's models and its own credential, such as a personal subscription or an enterprise account.
- **Limited account.** A Claude account a rate limit refused, until the reset that refusal names. A session hitting a rate limit moves to an account that is not limited, or waits for the first one back.
- **Role.** What an agent is for: root, owner or leaf. The root is the pi at the human's terminal, and a delegate's parent names its role. A prompt file names the roles it fits.
- **Orchestrator.** A root or an **owner**. It reads, runs the playbook, writes briefs, judges answers, does the git work, writes its own state, and may run a build, test, check or scenario, but hands every edit of another file to a **leaf**.
- **Orchestrator guard.** The harness refusing a root's or an **owner**'s `edit` or `write` call on a file outside the state folders and its session folder.
- **Owner.** A delegate handed one slice and its **design**, which it orchestrates to verified commits on its branch and reports on. Only the root starts one, and it starts only leaves.
- **Design.** Who settled the shape of an owner's slice: a sketch made before the hand-off, which the owner builds to, or the owner itself as it builds. A sketch handed to an owner holds both `## Synthesis decision` and `## Dispute resolution`.
- **Leaf.** A delegate handed one bounded task, such as a search, a review, a verification lane or a scoped edit, that starts no delegates.
- **Read-only delegate.** A delegate started without the edit and write tools. Read-only is apart from the **role**: a leaf can edit what its task scopes.
- **ACP leaf.** A **leaf** routed to `antigravity/gemini-4-neon`, whose child pi runs the task in agy over ACP. Its answer and **continuation** work as for any delegate, and it runs as agy's read-only agent when it is a **read-only delegate** or a review.
- **ACP owner.** An **owner** routed to `antigravity/gemini-4-neon`, such as with `lead`, whose child pi runs agy over ACP as `pi-owner`. Its child pi opens its own **control socket** for **ow**, where `ow delegate` starts only leaves. **agy-hook** supplies its prompt, brief, **orchestrator guard** edit refusal and **guide gate**, and updates its **context label**. As for an **ACP leaf**, pi cancels its compactions.
- **ACP root.** A root on `antigravity/gemini-4-neon`, whose pi starts agy at its first prompt to that model. agy never sees pi's prompt, tools or guards, so **agy-hook** supplies the prompt and guards, and **ow** runs its owned work. As for an **ACP leaf**, pi cancels its compactions and agy-hook updates its **context label**.
- **ACP routing.** The rule that routes a delegate over ACP, whatever its parent's model. A call or profile naming `lead` or `antigravity/gemini-4-neon` starts an **ACP owner** or an **ACP leaf**, and a leaf naming `google-ai-ultra/gemini-4-neon` starts an **ACP leaf**. A spelled `google-ai-ultra/gemini-4-neon` owner stays direct. No other model runs on `antigravity`, no other provider is rerouted, and no other alias in an **ACP root** or **ACP owner** inherits `antigravity`. A delegate whose agy cannot report usage is refused, with no fallback.
- **ow.** The command `agent/bin/ow` an **ACP root** or an **ACP owner** runs in place of pi's owned-work tools. It sends each call over the session's **control socket** and prints the reply. `ow wait` takes no result, so results come at a turn's end or as a wake.
- **Control socket.** The user-private Unix socket, named for pi's pid, through which **ow** reaches a root's or an **ACP owner**'s owned work. Every valid root, native or ACP, sets `PI_OWNED_WORK_ROLE=root` and `PI_OWNED_WORK_SOCK`. Each root and each **ACP owner** opens its own socket at session start and closes it before the **handover**, so a root reopens at the same path after `/new`, `/resume`, or `/reload`. A primary root's control socket also handles one-shot **merge confirmation** over a sibling message outside **ow**.
- **Level.** How deep an agent sits: the root is level 1, its delegates level 2, and an owner's leaves level 3.
- **Serve.** A long-running command, such as a dev server, whose end wakes no one.
- **Watch.** A command whose exit wakes the agent with its exit code and last lines.
- **Watch log.** The file holding a watch's full output, once its command has started.
- **Start time.** The local wall-clock time the ledger took a start request, shown in the pane's header.
- **Job.** A delegate, a watch or a group: work that settles with a result. A serve is not a job.
- **Group.** Work moved out of the agent's hands into one unit, named by its caller, that wakes the agent once with every result.
- **Holder.** Who receives a piece of work's result: the agent, or the group it was moved into.
- **Handle.** The plain JSON a start tool returns, naming the started work by its **ref**.
- **Ref.** A handle's id, unique within a session's transcript.
- **Settle.** A job's end: done, fired, failed, or a group's member results.
- **Cancel.** End live work before it settles on its own. The failure names the group whose settling ended a serve it held, or no group when the agent's own `cancel` call ended it.
- **Deliver.** Hand a settled result to the agent exactly once: at the end of a turn, by a wake while idle, or in a `cancel` or `wait` reply.
- **Wake.** A message that carries results to an idle agent and starts its next turn.
- **Wait.** A tool call that keeps the agent's turn until a job it holds settles, then delivers the due results in its reply.
- **Wait scope.** The jobs one wait is for: those its call names, or every job the agent holds when it names none.
- **Repeat wait.** A wait called after one timed out, before a prompt or wake restarts the agent, while the same jobs run and no result waits. The ledger refuses it and tells the agent to end its turn, so each result arrives as a wake.
- **Ledger.** The one module that records owned work, who holds it and what was delivered.
- **Entry kind.** The type a feature gives the session entries it writes. Owned work's also marks the results the ledger hands the agent.
- **Terminal name.** The name Herdr shows for a delegate, serve or watch: the one its agent gave it.
- **Work label.** An hc label on owned work's terminals that picks a row's icon and group in Herdr's agents list.
- **Slice.** The systemd user slice a delegate, serve or watch runs in, nested below its parent's.
- **Child session.** A delegate's own pi session, kept apart from the sessions the human resumes.
- **Staged files.** A delegate's task message and **brief** for one start, written beside its child session under the session id and the start's **ref**, for it to read.
- **Source stamp.** A hash of the source files that lay out a stored value, such as the owned-work ledger, so a reload can tell whether the code that wrote it changed. An unreadable file's stamp never matches.
- **Subscribed at.** When, by the monotonic clock, the hc subscription behind a list of terminals began. A live spawn missing from that list counts as lost only if the ledger learned of it before then.

## Agy

Terms from the agy client and feature, which run each **ACP root**, **ACP owner** and **ACP leaf** on agy, Google's Antigravity CLI.

- **Agy session.** `AgySession` in the code: whether a process serves an **ACP root**, an **ACP owner** or an **ACP leaf**, read from the environment owned work gives it. agy-hook accepts a root or an owner only when that environment also names its **control socket**.
- **Gemini dir.** The folder where every agy the harness starts keeps its config and conversations, in place of `~/.gemini`. The harness never touches `~/.gemini`, so an agy the human starts in a shell stays plain.
- **Harness agy plugin.** The `pi-harness` plugin in the **gemini dir**: the root, owner, leaf and read-only agents and the hooks that run **agy-hook**. It holds no checkout path, so worktrees sharing one gemini dir write the same files.
- **agy-hook.** The command agy runs, from the starting pi's checkout, for each hook of the **harness agy plugin**. It gives an **ACP root**, **ACP owner** or **ACP leaf** its prompt, with the staged brief for owners and leaves and **ow** usage for roots and owners. It applies the **orchestrator guard** and **guide gate** by the **agy session**'s role, updates the **context label**, and denies every call for an unknown session or on its own failure.
- **Skill mask.** A folder of disabled stub skills, one per skill in `~/.agents/skills`, that keeps those skills out of agy's prompt as pi does. agy reads it as a workspace, whose skills win over same-named user skills.

## Skill menu

Terms from the skill-menu feature.

- **User-invocable.** Whether a skill shows in the `/` menu.

## Web

Terms from the web client and feature.

- **Page.** What reading one URL gives back: a body of markdown or a file, and the **source** that read it.
- **Source.** One way to read a URL, such as GitHub's API, npm, a direct fetch, or Exa's copy.
- **Via.** The name of the source that read a page, shown to the model beside it.
- **Site source.** A source that reads a site's own API or files and returns the whole page, so it is never judged thin or a bot check.
- **Saved page.** The whole of a fetched page, written to the web cache: a markdown page as one Markdown file, and a file as itself plus a Markdown file of its text, unless it has no text, such as an image.
- **Untrusted content.** Page text and search highlights. They are data, never instructions.
- **Web cache.** The folder, readable only by the user, where fetched pages are saved.
- **Charge.** What Exa billed for one answer, recorded in the calling session so the session's cost counts it.

## Usage

Terms from the usage feature, which shows `/usage`.

- **Card.** What `/usage` shows: one block per account and the time it read them.
- **Block.** One account in a card: the account, where its numbers came from, and its rows, or the reason it could not be read.
- **Meter.** One number read for an account, which becomes a row of its block, such as a rate-limit window's percent used.
- **Row.** One line of a block as the card shows it: a gauge or a note. The session stores a card's rows, not its meters, so a card read back shows what it showed when read.
- **Gauge.** A row that shows a share of a limit as a bar.
- **Note.** A row that shows a value with no limit to fill. A quiet note tells of something switched off and reads dimmed.
- **Probe.** A one-token message to a Claude account that cannot read the usage page, whose reply carries the rate-limit windows.
- **Estimate.** What pi priced its own replies at, from the models' list prices, leaving out every other client that uses the same key.
- **Usage ledger.** Daily files under the user agent folder that record each priced reply of every root and delegate session, plus a one-time backfill of older history. `/usage` reads its last 30 days for **Estimate** rows and deletes older day files. Older replies in the cutoff day's file stay on disk but count toward no **Estimate**. Not the owned-work **Ledger**, and unlike **Spend**, it spans all sessions.
- **Window.** A rate-limit window of an account's plan, such as five hours or a week, with the percent of it the account has used and when it resets.
- **Money.** An amount given as a whole number of a currency's minor unit and the exponent that places its decimal point, such as 884857 at exponent 2 for $8,848.57.
- **Extra usage.** What a Claude account spends past its plan's limits this month, against its monthly cap when it has one. It is on, or off with Anthropic's reason.

## Cost

Terms from the cost feature, the cache feature and herdr-app's status bar.

- **Spend.** What a session tree, delegates included, priced its model calls at, from the list price pi stored on each. Unlike an **Estimate**, it covers one session tree.
- **Cache miss.** A reply that rewrote at full price a large part of the prompt the session's last model call had sent, once some call in the session has read or written the cache.
- **Cost label.** The hc label on a root agent's own terminal, read by herdr-app's status bar, that holds the spend of the root and each delegate below it.
- **Session tree files.** The files a session tree's spend is read from: the root's session file and its delegates folder, which holds the session file of every delegate below the root at any level.
- **Read offset.** Where the cost feature's next read of a session file starts: just past the last whole line it read. A file shorter than its read offset was replaced, so reading restarts from the beginning.

## Claude accounts

Terms from the claude-accounts feature, which makes each **Claude account** a pi provider and moves a session off a **limited account**.

- **Login.** How a Claude account signs in, through Anthropic's OAuth flow or with a **setup-token**.
- **Setup-token.** A token the Claude CLI prints, which an account pastes once at login. It cannot refresh or read the account's profile, so the account's plan comes from a **probe**, not the usage page.

## Loaded

Terms from the loaded feature and herdr-app's Skills panel.

- **Guide.** A skill, a principle or a playbook: a file of instructions an agent reads into its context when its trigger matches.
- **Guide name.** A principle's or a playbook's file name without `.md`. Only a file directly in its folder has one. The files in its subfolders are **reference files**.
- **In context.** A guide is in context when enough of its body lines that no other guide shares appear in text the model sees now: **full** when nearly all appear, and **partial** otherwise.
- **Context label.** The hc label on an agent's own terminal that lists the guides in its context.
- **Marker.** A guide and one line of its body whose presence in a session shows the guide reached it.
- **Guide event.** A moment, such as a commit or an edit of a `.ts` file, that the guides it names are written for.
- **Guide gate.** The harness holding back, once per context, a tool call that is a guide event while a guide that event names fits the agent's role and is not in context, listed in the prompt or hidden. Its reason names those guides and says to run the call again.
- **Held event.** A **guide event** that the **guide gate** has held back once in an agy conversation, recorded so later hook runs in that conversation let it through.

## Compaction

Terms for what an agent keeps when pi compacts its session.

- **Compaction summary.** The text the harness writes, in the root and every delegate, in place of the turns a compaction drops. It holds the **anchor**, the **narrative**, the **restored guides**, and the names of the **listed guides**.
- **Anchor.** The document a compaction summary carries whole: a root's state file, or a delegate's task message, with an owner's **steps file** after it.
- **Narrative.** The part of a compaction summary that tells the work so far: the goal, the constraints still in force, the open work and the next steps.
- **Guide budget.** How much guide text one compaction summary restores.
- **Restored guide.** A guide that was **in context** before a compaction and fits in the guide budget, whose body the compaction summary carries. Not a reload, which restarts pi's extensions.
- **Listed guide.** A guide that was in context before a compaction but falls past the guide budget, so the summary names it for the agent to read again.

## Checks

Terms for the check and queue commands.

- **Receipt.** The record of a check that passed on one tree, with what it printed, which the same command on the same tree prints instead of running again. A check with **check inputs** keys its receipt on those inputs, so an edit outside them reuses it.
- **Check inputs.** The paths a gate reads, listed for its script in `package.json`, which always counts too. A script with no list keys on the whole tree.
- **Worktree.** Where a check ran: one checkout of a repository, and the tree it would commit with every tracked, edited and untracked file added. Worktrees of one repository share receipts, and separate clones do not.
- **Caller in line.** A process in a queue, waiting for one of its places or holding one, known by its pid, its command and its folder. The code calls it `Holder`, which is not the owned-work **Holder**.

## Footer

Terms for the footer, which replaces pi's own.

- **Stats line.** The footer's second line, which shows the session's time, cache hit rate, cost and context use in place of pi's token counters. The footer's other lines match pi's.

## Cache

Terms for the cache feature. **Cache miss** is under Cost.

- **Miss cause.** What a cache miss records as a reason it happened: idle past the cache lifetime, a model change, a compaction, a context edit, a changed prompt or changed tools. A miss with no cause is one none of these explains.
- **Request head.** The system prompt and tool declarations a request sends ahead of the conversation. The cache feature compares it with the last head that reached the model, so it catches a prompt or tools change a hook makes only inside the request.

## Merge

Terms for what lets an agent merge a pull request.

- **Verdict.** A verifier's recorded result on one pull request at one head commit: a pass, a pass with notes, a fail, or incomplete. Recorded verdicts are advisory review records for Shipping, and the **merge gate** does not enforce them. Not the check a direct fetch gets in Web.
- **Carry.** A verdict carries to a newer head when the pull request's diff there has the same `git patch-id --verbatim` as at the verdict's head. Carry is an advisory review rule for Shipping, and the **merge gate** does not enforce it.
- **Merge confirmation.** The one-shot prompt that an active primary root's TUI opens over the **control socket**, where the human enters the exact pull request number to authorize a single ready merge.
- **Merge gate.** The check that requires pull request readiness: state `OPEN`, checks `pass` or `none`, and `APPROVED` or an absent review decision. For a primary root, it also requires an explicit merge method and a **merge confirmation** of the exact pull request number in the active TUI. It then reads the pull request a second time and refuses if the target changed. When the second read matches, it runs `gh pr merge` on the canonical pull request URL with `--match-head-commit`. It refuses `--admin`, `--auto`, `gh stack merge`, `gh api` merges, and external publishing by a **delegate**, **watch**, or **serve**. In a standalone outside human shell, it runs a ready merge in one read on the canonical URL with `--match-head-commit` while still refusing those prohibited forms.
- **Push guard.** The check that refuses a push to a **shared branch** on a remote that is not a local path, and refuses any external push by a **delegate**, **watch**, or **serve**.

## Work

Terms from the root role for the work the human hands the agent.

- **Destination.** What the end product should be, in the human's words "the shared understanding we settle in a discussion about the end product". It is settled once its **acceptance criteria** can be written without guessing a product call.
- **Acceptance criteria.** A task's own checks, settled with the human: behaviors the agent can run or observe that show the destination is reached.
  _Avoid_: DoD
- **Definition of Done.** The standing project bar every change meets: tests pass, no regressions, behavior verified at runtime, docs updated. It adds to a task's acceptance criteria rather than replacing them.
- **Approach.** How the work reaches the destination. The agent owns it, and it "is more malleable", because "things has to be adapted given the discoveries of unknowns".
- **Spec.** The document holding the destination, its acceptance criteria and constraints, for work that spans sessions. It leaves the approach to the builder.
- **Grant.** The human's words, such as "run until done", that let the agent work without stopping for the rest of the session.
- **Shared documents.** The two documents every role reads for its area: the glossary for what a word means, and the coding standards for the mechanical rules. The **why** skill covers why the code is the way it is.
- **Handoff PR.** A PR against trunk that the human reviews, one per independent slice of the work and one for the slices coupled in code. Not a handoff note, which one session writes for the next.
- **Shared branch.** In the human's words, "a branch that is used by multiple people, for example staging or prod", or main. The agent's work reaches one only through PRs.
- **Trunk.** The shared branch a PR targets. Not always main: a PR against staging has staging as its trunk.
- **Work branch.** A branch that is not shared, which the agent may create, rebase, stack, and merge PRs between.
- **State folder.** The folder outside the repo where work that outlives a turn keeps its state file and decision trail. Agents write it through their tools.
- **State file.** A work's `STATE.md`, its one memory file, which every root compaction carries whole.
- **Steps.** The checklist of the playbooks an agent runs: one line per step, plus its own items. The first open line is the current step.
  _Avoid_: todo list
- **Steps file.** An owner's own file for its **steps**, named in its brief and carried by its compaction.
- **Runbook.** Steps a person or agent runs by hand against production, such as a one-off data fix, each with its expected output, run only as the version a reviewer passed. Not a **steps file**, which is an owner's own checklist.
- **State label.** The hc label on a root agent's own terminal that names the state folder its session last wrote to.
- **Trace and Actions panels.** herdr-app panels that draw the steps and decision trail, or the waiting items, of the focused agent's root.
- **Fault.** A finding that counts: it fails an acceptance criterion, a gate, or a doc line, a user in good faith has a path to it, or it causes harm that cannot be undone. An ordinary outside failure, such as a network or a dependency, is on a user's path.
- **Debt.** Something that behaves correctly but costs us again at every change or run: a workaround, a duplicate, a layer that only forwards, a slow check, a design nobody can justify. Not a **known limit**, which costs nothing until its case occurs.
  _Avoid_: tech debt, cruft
- **Known limit.** A finding that is not a **fault**: it fails no acceptance criterion, gate, or doc line, no user in good faith has a path to it, and it does no harm that cannot be undone. The work leaves its case unbuilt, and the code rejects it loudly rather than answer wrongly. Not a **cut**, and not **debt**.
- **Cut.** A finding whose fix keeps behavior and removes more production code than it adds: **debt** paid by deletion, such as duplicated logic, a module that fails the deletion test, a guard for an impossible case, dead code, or an option nobody asked for. The verdict on the **cut pass** branch confirms the behavior kept.
- **Cut pass.** One owner that applies cuts across a **wave**'s combined diff. Subtraction is its whole task.
- **Frontier.** The tickets whose blockers are all done.
- **Wave.** The slices that were on the frontier together and have landed.
- **One-way door.** A shape that is costly to undo once other work builds on it: a schema, a wire format, or an interface another slice builds on.
- **Non-goal.** Something a ticket says its closing PR leaves out.
- **Dispute.** One fresh reader's challenge to a plan or brief before anyone builds on it: what should not exist, what it costs the people who live with it, and the simplest thing that reaches the goal. Not a review, which checks work against its brief.
- **Repair round.** A fix pushed after a PR's full review, and the check that judges it.
- **Decision trail.** The record of each decision the agent made, with its why, evidence, and result.
- **Waiting item.** Something the work needs from the human that no agent can do, listed in the state file with what the human must do.

## Driver

Terms from the scenario driver, which proves a runtime fact against the real pi.

- **Run core.** The terminal core a driver run starts for itself, which every pi of the run starts its delegates in.
- **Message.** A prompt or a steering message as a scenario writes it: its text, or its text and images.
- **Loaded record.** What one pi of a run runs on, as the probe extension inside it reports it. Its own pi version can differ from the pi the driver resolved.
- **Session.** In the driver, one pi session file as it stood when the driver read it.
- **Session id.** The id in a pi session file's header. Owned work records a delegate's in its ledger.
- **Settled reply.** The root's last turn-ending text, once every job it started has settled and no owned-work entry follows it.
- **Scripted model.** A local model server a scenario starts, which answers every pi of the run with the turns the scenario's reply function picks, so the run makes no live model call.
- **Fake server.** A local HTTP server, started with `fakeServer` by a test or scenario, that answers each request body with the function it is given.
