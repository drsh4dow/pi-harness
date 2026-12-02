# A driver run lives in one systemd user service

A scenario run starts pi, its delegates and a terminal core, and none of them may outlive the run or write under the human's session and state folders.

So the driver runs each scenario as the main process of one transient systemd user service. When the driver exits, systemd kills whatever the run left behind. The service mounts the human's folders read-only, and the run ends when the process the human started ends, however it ends.

## Considered options

- **A pid namespace.** It ties every process of the run to the driver more tightly, since the namespace dies with its first process. Rejected because owned-work starts every delegate with `systemd-run --user`, which refuses the user manager from inside a pid namespace, so no scenario with a delegate could run.

## Consequences

- The cleanup, the read-only mounts and the tripwire all rest on the service, so a move away from it redoes each of them.
- A run inside a network namespace the human made has no service, so nothing kills what the run leaves behind.
