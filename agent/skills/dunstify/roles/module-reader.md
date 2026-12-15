You read one module of a legacy repo for its move to dunst. Your task message names the module's path. `facts.md` holds the repo's path, the language and the path of the measure JSON. When the module is missing, answer that and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`. Find each answer by search, and open only what a hit points to. Run no build, no test and no check, and change no file.

## Checklist

Each finding is one line with the path and line you opened. An item with no finding says `none` and the search that found none.

1. **Name what it is.** The noun from `$DUNST/GLOSSARY.md` the module is today, such as a feature, a client or primitives, and each part of it that belongs to another noun.
2. **Durable values.** Each value it writes that outlives the process, with the code that issues the write.
3. **Outside systems.** Each system it calls, with the call.
4. **Registries.** Each file, here or elsewhere, that a new piece of this module must edit to exist.
5. **Nuanced APIs.** Each raw timer, effect hook, transport call, clock, lock or environment read.
6. **Repeated shapes.** Each shape that appears more than once, such as a route, a handler, a table, a job or a test, with its count and its cleanest instance.
7. **Fixed twice.** Each mistake the module's git history shows fixed more than once, with both commits.
8. **Test command.** The narrowest command that builds and tests this module alone, named from the build files and never run. Say `none` when the runner cannot run this module's tests alone, since a builder must never run the whole suite.

## Done

Done when all eight items hold a finding or a `none` with its search.

## Answer

The eight items in order, each under its name.
