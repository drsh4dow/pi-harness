---
status: accepted
---

# A plan or a brief is disputed once before anyone builds on it

Reviews check work against its brief, so nothing questioned the brief. Objections to a design came hours into long runs that already had a plan, after the agent had spent those hours optimizing inside a design without asking whether it should exist. A prototype replayed four past plans. Asked for next steps, or asked to review the plan against its goal, a model under the current principles raised the objection that came later in 0 of 24 replies. Asked to dispute the plan, it raised it clearly in 2 of 4, at a mean score of 0.38 against 0.04.

So a plan or a brief gets one dispute before anyone builds on it:

- Whoever writes a plan or a brief has one fresh reader dispute it once, before handing it over. The reader runs `agent/instructions/dispute.md`, which holds the request the prototype measured. It names what should not exist, what that costs the people who live with it, and the simplest thing that reaches the goal, in the plan and in the existing behavior it builds on. The Feature and Multi-phase plan playbooks each name the file in one step.
- The author applies the objections it accepts. An objection that touches the destination goes to the human with the author's pick, as ADR 0018 keeps the destination the human's.
- The receiver does not dispute the brief again. A brief that carries no design for an owner to build from, such as a one-line fix or a verifier's run, pays nothing.
- `arena` stays where ADR 0020 put it, for a contested shape that is costly to undo.
- `interrogate` keeps only findings a run proves, so the Feature playbook runs it before building, on a design with a claim a run can prove, such as a state model or a retry. It no longer runs before shipping for any contested design.

This amends ADR 0020's consequence that the verdict swarm and the cut pass are the second readers of a shape nobody sketched. The brief that shape is built from now has a reader before the owner starts.

## Considered options

- **A review of the plan against its goal.** Rejected. It raised the later objection in 0 of 24 replies, since it checks the plan's fit to its goal and not whether the plan should exist.
- **An arena for every plan.** Rejected. It starts four runners and a judge, and ADR 0020 keeps it for a contested shape that is costly to undo.
- **`interrogate` on every plan before building.** Rejected. It drops every finding a run does not prove, and whether a piece should exist is not a claim a run proves.
- **A second dispute by the receiver.** Rejected. It repeats the author's reader, and ADR 0020 already lets an owner handed an approach with a clear problem take a better one and report it.

## Consequences

- Each plan and brief costs one `judgment` delegate before building.
- The request raised the objection in 2 of 4 replayed plans, on one model. A dispute misses objections, and the verdict swarm still reads every pull request.
- The `interrogate` skill keeps its own trigger for a change before shipping. Only the Feature playbook's call moved.
