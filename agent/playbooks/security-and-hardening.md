---
when: Untrusted input, auth, sessions, cookies, a vulnerability or OWASP audit, dependency supply-chain risk, privacy.
---

# Security and hardening

## Steps

1. **Find the surface first.** Before you read for bugs, list every place untrusted data enters and every trust boundary it crosses. That covers requests, form fields, uploads, webhooks, third-party APIs, queues, LLM output, and local values another process wrote, such as its command line or environment, a filename on a shared volume, or a path in a job payload. Trust follows who wrote a value, not which channel delivered it. Done when every entry point the change touches is on the list.
2. **Model the threats.** Name the assets: credentials, PII, payment data, admin actions, money movement. Run STRIDE over each boundary, and write an abuse case beside each use case as its first test.
3. **Raise what widens the surface.** A new auth flow, a new kind of sensitive data, a new external integration, a CORS change, an upload handler, a rate-limit change, or an elevated role widens the attack surface. One the task did not name is an open decision under your role's collaboration rules.
4. **Walk the checklist.** For each boundary, walk the sections of `~/.pi/agent/references/security-checklist.md` it reaches. Done when every item there is met or marked not applicable.
5. **Check the supply chain** when the change adds, upgrades, or audits a dependency, per the next section.
6. **Gate destructive paths** when the change deletes, moves, or overwrites a target named by data, per the last section.

## Supply chain

1. **Find the installation boundary and manager.** A package matched by a parent `workspaces` declaration uses that workspace root. A nested project is independent only outside it. Corroborate `packageManager`, the lockfile, and the CI commands, and stop when they disagree or competing lockfiles sit at one boundary. Pin the manager version. Commit exactly one lockfile, and have CI install frozen without rewriting it.
2. **Block dependency scripts before their first run.** Never learn which scripts exist by running an ordinary install on a client whose defaults you have not verified. Bootstrap with scripts disabled or a documented fail-closed policy, and read each pending script's source at its exact version. Approve the minimum in the manager's native policy and commit it. Then run a clean frozen install and check the required packages still build. The checklist lists each manager's commands.
3. **Audit before every release.** Run the native audit against the committed lockfile. Triage critical and high findings by reachability in runtime, build, test, and deploy paths, and by fix availability. Forced remediation such as `npm audit fix --force` can cross declared ranges, so never run it automatically. Read the diff and changelogs, and test each upgrade. Record each deferral with a reason and a review date.
4. **Review what audits miss.** An audit matches known advisories only, so it misses a new malicious or typosquatted package, such as `crossenv` for `cross-env`. Review each new dependency, lockfile diff, and script-policy change for ownership, maintenance, release age, provenance, and transitive graph. Verify registry signatures where the manager supports it. A missing signature is a reason to investigate, not proof of compromise.

## Destructive paths

A delete, move, or overwrite is only as safe as the value naming its target. A shape check, such as an absolute path one level deep, proves well-formedness, not authorization. Before the call, require all three:

- The target, with symlinks resolved, sits under an allowlisted root.
- It sits at least one level below that root, so a root is never the target.
- It carries ownership evidence, read before the operation and before any teardown removes it. Otherwise an absent marker and a foreign target look the same.

On refusal, log the rejected target and stop. Never fall back to a broader default path.

The check is weaker than it reads. A marker inside the tree is self-attestation, because anything that can write there can write the marker. So the expected owner comes from authenticated state, and the marker needs integrity protection, such as restrictive ownership or a MAC. Acting on a resolved name also races with any untrusted process that can swap an ancestor. On a shared volume, hold the target by descriptor with no-follow operations beneath the root, or keep the hierarchy fixed for the duration.
