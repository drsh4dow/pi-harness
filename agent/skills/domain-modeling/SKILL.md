---
name: domain-modeling
description: Settle a project term and update its glossary entry after confirmation.
disable-model-invocation: true
---

Read [GLOSSARY-FORMAT.md](./GLOSSARY-FORMAT.md) to locate the glossary and format the entry. Check the proposed meaning against existing terms, synonyms and code. Show any conflict and test the distinction with a concrete case: "Store report covers all stores. Would a CSV for two stores count as a Store export?"

Propose one term and definition with the target path. Write nothing until the user confirms the name and meaning. Then add or revise just that entry in the selected glossary, creating the file only if missing.

For a costly tradeoff, suggest explaining the choice in the implementation commit or PR, not the glossary. Point to `/skill:why` only to look up past decisions.
