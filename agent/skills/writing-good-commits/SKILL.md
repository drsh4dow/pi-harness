---
name: writing-good-commits
description: Committing, or rewording or resizing commits during a rebase.
disable-model-invocation: true
---

# Writing good commits

A reader meets a commit months later in `git log`, `git blame`, or `git bisect`, with the diff and no PR or chat. The subject names the change. The body holds only the why the code cannot carry.

Edit the prose with the **unslop** skill. Read its `SKILL.md` in full and apply it.

## Size

- Put one logical change in each commit, unless a project demands a slow gate before every commit, where **principle-sequence-verifiable-units** makes the whole work one commit. Two changes in one file are two commits.
- A fix that follows a review is a new commit on top.
- Move or rename code in its own commit, with no edits mixed in.

## Header

Use `type(scope): subject`, at most 72 characters.

- The type is one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert`, or `style`. A commit that fits two types is two commits.
- The scope is a noun for the area. Reuse the scopes in `git log --no-merges --format=%s -- <files>`.
- The subject is imperative, completing "If applied, this commit will …". It starts lowercase unless its first word is an identifier or an acronym, and ends without a period. It says what changes, uniquely within the series, never "address feedback".
- Mark a breaking change with `!` before the colon.

## Body

Most commits are a subject alone. Write a body only for the why the diff cannot show, which the **why** skill reads back later: an architecture choice and the alternatives you rejected, or a fact from outside the repository that forced the change or shaped it, such as a failure seen in a real run that no test reproduces, a measured number, a dependency's behavior, or a constraint someone set. State it in at most three sentences after a blank line, wrapped at 72 columns. Cite another commit as `abc1234 ("subject")`.

## Trailers

End with one trailer block after a blank line, one `Token: value` per line. Use only these:

- `BREAKING CHANGE: <what breaks and how to migrate>`, with the `!` in the header.
- `Closes #N` for an issue the commit resolves.
- `Refs: #N` for a related issue or commit it does not resolve.

Add no `Co-Authored-By` or other attribution trailer. The user is the author of every commit.

## Example

```text
fix(owned-work): kill the child tree when the launcher exits

A process cannot catch SIGKILL, so cleanup inside the launcher never
ran.

Closes #142
```

The body holds only the signal's behavior, the one fact the diff and its test cannot show. Not this, which has no type or scope, uses the past tense, ends in a period, mixes two changes, and restates the diff:

```text
Fixed stuff in owned-work and also updated docs.

Changed launcher.ts to call process.kill. Updated README. Ran tests.
```
