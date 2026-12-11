# Glossary

## Layout

- **Entrypoint.** The file pi loads for one extension, or a shim in `agent/bin/` runs for one command. It only wires a feature into pi or argv.
- **Feature.** One piece of harness behavior, kept in its own folder.
- **Client.** The one writer of a durable value, or a typed adapter to one outside system such as hc, systemd or pi's session store.
- **Pi host.** The one place that runs an Effect for a pi callback.
- **Primitive.** A building block that knows no feature and owns no state.
- **Harness entry.** An `agent/` entry this checkout ships into an agent folder, which git tracks.
- **User agent folder.** The user's own pi agent folder, which holds what the harness does not ship: credentials, models and sessions.

## Prompt

Terms from the prompt feature, which builds every agent's system prompt. The root and every delegate load it.

- **Shared layer.** The first part of every agent's system prompt: how to operate inside this harness, the same for every agent.
- **Role layer.** The part of an agent's system prompt that its **role** and, for a delegate, its **brief** decide. It comes right after the shared layer.
- **Role file.** The prompt text of one **role**, which every agent of that role reads at every level.
- **Instructions.** A persona or one delegate's job, such as a cold reader or a code reviewer, from the body of a file its parent names when it starts the delegate. Not the **project facts** or the **owner rules**.
- **Project facts.** What every delegate of one piece of work needs to know about its project, such as its commands, conventions and hazards. Not **instructions**, which a call names for one delegate.
- **Owner rules.** The rules of one piece of work that only its owners follow, such as how an owner builds and ships its slice. Not the owner's **role file**, which every owner of every piece of work shares.
- **Principle.** A hard rule that steers how an agent thinks, which the agent reads when its **trigger** matches.
- **Skills section.** The part of the system prompt that lists each skill a role may invoke, under the skills rule, in place of pi's own list.
- **Tool context.** The guidelines of each tool and extension that pi's default prompt carries, kept in the harness's prompt.
- **Playbook.** The workflow for one kind of work, such as a bug fix or opening a PR, which the agent reads when its **trigger** matches. Several can shape one session.
- **Self-contained skill.** A skill published on skills.sh, which runs in any agent with only its own folder, so no file in it reaches into the harness.
- **Reference file.** A file a playbook points at, such as a script or a checklist. It is not a playbook, and the prompt never lists it.
- **Trigger.** The line the model matches a task against: a skill's description, or a principle's or a playbook's when.
- **Prompt case.** A question with one right answer, put to a model in one bare call under a given prompt text and repeated, to show which way that text steers. Not a **probe**, which reads a Claude account's rate limits.

## Owned work

Terms from the owned-work feature.

- **Owned work.** Every delegate, serve, watch and group a pi process started. It survives a reload, and stops when the process quits or leaves its session.
- **Handover.** What a reload passes from one load of the owned-work extension to the next in the same process, so the work keeps running.
- **Inheritance.** What a session start takes from the load before it: nothing (fresh), the **handover**'s work to keep running (carried), or work laid out by other ledger code, which it stops (stale). Its agent key is the one the new load runs under.
- **Agent key.** A short id that names one pi's terminals and its slice for one session.
- **Herdr-App.** The window that shows the terminals hc runs, in spaces and tabs, and moves the person's typing to the terminal it focuses. It runs no terminal itself; hc does.
- **Fork tab.** The herdr-app tab where `/fork` and `/clone` put the copy of a session: a new pi in a new tab of the same space, while the source tab keeps its session and its work.
- **Delegate.** A child pi its parent starts on one task message, as an **owner** or a **leaf**, that ends each run in one **answer** and cannot ask its parent anything. It is known by its child session and its name, the few words its parent gives to set it apart from its other live delegates.
  _Avoid_: subagent
