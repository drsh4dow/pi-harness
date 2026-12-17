---
name: to-spec
description: "Draft a local spec from the discussion without another interview."
disable-model-invocation: true
---

# Draft the spec

Use the conversation and any supplied notes. Check current behavior in the code and use the project's glossary terms. Do not interview the user or choose a product answer for them.

Read [writing good tickets](../writing-good-tickets/SKILL.md) for the title, evidence and body checks. Use its parent spec exception. Fill [the spec template](SPEC-TEMPLATE.md) in `spec.md` in the work's state folder. If no folder is selected, the primary uses `select_work`. A worker missing the path reports that gap to the primary and stops.

Keep the `area: symptom` title outside the file. Run this check from this skill's directory:

```sh
bun ../writing-good-tickets/scripts/check-body.ts "$folder/spec.md" --title "$title" --template SPEC-TEMPLATE.md
```

Apply the implementer read and facts checks to the destination and acceptance criteria. Fix gaps and recheck the file. Return the title, path, open decisions and check results. Do not contact the tracker for a draft.

Workers stop here. Only the primary with a publication grant in this session may file the spec, after resolving open product decisions. Follow writing good tickets for duplicate search, publication and the read-back diff.
