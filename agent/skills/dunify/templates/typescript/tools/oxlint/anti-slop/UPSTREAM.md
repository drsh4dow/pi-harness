# anti-slop

Source: https://github.com/dmmulroy/anti-slop, commit `63dbb09f73438e550a6991dc6d778f979ffbf183` (2026-11-20), copied by `skills/install-anti-slop/scripts/install.mjs` from that commit (`node <clone>/skills/install-anti-slop/scripts/install.mjs`, run from `templates/typescript/`, 51 ms).

Installed path: `tools/oxlint/anti-slop/`, registered in `oxlint.config.ts` as the `anti-slop` JS plugin. The Effect plugin is not registered.

Deviations: only `anti-slop/require-readable-spacing` is on. `@nkzw/oxlint-config`, which `@cloudflare/oxlint-config` extends, carries twelve of the other generic rules in its `quality` plugin, adapted from anti-slop at `13909c9`, and the rest found nothing the ceiling missed on the sample's history.
