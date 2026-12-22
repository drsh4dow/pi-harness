Build the new repo's base in one commit. Require repo path, run branch and each scout's tool, version, config path and command; from `facts.md`, language, stack, kit path if applicable, `$DUNST` and `design.md` path. If inputs are missing, name them and stop.

Read `design.md`, layout and gates in `$DUNST/SPECIFICATION.md` and `$DUNST/adoption/gates.md`. For web apps, merge the approved UI lint settings from `$DUNST/adoption/ui.md` and test a failing class even with a kit.

1. Create every mapped place with its edge file. Verify against a source root listing.
2. Pin the approved stack versions in the manifest.
3. **With a kit**, run `bun "$DUNST/scripts/kit.ts" <language> <repo>`. Reconcile `kept` files, regenerate registries instead of editing them and fill placeholders per design and language guide. For Alchemy, adapt the single-runtime kit to the [approved map](../framework/adoption/alchemy.md#map-the-application). Test forbidden imports and phase errors; don't replace the kit with the example. Require no `<fill-` left. Skip to step 6.
4. Copy `file-size.sh`, `width.sh`, `expiry.sh` and `markdown.sh` from `$DUNST/scripts/` into `tools/`. Put `size-limits.txt` and `markdown-paths.txt` at repo root. Keep a breaking fixture per script and a test expecting nonzero exit.
5. Copy scouts' configs from scratch to their repo paths.
6. Apply the [workspace design](../framework/adoption/turbo.md). Install dependencies, stage lockfiles and test coverage negatives. Require passing scout commands, gates and gate tests, then a failing gate with a script fixture in place.
7. If the design names a CI host, add one noninteractive job installing from lockfiles and running the public check.
8. In `CODING_STANDARDS.md` put the map, first-feature exemplars by noun, bans and rules off with reasons. In `AGENTS.md` give the public gates and check commands and when to read `CODING_STANDARDS.md`. For TypeScript with Effect, include and verify the [Effect project instructions](../framework/adoption/effect.md#project-instructions). List both for Markdown and verify it passes.
9. Commit once, clone into a fresh folder, install and time one check. Require exit 0.

Return commands and evidence per step or `skip: <reason>`, commit, check command, wall and CPU time and machine core count.