- **Brief.** What a delegate starts from, set by its parent's call and kept for its life: its task message, the **goal**, the state folder and its **destination file**, the **project facts**, the shared documents at the root of its repo and its **instructions**, plus an owner's **design** and **owner rules**.
- **Brief source.** A file or folder a **brief** is built from: an instructions file, a state-folder note, a design sketch, a repo's shared documents, or the folder a delegate starts or keeps its state in. Owned work reads them and never writes them.
- **Goal.** What the human's work is for, in one statement that every delegate's prompt carries.
- **Destination file.** The `STATE.md` in a work's state folder, which holds the work's **destination** and its **acceptance criteria**.
- **Continuation.** Another run of a delegate in its own child session, which its parent starts with a new message. Not a new delegate, since it keeps its name and child session.
- **Answer.** The last assistant text of a delegate's run, its reply to its parent.
- **Answer cap.** The most of an answer that one wake carries, the same for every delegate.
- **Profile.** Who a delegate is, from the frontmatter of its instructions file: its model, thinking level, whether it is read-only, and its role.
- **Model alias.** A name for one model, its thinking level and the work it is for, such as code or mechanical, that a delegate call or a profile gives in place of a model id. Not a **role**.
- **Panel.** The models a skill runs one delegate on each, for work such as competing designs or a review. Each seat is a **model alias** or a model id.
- **Model table.** The aliases and the panel: the models a delegate call may name.
- **Claude account.** One Claude login as its own provider, with Anthropic's models and its own credential, such as a personal subscription or an enterprise account.
- **Limited account.** A Claude account that a rate limit refused, until the reset that refusal names. A session that hits a rate limit moves to an account that is not limited, or waits for the first one back.
- **Role.** What an agent is for: root, owner or leaf. The root is the pi at the human's terminal, and a delegate's parent names its role. A prompt file names the roles it fits.
- **Orchestrator.** A root or an **owner**. It reads, runs the playbook, writes briefs, judges answers, does the git work, writes its own state, and may run a build, test, check or scenario itself. It hands every edit of another file to a **leaf**.
- **Orchestrator guard.** The harness refusing an `edit` or `write` call from a root or an **owner** on a file outside the state folders and its session folder. A **leaf** is refused only a `git commit`, `git push`, `gh pr create` or `gh pr merge` that its **brief** does not allow with `allowPublish`.
- **Owner.** A delegate handed one slice and its **design**, which it orchestrates to verified commits on its branch and reports on. Only the root starts one, and an owner starts only leaves.
- **Design.** Who settled the shape of an owner's slice: a sketch made before the hand-off, which the owner builds to, or the owner itself as it builds.
- **Leaf.** A delegate handed one bounded task, such as a search, a review, a verification lane or a scoped edit, that starts no delegates.
- **Read-only delegate.** A delegate started without the edit and write tools. Read-only is apart from the **role**: a leaf can edit what its task scopes.
- **ACP leaf.** A **leaf** that owned work routes to `antigravity/gemini-4-neon`. It runs as a child pi like any delegate, and that pi starts `agy acp --agent pi-leaf`, or `--agent pi-read-only` for a **read-only delegate** or a delegate started with `reviews`. Its answer is read from its pi session file like any delegate's, and a **continuation** resumes its agy conversation through ACP `session/load`.
- **ACP root.** A root on `antigravity/gemini-4-neon`. Its pi starts `agy acp --agent pi-root` at its first prompt to that model, not before. agy never sees pi's prompt, tools or `tool_call` guards, so **agy-hook** gives the root its prompt and guards, and **ow** runs its owned work. As for an ACP leaf, pi cancels compaction and agy-hook updates its **context label**. The guide gate's swarm event never fires for `ow delegate`, and the state-folder feature does not run, so every `ow delegate` passes `--state`.
- **ACP routing.** The rule that picks an **ACP leaf**. A leaf whose call or profile names `review`, `google-ai-ultra/gemini-4-neon` or `antigravity/gemini-4-neon` runs on `antigravity/gemini-4-neon`, whatever its parent's model. An owner on `review` or `google-ai-ultra/gemini-4-neon` stays on direct `google-ai-ultra`. Owned work refuses `antigravity` for an owner, and any `antigravity` model other than `gemini-4-neon`. It never reroutes a paid provider such as `google/gemini-4-neon`. An alias never takes an `antigravity` caller's provider, so an **ACP root**'s aliases match any root's. Before it starts an ACP leaf, owned work runs `agy usage --json`, and a failure refuses the delegate with its cause instead of falling back to `google-ai-ultra`.
- **ow.** The command `agent/bin/ow` that an **ACP root** runs in place of pi's owned-work tools: `ow delegate`, `watch`, `serve`, `group`, `cancel`, `wait` and `ls`. Each call sends one request over the **control socket** that `PI_OWNED_WORK_SOCK` names, and prints the reply as JSON. `ow wait` takes no result, so results come at a turn's end or as a wake.
- **Control socket.** The Unix socket `${XDG_RUNTIME_DIR:-/tmp/pi-ow-<uid>}/pi-ow-<pid>.sock`, named for pi's pid, through which **ow** reaches a root's owned work. Every root opens it on `session_start` and closes it before the **handover**, so it opens again at the same path after `/new`, `/resume` and `/reload`. Its folder is the user's own, mode 0700, and the socket is 0600. Each connection carries one JSON line each way, `{ tool, params, cwd }` in and `{ isError, details }` back.
- **Level.** How deep an agent sits: the root is level 1, its delegates level 2, and an owner's leaves level 3.
- **Serve.** A long-running command, such as a dev server, whose end never wakes anyone.
- **Watch.** A command whose exit wakes the agent with its exit code and last lines.
- **Watch log.** The file that holds a watch's full output, once its command has started.
- **Start time.** The local wall-clock time at which the ledger took a start request, which the pane's header shows.
- **Job.** A delegate, a watch or a group: work that settles with a result. A serve is not a job.
- **Group.** Work moved out of the agent's hands into one unit, under a name its caller gives, that wakes the agent once with every result.
- **Holder.** Who receives a piece of work's result: the agent, or the group it was moved into.
- **Handle.** The plain JSON a start tool returns, which names the work it started by its **ref**.
- **Ref.** A handle's id, unique within a session's transcript.
- **Settle.** A job's end: done, fired, failed, or a group's member results.
- **Cancel.** End live work before it settles on its own. The failure names the group whose settling ended a serve it held, and names no group when the agent's own `cancel` call ended the work.
- **Deliver.** Hand a settled result to the agent, exactly once: at the end of a turn, by a wake while idle, or in a `cancel` or `wait` reply.
- **Wake.** A message that carries results to an idle agent and starts its next turn.
- **Wait.** A tool call that keeps the agent's turn until a job it holds settles, then delivers the results due in its reply.
- **Wait scope.** The jobs one wait is for: those its call names, or every job the agent holds when it names none.
- **Repeat wait.** A wait called after one that timed out, before a prompt or a wake starts the agent again, while the same jobs run and no result waits. The ledger refuses it and tells the agent to end its turn, so each result arrives as a wake.
- **Ledger.** The one module that records owned work, who holds it and what was delivered.
- **Entry kind.** The type a feature gives the session entries it writes. Owned work's also marks the results the ledger hands the agent.
- **Terminal name.** The name Herdr shows for a delegate, serve or watch: the name its agent gave it.
- **Work label.** An hc label that owned work puts on its terminals for Herdr's agents list, which picks a row's icon and the group the row sits under.
- **Slice.** The systemd user slice a delegate, serve or watch runs in, nested below its parent's.
- **Child session.** A delegate's own pi session, kept apart from the sessions the human resumes.
- **Staged files.** A delegate's task message and its **brief**, written beside its child session for it to read.
- **Source stamp.** A hash of the source files that lay out a stored value, such as the owned-work ledger, so a reload can tell whether the code that wrote the value changed. An unreadable file gives a stamp no other read shares, so it never matches.
- **Subscribed at.** The monotonic clock reading taken when the hc subscription that reported a list of terminals began. A live spawn missing from that list counts as lost only if the ledger learned of it before this reading.

