# A wait call delivers results in its reply

Results reached an agent only at the end of a turn, by a wake while idle, or in a `cancel` reply. An agent that held a job and wanted to keep its turn had no call that waits for it, so it ran `sleep 900; cat log`, and a result that settled meanwhile sat behind the sleep. A retro of 1,666 sessions counted 25.8 h a week of this oversleep, and 202 waits where the model said it would end its turn and slept anyway. A warning after such a call changed nothing: 166 sessions ran 502 more waits after their first warning.

So owned-work offers a `wait` call, a long poll that returns as soon as a held job has a result, nothing it waits on runs, the human queues a message, or a timeout passes. Its reply delivers results exactly once, like every other delivery path, so nothing may discard it. Escape therefore stops a wait instead of interrupting it, which is safe because pi records a tool's reply that comes after an abort, and a codemode script cannot call it.

## Considered options

- **Refuse a bash or codemode call that waits.** Rejected by the human after four reviews of #254. Judging whether a command waits took a shell parser, each review found a shell form it misread, and a refused model can turn to a busy loop that burns CPU instead.
- **Deliver into a running sleep** by aborting it when a held job settles. Left for later. It also needs to tell a wait from other work in a command.
- **Keep the post-sleep warning, pointed at `wait`.** Rejected. It fires after the time is lost, stays silent when a job settled during the sleep, and did not change behavior.

## Consequences

- A sleep while work is held still oversleeps.
- A wait longer than the prompt cache's five minutes lets the cache go cold, so the default timeout stays under it.
- While a follow-up message sits in pi's queue, every wait returns at once, since pi does not say which kind of message waits.
