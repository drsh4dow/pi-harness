Require branch, worktree and assigned items; get approved scope, source paths and builder check from `facts.md`. Stop on missing inputs or a new conflict.

1. Repair only the proven drift. Port approved upstream changes as targeted edits in separate commits from repairs. Never overwrite project files from templates. Regenerate registries with the project's command.
2. For each changed gate, prove a breaking fixture fails with the expected diagnostic and valid code passes. Keep baseline counts flat or lower. Update only affected examples and guidance.
3. Record the source and scope of each port in its commit. Change an approved project pin in a separate commit only when it accurately describes everything it covers. Leave a global pin alone for a partial port.
4. Require builder check exit 0 on the head. Return commits, commands, diagnostics and results, plus any work blocked or outside scope.