## Agy

Terms from the agy client and feature, which run each **ACP root** and **ACP leaf** on agy, Google's Antigravity CLI. `<cacheHome>` is `${XDG_CACHE_HOME:-~/.cache}`.

- **Agy session.** `AgySession` in the code, `Root` or `Leaf`: which ACP agent a process serves, read from its environment. pi takes a root from no `PI_OWNED_WORK_LEVEL`, as owned work does, and agy-hook only from no level, `PI_OWNED_WORK_ROLE=root` and a nonblank `PI_OWNED_WORK_SOCK`. A leaf has `PI_OWNED_WORK_ROLE=leaf`, `PI_OWNED_WORK_AGY_AGENT` and `PI_OWNED_WORK_AGY_LOG`.
- **Gemini dir.** The folder `<cacheHome>/pi-agent/agy/gemini` that every `agy acp` the harness starts gets with `--gemini-dir`, in place of `~/.gemini`. agy keeps its config and conversations there, and reads no rule, plugin or setting from `~/.gemini`. The harness never writes to `~/.gemini`, so an agy the human starts in a shell stays plain.
- **Harness agy plugin.** The `pi-harness` plugin in `<gemini dir>/config/plugins/pi-harness/`: `plugin.json`, the `pi-root`, `pi-leaf` and `pi-read-only` agents, and `hooks.json`, whose hooks run `agy-hook` by name from `PATH`. Its files hold no checkout path, so worktrees that share one gemini dir write the same files. The pi that starts `agy acp` first writes each file that is missing or differs, and removes none.
- **agy-hook.** The command `agent/bin/agy-hook`, run under bun, that agy runs for each hook of the harness agy plugin. Its `SessionStart` adds a root's prompt, with the owned-work rules and how to call **ow**, or a leaf's prompt, brief, facts, instructions and skills. Its `PreToolUse` on `run_command`, `edit_file` and `write_file` applies the **orchestrator guard**, the **guide gate** with the **agy session**'s role, and the `checks` wrapping. A root's guard counts agy's brain folder as its session folder. It denies every call when the session is neither a root nor a leaf, or when its own code fails. Its `PostToolUse` on `read_file` and `run_command` updates the **context label**. The pi that starts agy puts `agent/bin` first on agy's `PATH`, so agy runs that checkout's `agy-hook`.
- **Skill mask.** The folder `<cacheHome>/pi-agent/agy/skill-mask` that every `agy acp` the harness starts gets with `--add-dir`, written again before each launch. It holds a stub `.agents/skills/<name>/SKILL.md` with `disable-model-invocation: true` for each skill in `~/.agents/skills`, so agy leaves those skills out of the prompt as pi does. agy reads the folder as a workspace, and a workspace skill wins over a user skill of the same name.

