# The check tool signs its receipts and refuses one it did not sign

A receipt was a JSON file named by its key, and `check` trusted any file that decoded. A model that wrote `~/.local/state/pi-agent/receipts/<key>.json` by hand made `check -- sh -c '...; exit 1'` print a pass and exit 0 without running the command. A file whose fields named another tree and another command passed too. Orchestrators take a delegate's receipt in place of their own run (`docs/adr/0034-roots-and-owners-orchestrate-and-leaves-do-the-hands-on-work.md`), so a receipt must be something only the tool writes.

So `recordReceipt` signs each receipt with an HMAC-SHA256 over the receipt key and the receipt's other fields, and stores it in the receipt's `signature` field. The HMAC's secret is per user, 32 random bytes in `~/.local/state/pi-agent/receipts.key`, mode 0600. The first run writes it to a temp file and hard-links it into place, and a run that finds the link taken reads the one already there, so concurrent first runs share one secret. `receiptOf` treats a receipt as none when its signature is missing or wrong, or when the file sits under a key it was not signed for, and the command runs.

## Considered options

- **Compare the receipt's fields with the lookup's tree, repo, prefix and command.** Rejected. It stops a renamed file, but a forger who knows the fields computes the key in one shell line.
- **An HMAC under a per-user secret file.** Picked. Writing a receipt now needs the secret, which a `write` tool call or a hand-typed file does not have.
- **A secret held only in the pi process, or a check tool running as its own user.** Rejected for now. Both need a process outside the model's reach, and the check tool runs in the model's own shell.

## Consequences

- Receipts written before this change carry no signature, so each misses once and its command runs again. Receipts are a cache, so nothing is lost.
- The secret stops a receipt written by hand or by the `write` tool. A model that runs shell as the same user can still read `receipts.key` on purpose and sign a forged receipt, or import `recordReceipt` with `bun -e`. Mode 0600 does not hide a file from its owner. Only a separate uid for the check tool stops that.
- A run that reads no receipt, such as `check --fresh`, stays the only proof that does not trust the model's shell.
