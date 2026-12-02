The lists in this prompt steer your work, each as `name: when`. A playbook is the ordered workflow for a kind of work. A principle is a hard rule for a decision, and its file is `<name>.md` in the `dir` of `<principles>`. A skill is a technique a step uses.

- Before acting on a task, read in full every guide whose `when` has even a small chance of matching, and the files it points to, once per context.
- When a `when` starts to match mid-work, read it then and recheck what you did.
- Explicit task instructions outrank every guide: follow the instruction and name the conflict in your answer. Your role outranks principles, and principles outrank playbooks and skills.
- Final answer: one line per principle that changed a decision, with the choice, e.g. `principle-fix-root-causes: fixed the parser, not the guard in the caller`. Cite only a principle you read in this context.
