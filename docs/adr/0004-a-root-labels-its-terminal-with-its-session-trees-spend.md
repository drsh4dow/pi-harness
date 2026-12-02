# A root labels its terminal with its session tree's spend

herdr-app's status bar shows what the shown tab's pi session has spent at API list prices, delegates at every level included. pi's own footer sums only the root's session file, and only its messages, so it leaves out every delegate and every compaction.

So the root pi sums the stored prices across its whole session tree, every delegate at any level included, and writes the total to a label on its own terminal. herdr-app only draws it, as it does for context (ADR 0003). The root polls the files, because pi sends it no event when a delegate spends.

## Considered options

- **Each agent labels its own terminal, and the bar sums the tree.** Rejected. A delegate's terminal goes away when it settles, and its spend would leave the bar with it. After `/resume`, every earlier delegate is gone.
- **The bar reads the session files.** Rejected. A mod would need to map a terminal to its session file, and a root's file runs to tens of megabytes.
- **Refresh on the root's own events.** Rejected. A delegate's spend lands in the delegate's file, so the root would show a running delegate's spend only after its own next turn.

## Consequences

- The bar trails a reply by up to two seconds.
- The number is what the API would charge, so a subscription session shows a price nobody paid, and a model pi has no price for counts as $0.
