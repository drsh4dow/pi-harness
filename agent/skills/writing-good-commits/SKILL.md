---
name: writing-good-commits
description: Committing, or rewording or resizing commits during a rebase.
disable-model-invocation: false
---

# Writing good commits

A human or an agent reads a commit months later in `git log`, `git blame`, and `git bisect`, about to change this code or undo it. They have the diff beside it and no PR or chat. The subject names the change, and the diff shows it. The body is the long memory of why, so it holds only the why the code cannot carry.

Edit the prose with the **unslop** skill: read its `SKILL.md` in full and apply it.

## Size

- Put one logical change in each commit, unless a project demands a slow gate before every commit, where **principle-sequence-verifiable-units** makes the whole work one commit. A change across many files is still one commit, and two changes in one file are two commits.
- A fix that follows a review is a new commit on top. Leave the reviewed commits as they are.
- Move or rename code in its own commit, with no edits mixed in.
- Split a commit whose message you cannot summarize in one subject.

## Subject

Use Conventional Commits, `type(scope): subject`.

- The type is one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert`, or `style`. A commit that fits two types is two commits.
- The scope is a noun for the area, such as `owned-work` or `web`. Reuse the scopes in `git log --no-merges --format=%s -- <files>`.
- Write the subject in the imperative, so it completes "If applied, this commit will …". Start it lowercase unless it starts with an identifier or a proper noun, and end it without a period.
- Aim for 50 characters, and keep the whole header within 72.
- Say what changes, uniquely within the series. A bare file name or "address feedback" says nothing in `git log --oneline`.
- Mark a breaking change with `!` before the colon, such as `feat(api)!: drop the v1 routes`.

## Body

Write the subject and stop. Most commits end there, because the rest has a home already:

- The subject names the change and its purpose.
- The diff shows what the code did before and what it does now, and what it leaves undone by its absence.
- A test in the diff shows the failure a fix ends, and a name says what a thing is.
- An ADR weighs the alternatives, when the choice passes the ADR bar.
- The PR holds the story of the problem, the proof that the change works, the commands you ran, and the review rounds.

The body is the home of one thing, the why the code cannot carry. That is a fact from outside the repository that forced the change or decided its shape: a failure seen in a real run that no test reproduces, a number you measured, a dependency's behavior, or a constraint someone set. State it in at most three sentences, and write nothing else in the body.

When you have no such fact, the commit has no body.

Start a body after one blank line and wrap it at 72 columns. Make it self-contained: summarize a discussion rather than only linking it, and cite another commit as `abc1234 ("subject")`.

## Trailers

End with one trailer block after a blank line, one `Token: value` per line. Use only these:

- `BREAKING CHANGE: <what breaks and how to migrate>`, alongside the `!` in the header.
- `Closes #N` for an issue the commit resolves.
- `Refs: #N` for a related issue or commit it does not resolve.

Add no `Co-Authored-By` or other attribution trailer. The user is the author of every commit.

## Example

Most commits are a subject alone:

```text
refactor(web): move the cache key into its own module
```

A fact from outside the repository gets a body:

```text
fix(owned-work): kill the child tree when the launcher exits

A process cannot catch SIGKILL, so cleanup inside the launcher never
ran.

Closes #142
```

The diff shows the process group and the exit hook that kills it, and its test shows the grandchildren left running. Only the signal's behavior is missing from them, so it is the whole body.

The same change written badly:

```text
Fixed stuff in owned-work and also updated docs.

Changed launcher.ts to call process.kill. Updated README. Ran tests.
```

It has no type or scope, uses the past tense, ends in a period, mixes two changes, restates the diff and the process, and never says why.
