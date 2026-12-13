---
when: Sunsetting or removing old code, an API, or a feature, migrating users off it, or a zero-downtime column change.
---

### Deprecation and migration

**Plan the move straight to the target.** Carry an interim version, an adapter or compatibility code only while a consumer you cannot change in the same wave, or live production data, must keep working during the move. Hand legacy code deletion, behavior-preserving caller cleanup, and deprecation docs to a leaf on `lead`. Hand replacement APIs, routers, migration scripts, and verification to a leaf on `code`. When `lead` edits after `code` on one PR, follow `playbooks/code-review-and-quality.md` for the phase-gated review.

1. **Classify each consumer.** Search the symbol, the endpoint or the table across this repo and every repo that imports it, and read usage logs or metrics where they exist. The count you read is the removal gate in step 5.
2. **Internal callers move in one wave.** When every caller lives in code you change, follow principle-migrate-callers-then-delete-legacy-apis. Move each caller to the target and delete the old API in the same change. Add no adapter, flag, deprecation notice or interim version.
3. **External consumers get a deprecation.**
   - Ship the replacement first, and confirm it covers each use the usage data shows.
   - Default to advisory, with warnings and a migration guide. A removal date is a product call for the human. A compulsory deadline needs migration tooling that ships with it.
   - The notice names the replacement, the removal date or "advisory", the reason, and migration steps a consumer can run.
   - When you own the old system, migrate the consumers you can reach yourself.
   - New features go into the replacement only.
4. **Move live traffic with a strangler.** Run old and new side by side behind a router or a flag. Shift consumers or traffic to the new system in steps, and compare behavior at each step against the old system. An adapter that keeps the old interface for external consumers lives only as long as the old system.
5. **Remove the old system.** Remove it only once the usage you read in step 1 reads zero. One leaf on `lead` deletes its code, helpers, tests, docs, config and notices in one change and confirms the remaining tests pass. Done when a search for the old name returns nothing and the repo's check passes.

### Expand and contract

A schema change needs a phase per deploy, internal code included, because old and new code run against the same database during a rollout. Every deploy must be valid for both. Never rename or drop a column in place.

Renaming `name` to `full_name`:

1. Expand. Add `full_name` as nullable. Deploy.
2. Dual-write. The app writes both columns on every insert and update. Deploy.
3. Backfill. Copy `name` into `full_name` in throttled batches off the hot path, so no single `UPDATE` locks the table.
4. Switch reads. Read `full_name` and keep writing both. Deploy and watch.
5. Contract. Stop writing `name`. Drop it in a later, separate deploy once no running code reads it.

- Adds such as a nullable column, a table or an index can ride any deploy. A drop or a rename gets its own deploy.
- Write and run each migration's down path before the merge.
- Build a large index without blocking writes, such as Postgres `CREATE INDEX CONCURRENTLY`.
- Run the **blast-radius** skill on the schema change before its PR.
- Each phase is a production deploy, so it follows `playbooks/shipping-and-launch.md` and waits for the human's go.