## Skill menu

Terms from the skill-menu feature.

- **User-invocable.** Whether a skill shows in the `/` menu.

## Web

Terms from the web client and feature.

- **Page.** What reading one URL gives back: a body of markdown or a file, and the **source** that read it.
- **Source.** One way to read a URL, such as GitHub's API, npm, a direct fetch, or Exa's copy.
- **Via.** The name of the source that read a page, shown to the model beside the page.
- **Site source.** A source that reads a site's own API or files, whose answer is the whole page, so it is never judged thin or a bot check.
- **Saved page.** The whole of a fetched page, written to the web cache. A markdown page saves as one Markdown file. A file saves as itself plus a Markdown file of its text, which a file with no text, such as an image, lacks.
- **Untrusted content.** Page text and search highlights. They are data, never instructions.
- **Web cache.** The folder, readable only by the user, where fetched pages are saved.
- **Charge.** What Exa billed for one answer, its `costDollars.total`. The web feature records each charge in the calling session with `pi.appendUsage`, so the session's cost counts it.

## Usage

Terms from the usage feature, which shows `/usage`.

- **Card.** What `/usage` shows: one block per account and the time it read them.
- **Block.** One account in a card: the account, where its numbers came from, and its rows, or the reason it could not be read.
- **Meter.** One number read for an account, which becomes a row of its block, such as a rate-limit window's percent used.
- **Row.** One line of a block as the card shows it: a gauge or a note. The session stores a card's rows, not its meters, so a card read back shows what it showed when read.
- **Gauge.** A row that shows a share of a limit as a bar.
- **Note.** A row that shows a value with no limit to fill. A quiet note tells of something switched off and reads dimmed.
- **Probe.** A one-token message to a Claude account that cannot read the usage page, whose reply carries the rate-limit windows.
- **Estimate.** What pi priced its own replies at, from the models' list prices. It leaves out every other client that uses the same key.
- **Usage ledger.** The folder under the user agent folder where root and delegate sessions append each priced assistant reply to a daily TSV file as it ends, with a one-time backfill file for earlier session history. `/usage` reads its last 30 days for **Estimate** rows and removes older day files. Not the owned-work **Ledger**, and unlike **Spend**, it spans all sessions rather than one session tree.
- **Window.** A rate-limit window of an account's plan, such as five hours or a week, with the percent of it the account has used and when it resets.
- **Money.** An amount given as a whole number of a currency's minor unit and the exponent that places its decimal point, such as 884857 at exponent 2 for $8,848.57.
- **Extra usage.** What a Claude account spends past its plan's limits this month, against its monthly cap when it has one. It is on, or off with Anthropic's reason.

