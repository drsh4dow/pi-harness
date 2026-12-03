# An owner starts leaves only

This amends ADR 0006, which let an owner start owners down to the last level. Now the root starts owners and leaves, an owner starts leaves only, and a leaf starts nothing. The harness holds the rule. An owner's `delegate` tool offers only `leaf` as its role, and only the root's prompt gets the guidelines on handing a slice to an owner.

The human approved "Owners stay flat" on 2026-12-01, after a day of many agents on one project and one machine. That day owners spent 50 to 92 percent of their wall time waiting on their own delegates, and each layer waited on the one below it for most of its wall time. Delegates that owners started as owners took 13 percent of the day's model spend, $168 of $1,302, and all the delegates owners started took 49 percent.

The same approval also said an owner writes its slice itself, but ADR 0036 keeps every edit with a leaf, so this ADR takes only the cut of the owner layer.

## Considered options

- **The rule as prompt text alone.** Rejected. ADR 0006 records that a rule held when the harness ran it and failed when an agent had to remember it.

## Consequences

- Work that an owner split among owners of its own now goes back to the root as several owners, so the root reads each owner's answer.
- An instructions file whose profile names `role: owner`, such as `cut-pass.md`, starts only from the root. An owner's call on it is refused unless the call names `role: leaf`.
- A child's environment still parses an owner at level 3 and a leaf at level 4, and the OOM score adjustment still divides by three levels, though no launch reaches those levels now.
