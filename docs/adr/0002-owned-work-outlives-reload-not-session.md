# Owned work survives a reload, a fork opens a new tab, and every other session change stops the work

A pi process's owned work runs in its root's systemd slice, and nothing outside that process records enough to take it over. So the work lives as long as the process stays on its session. A reload hands the running work to the new load of the code, unless the reload changed how the work's state is laid out, which the new code cannot trust. A fork in herdr-app starts a new pi in a new tab, so the source session keeps its work. Every other session change stops the work, and asks first while work runs.

## Considered options

- **Rebuild the ledger from the session's `owned-work` entries.** Rejected. The entries are a log written for display, and they do not record deadlines, a delegate's session folder or the outcome of a result a group still holds, so a rebuild would need a full event-sourced entry format to support reload alone.
- **Keep the old runtime alive across the reload.** Rejected. It stays bound to the old load's `pi` object, and edited owned-work code would never take over.
- **A supervisor process that owns the work.** Rejected as far larger than the problem. It would also let work outlive a quit, which nobody asked for.

## Consequences

- A reload after an edit to the layout of the work's state stops running work.