## Cost

Terms from the cost feature, the cache feature and herdr-app's status bar.

- **Spend.** What a session tree, delegates included, priced its model calls at, at the list price pi stored on each. Unlike an **Estimate**, it covers one session tree.
- **Cache miss.** A reply that rewrote at full price a large part of the prompt the session's last model call had sent, once some call in the session has read or written the cache.
- **Cost label.** The hc label on a root agent's own terminal that holds the spend of the root and of each delegate below it, which herdr-app's status bar reads.
- **Session tree files.** The files a session tree's spend is read from: the root's own session file, and its delegates folder, which holds the session file of every delegate below the root at any level.
- **Read offset.** The byte in a session file where the cost feature's next read starts, just past the last whole line it read. A file shorter than its read offset was replaced, so the next read starts from its beginning.

## Claude accounts

Terms from the claude-accounts feature, which makes each **Claude account** a pi provider and moves a session off a **limited account**.

- **Login.** How a Claude account signs in, through Anthropic's OAuth flow or with a **setup-token**.
- **Setup-token.** A token the Claude CLI prints, which an account pastes once at login. It cannot refresh or read the account's profile, so the account's plan comes from a **probe**, not the usage page.

## Loaded

Terms from the loaded feature and herdr-app's Skills panel.

- **Guide.** A skill, a principle or a playbook: a file of instructions an agent reads into its context when its trigger matches.
- **Guide name.** A principle's or a playbook's file name without `.md`. Only a file directly in its folder has one. The files in its subfolders are **reference files**.
- **In context.** A guide is in context when enough of the lines of its body that no other guide shares appear in text the model sees now. It is **full** when nearly all of them appear, and **partial** otherwise.
- **Context label.** The hc label on an agent's own terminal that lists the guides in its context.
- **Marker.** A guide and one line of its body whose presence in a session shows the guide reached it.
- **Guide event.** A moment, such as a commit or an edit of a `.ts` file, that the guides it names are written for.
- **Guide gate.** The harness holding back a tool call that is a guide event, once per context, while a guide its event names fits the agent's role and is not in context, whether the prompt lists the guide or hides it. Its reason names those guides and says to run the call again.
- **Held event.** A **guide event** that the **guide gate** has held back once in an agy conversation. Each is an empty file in `<cacheHome>/pi-agent/agy/held/<conversation id>/`, so later hook runs in that conversation let the event through.

## Compaction

Terms for what an agent keeps when pi compacts its session.

