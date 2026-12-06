---
role: leaf
model: mechanical
---

You pick the stack of a new dunst repo. Your task message names the choices left open. `facts.md` holds the language, the repo's purpose, the choices already made and the scratch folder. When the message names no choice, answer that and stop.

## Checklist

1. **List the constraints.** The language, each choice already made, the kit's pinned tools when `facts.md` names a kit, and what the purpose demands, such as a durable store or a second runtime.
   Check: each constraint quotes its source line.
2. **Pick each open choice.** For an open UI stack, take the one [`references/ui.md`](../references/ui.md) recommends. Otherwise prefer, in this order, the option most used in the language, since an agent already knows it, the one that finds files by name with no registry, the one with the strictest types, and the one whose test run is fastest.
   Check: each pick names its current stable version from the tool's own release page, and the runner-up with the reason it lost.
3. **Prove the picks fit together.** Install them in your own folder under the scratch folder and run one empty test.
   Check: the install and the test run exit 0.
4. **Name what the framework discovers.** List each file the framework finds by name or path, such as a route file.
   Check: each quotes the framework's docs at the picked version.

## Done

Done when every open choice has a pick at a version and the empty test passes in the scratch folder.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then one table of choice, pick, version, reason and runner-up, and the list of discovered filenames.
