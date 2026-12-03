# The implementer settles the shape, and tickets cover only the frontier

The shape of a slice was decided four times before its owner wrote a line: in the spec, in the plan, by a delegate tool that refused an owner without a design, and by a mandatory arena. An owner that found a smaller shape in the code could only report it. The tickets fixed the rest up front, and in one run a single blocking edge behind a ticket with a false premise held 12 tickets for about 10 hours.

So the implementer owns the how, and the root plans only as far as it can see. A spec holds the destination, its acceptance criteria and its constraints, not modules. An owner builds a smaller shape than its sketch when the code shows one, and says what the sketch got wrong. A change to an acceptance criterion, a constraint, or a seam another slice builds on stays its parent's call. Design work such as `architect` runs only for a one-way door. The Feature playbook runs the `arena` when the implementation admits several valid shapes. Tickets cover only the slices whose acceptance criteria can be written without guessing how an earlier slice turns out.

## Considered options

- **A third `design` value for mechanical slices.** Rejected. Leaving the shape to the owner, with a one-way-door trigger, gives the same exit with one fewer value.
- **An optional arena, run only for a contested shape that is costly to undo.** We did this, and dropped it on 2026-12-03. We reasoned that the verdict swarm already reviews every pull request with agents that did not write it. But a verdict leaf reviews one implementation and cannot recover an alternative nobody generated.
- **Let an owner rewrite its acceptance criteria.** Rejected. The destination stays the human's (ADR 0018).

## Consequences

- An owner may ship a shape nobody sketched. The dispute of its brief (ADR 0030), the verdict swarm and the cut pass are its other readers.