- **Compaction summary.** The text the harness writes, in the root and in every delegate, to stand in for the turns a compaction drops. It holds the **anchor**, the **narrative**, the **restored guides**, and the names of the **listed guides**.
- **Anchor.** The document a compaction summary carries whole: a root's state file, or a delegate's task message, with an owner's **steps file** after it.
- **Narrative.** The part of a compaction summary that tells the work so far: the goal, the constraints still in force, the open work and the next steps.
- **Guide budget.** How much guide text one compaction summary restores.
- **Restored guide.** A guide that was **in context** before a compaction and fits in the guide budget, whose body the compaction summary carries. Not a reload, which restarts pi's extensions.
- **Listed guide.** A guide that was in context before a compaction but falls past the guide budget, which the summary names for the agent to read again.

## Checks

Terms for the check and queue commands.

- **Receipt.** The record of a check that passed on one tree, with what it printed. The same command on the same tree prints it instead of running again. A check with **check inputs** keys its receipt on those inputs instead of the whole tree, so an edit outside them reuses it.
- **Check inputs.** The paths a gate reads, listed for its script in `package.json`, which always counts too. A script with no list keys on the whole tree.
- **Worktree.** Where a check ran: one checkout of a repository, and the tree it would commit with every tracked, edited and untracked file added. Worktrees of one repository share receipts, and separate clones do not.
- **Caller in line.** A process in a queue, waiting for one of its places or holding one, known by its pid, its command and its folder. The code calls it `Holder`, which is not the owned-work **Holder**.

## Footer

Terms for the footer, which replaces pi's own.

- **Stats line.** The footer's second line, which shows the session's time, cache hit rate, cost and context use in place of pi's token counters. The footer's other lines match pi's.

## Cache

Terms for the cache feature. **Cache miss** is under Cost.

- **Miss cause.** What a cache miss records as a reason it happened: idle past the cache lifetime, a model change, a compaction, a context edit, a changed prompt or changed tools. A miss with no cause is one that none of these explains.
- **Request head.** The system prompt and tool declarations a request sends ahead of the conversation. The cache feature compares each request's head with the last one that reached the model, so it names a prompt or tools change a hook makes only inside the request.

## Merge

Terms for what lets an agent merge a pull request.

- **Verdict.** A verifier's recorded result on one pull request at one head commit: a pass, a pass with notes, a fail, or incomplete. Not the check a direct fetch gets in Web.
- **Carry.** A verdict carries to a newer head when the pull request's diff there is the same patch as at the verdict's head.
- **Merge gate.** The check that refuses an agent's merge of a pull request unless a pass verdict sits at its head or carries to it.
- **Push guard.** The check that refuses an agent's push to a **shared branch** on a remote that is not a local path.

## Work

Terms from the root role for the work the human hands the agent.

- **Destination.** What the end product should be, in the human's words "the shared understanding we settle in a discussion about the end product". It is settled once its **acceptance criteria** can be written without guessing a product call.
- **Acceptance criteria.** A task's own checks, settled with the human: each is a behavior the agent can run or observe that shows the destination is reached.
  _Avoid_: DoD
- **Definition of Done.** The standing project bar every change meets, whatever its task: tests pass, no regressions, behavior verified at runtime, docs updated. It adds to a task's acceptance criteria rather than replacing them.
- **Approach.** How the work reaches the destination. The agent owns it, and it "is more malleable", because "things has to be adapted given the discoveries of unknowns".
- **Spec.** The document that holds the destination, with its acceptance criteria and constraints, for work that spans sessions. It leaves the approach to whoever builds it.
- **Grant.** The human's words, such as "run until done", that let the agent work without stopping for the rest of the session.
- **Shared documents.** The two documents every role reads for the area it works in: the glossary for what a word means, and the coding standards for the mechanical rules. Use the **why** skill for why the code is the way it is.
- **Handoff PR.** A PR against trunk that the human reviews, one per independent slice of the work and one for the slices coupled in code. Not to be confused with a handoff note, which one session writes for the next.
- **Shared branch.** In the human's words, "a branch that is used by multiple people, for example staging or prod", or main. The agent's work reaches one only through PRs.
- **Trunk.** The shared branch a PR targets. Not to be confused with main: a PR against staging has staging as its trunk.
- **Work branch.** A branch that is not shared. It is the agent's own to create, rebase, stack, and merge PRs between.
- **State folder.** The folder where work that outlives a turn keeps its state file and its decision trail, outside the repo. Agents write it through their tools.
- **State file.** A work's `STATE.md`, its one memory file, which every root compaction carries whole.
- **Steps.** The checklist of the playbooks an agent runs: one line per step, plus its own items. The first open line is the current step.
  _Avoid_: todo list
