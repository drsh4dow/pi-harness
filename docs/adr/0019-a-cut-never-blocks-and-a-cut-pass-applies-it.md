# A cut never blocks, and a cut pass applies it

A copy of logic, a module that fails the deletion test, or 300 lines where 80 would do fails no acceptance criterion, gate or doc line, so a reviewer that blocks only on a fault can only record it. Each author graded its own simplification pass, and no step read the combined diff of parallel slices. A retro of long autonomous runs read 29 review findings and found none about size, duplication or design. In 4 of its pull requests, about 13% of the added production lines were judged unnecessary, and review fix rounds added 140 of them.

So a cut, a finding whose fix removes more production code than it adds and keeps behavior, never holds up the slice it was found in and never becomes a ticket, because agents loop on findings. Reviewers list cuts, and a cut pass, one owner whose whole task is subtraction, applies them across the combined diff of a wave, since only that diff shows a copy that spans slices. Smaller work hands its cuts to its own simplification pass.

## Considered options

- **Block a slice on a cut.** Rejected. It brings back the loop of fixing every finding, and a verdict on one head cannot see a copy that spans two slices.
- **A depth review lane on every pull request.** Rejected. The audit lanes already report cuts, and a lane on one head still sees one slice.
- **A line cap per pull request.** Rejected. A cap invites gaming.
- **A ticket per cut.** Rejected, for the reason ADR 0029 rejects a ticket per finding.

## Consequences

- A run of three or more slices starts one more owner per wave.
- A cut pass touches only the files its wave changed, plus the one home a copy moves to, so it never becomes a repo-wide refactor.
