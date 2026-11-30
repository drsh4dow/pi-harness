---
status: accepted
---

# A commit body holds only a fact from outside the repository

Amends ADR 0028 and ADR 0031.

The commit skill asked a body for the problem, the approach with its rejected alternatives, and the impact. That is the list git's own SubmittingPatches gives for a patch sent by mail. Here a pull request body already briefs the reviewer (ADR 0023), so the commit body said it a second time. Of the last 300 commits on main, 295 had a body, with a median of 58 words. In a blind labelling of commit messages written under that skill, 75 of 98 body sentences said again what the subject, the diff or a test showed. In the human's words, the body "should be optional and only used to explain decisions and why the code cannot carry", because commit messages are "the long memory of the decisions trail for agents and humans alike".

So every fact has one home, and the writing-good-commits skill holds the rule. The subject names the change and its purpose. The diff shows what the code did and what it does, and what it leaves undone by its absence. A test shows the failure a fix ends, and a name says what a thing is. An ADR weighs the alternatives of a choice that passes the ADR bar. The pull request holds the story of the problem, the proof and the process. The body holds what is left: a fact from outside the repository that forced the change or decided its shape, such as a failure seen in a real run, a measurement, a dependency's behavior or a constraint someone set, in at most three sentences. A commit with no such fact has no body.

Two older rules change with it:

- ADR 0031 sent the reason for a choice too small for an ADR to the body of the commit that makes it. Only a reason that is a fact from outside the repository goes there now. Any other is deleted with its comment. The comment check's message, Comment Sicko and the no-comments skill say so.
- ADR 0028 had the commit body carry the output of `bun run cases`. That output is proof, so the pull request's Verification carries it.

`tools/cases/cases/messages.ts` and `tools/cases/cases/cadence.ts` hold the prompt cases.

## Considered options

- **Three kinds of sentence: a rejected alternative, what the change leaves undone, and an outside cause.** Rejected by the human. The code already shows what a change leaves undone, "as negative space", and rejected alternatives are "for the ADRs to state".
- **One test on every sentence: delete what a reader could write from the diff.** Rejected. Replayed on real commits that had nothing to add, it left a body on 4 to 9 of 9 messages, because the motive of a change always passes it.
- **A commit hook that caps the body's lines.** Not built. A cap cuts a fact as readily as a restatement, and under the rule no replayed body ran past three sentences.
- **Every why in the body, because a pull request is invisible in `git blame`.** This is TigerBeetle's rule. Kept for the why the code cannot carry, and rejected for the why a subject and a test already give.

## Consequences

- `git log` no longer tells the story of a change or proves it. A reader without the pull requests has the subject, the diff and at most three sentences.
- A small choice whose reason the code shows leaves no written record once its comment goes.
- A model with thinking off still wrote a body of one or two sentences for 18 of 50 replayed commits with no outside fact, against 10 of 50 at medium thinking and 50 of 50 under the old text.
- The pause-safely playbook still asks for one line in the body of a `wip:` commit when the tree is broken.
