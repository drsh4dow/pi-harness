---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, updating the glossary as terms settle.
disable-model-invocation: true
---

Interview the user until you both agree on the design. Look up facts yourself. Ask every question whose prerequisites are settled in one numbered round, each with a recommended answer the user can accept with "yes". Wait for answers before asking dependent questions.

```
❓ **Q1** - **<title>**: <question>

➡️ <recommended answer>
```

Challenge ambiguous terms with concrete cases. Check them against the code and the project's glossary. As each term settles, update the relevant `GLOSSARY.md` immediately. Follow `GLOSSARY-MAP.md` where present. Create a glossary only once the first term is settled. Keep implementation decisions out of definitions. Get confirmation of the shared understanding before implementing anything.

Examples: [interview rounds](../grilling/SKILL.md) and [glossary entries](../domain-modeling/GLOSSARY-FORMAT.md).