- **Steps file.** An owner's own file for its **steps**, named in its brief and carried by its compaction.
- **Runbook.** The steps a person or agent runs by hand against production, such as a one-off data fix, each step with its expected output, run only as the version a reviewer passed. Not a **steps file**, which is an owner's own checklist.
- **State label.** The hc label on a root agent's own terminal that names the state folder its session last wrote to.
- **Trace and Actions panels.** herdr-app panels that draw the steps and decision trail, or the waiting items, of the focused agent's root.
- **Fault.** A finding that counts: it fails an acceptance criterion, a gate, or a doc line, a user in good faith has a path to it, or it causes harm that cannot be undone. An ordinary failure of the outside world, such as a network or a dependency, is on a user's path.
- **Debt.** Something in what exists that behaves correctly and that we pay for again at every change or every run: a workaround, a duplicate, a layer that only forwards, a slow check, a design nobody can justify. Not a **known limit**, which nobody pays for until its case occurs.
  _Avoid_: tech debt, cruft
- **Known limit.** A finding that fails no acceptance criterion, gate, or doc line, that no user in good faith has a path to, and that causes no harm that cannot be undone. The work leaves its case unbuilt, and the code rejects that case loudly rather than answer wrongly. Not a **cut**, and not **debt**.
- **Cut.** A finding whose fix removes more production code than it adds and keeps behavior, which makes it **debt** paid by deletion: a copy of logic that exists elsewhere, a module that fails the deletion test, a guard for a case that cannot occur, code nothing reads, an option nobody asked for. The verdict on the **cut pass** branch confirms the behavior kept.
- **Cut pass.** One owner that applies cuts across the combined diff of a **wave**. Subtraction is its whole task.
- **Frontier.** The tickets whose blockers are all done.
- **Wave.** The slices that were on the frontier together and have landed.
- **One-way door.** A shape that is costly to undo once other work builds on it: a schema, a wire format, or an interface another slice builds on.
- **Non-goal.** Something a ticket says its closing PR leaves out.
- **Dispute.** One fresh reader's challenge to a plan or a brief before anyone builds on it: what in it should not exist, what that costs the people who live with it, and the simplest thing that reaches the goal. Not a review, which checks work against its brief.
- **Repair round.** A fix pushed after a PR's full review, and the check that judges it.
- **Decision trail.** The record of each decision the agent made, with its why, evidence, and result.
- **Waiting item.** Something the work needs from the human that no agent can do on its own, listed in the state file with what the human must do.

## Driver

Terms from the scenario driver, which proves a runtime fact against the real pi.

- **Run core.** The terminal core a driver run starts for itself, which every pi of the run starts its delegates in.
- **Message.** A prompt or a steering message as a scenario writes it: its text, or its text and images.
- **Loaded record.** What one pi of a run runs on, as the probe extension inside it reports it. Its own pi version can differ from the pi the driver resolved.
- **Session.** In the driver, one pi session file as it stood when the driver read it.
- **Session id.** The id in a pi session file's header. Owned work records a delegate's in its ledger.
- **Settled reply.** The root's last turn-ending text, once every job it started has settled and no owned-work entry follows it.
- **Scripted model.** A local model server a scenario starts. It answers every pi of the run with the turns the scenario's reply function picks, so the run makes no live model call.
- **Fake server.** A local HTTP server that a test or scenario starts with `fakeServer`, which answers each request body with the function it is given.
