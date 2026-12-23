---
name: blood
description: Use before writing or editing any Blood code.
---

# Blood

Store-backed `.blood` language (`.blood/store` else `.blood/store-main`; `--db DIR` / `$BLOOD_DB`). Verdicts auto-sync disk edits on the default branch unless `--frozen`.

- **Inner loop:** edit, then run `blood test` (skip `check`/`lint`; checks selected tests & what they reach — may skip untested code like `main()`).
- **Finish gate (once at end):** `blood check` + `blood lint` (plus `blood build` for binaries).

> **Pre-alpha:** No back-compat before 1.0. Crypto (`std.crypto`, `std.hash` BLAKE3, `pkg/bls`, `pkg/jwt`, `pkg/kzg`, `pkg/merkle`, `pkg/secp256k1`) and TLS (`pkg/tls`, `pkg/tls/io`, `pkg/http/tls`) are unaudited — **not for production**.

## Write this

| Write | Not |
|---|---|
| `pub` exported items/fields; `priv` hidden | bare new items |
| `@derive(Copy)` / `linear struct` | `copy struct` |
| `let i: u64 = 0`; `i += 1` | `let mut` |
| `loop (i: u64 = 0) { ... continue(i + 1) }` | `recur(..)` |
| `provide { std.mem.Arena } { .. }` | `region { .. }` |
| `s.len()`, `v.len()`, `m.len()` | `s.len` |
| `get_view` / `get_cloned` (`get` fails, `[i]` traps) | `v.get(i)?` |
| `dbg(expr)` (stderr; banned in external deps) | ad-hoc prints |
| `std.sys.Stdio.write_out(s)?` (in `Host`) | `std.os.print` (needs FFI) |
| `pub fn main() -> u8`: the exit status | `std.os.exit(1)` (needs FFI) |
| `std.os.args()[0]`: the first argument, not the program's name | `std.os.args()[1]` |
| `.Some(x)`, `.None`, `.Ok(x)`, `.Err(e)` | `Option.Some { value: x }` |
| `f() catch { E { .. } => v }`, `f() ?? v` | `catch { _ => () }` |
| `f(mut x)`, `f(move x)` (dot `mut` is automatic) | `f(x)` for `mut`/`move` |
| `fn f(x: T) -> U needs { S } fails { E }` | `needs`/`fails` before `-> U` |
| `if x is .Some(v)`, `let .Some(v) = x else { return }` | 2-arm `match` -> `bool` |
| `std.u64.MAX`, `fail .NotFound` | `u64::MAX`, `fail MyErr.NotFound` |
| `'\n'`, `x + 1`, `[]`, `Map.new()` (omit inferred types) | `10u8`, `Vec.new<T>()` |
| `x.to_u64()`, `"hi $name (${u.age + 1})"`, `s.push(t)` | `as`, `"$u.age"`, `+` on `str` |
| `for i in 0..n`, `1..=n`; `match` guards `x if ...` | typed binder / range patterns |
| `xs.filter { x => x.ok }`, `A -> B`, `ensures { r => r > 0 }` | `\|x\|`, `\|A\| -> B` |

Closures (`v0.0.17`+): `retry() { ... }` for 0-arg; parens in `if`/`while`/`match`/`for` headers ([language.md](references/language.md#closures)). `@prelude` (`Vec`, `Option`, `Map`, `Ordering`, `NotFound`) resolves bare. Idioms: `std.mem.take`/`replace`, `Vec.replace`/`take`, `errdefer`/`defer`, `@ptr` FFI slices, `std.bytes.validate_utf8`, `to_str()` already owns, `r"..."`/`"""`, `@overflow(wrap)` for wrapping math only, `@budget(max_heap_allocs: 0)` in test wrappers, `.clear()` loop reuse. Omit trailing `;`.

## Everyday `std` signatures

Run `blood guide std` for exact signatures.

```text
CLI: provide { std.sys.Host } { let a = std.os.args(); let b = std.bytes.Bytes.new(); let s = try { if a.len() > 0 { std.sys.Fs.read_text(a[0])? } else { while std.sys.Stdio.read_in(mut b)? > 0 {}; b.to_str()? } } catch { std.sys.IoError { .. } => "", std.Malformed { .. } => "" } }
```

## Already Exists

Add a `Dep` instead of reimplementing. Run `blood guide packages` to see what each package does.

## A project

Start: `blood new app && cd app && blood test`. Minimal manifest: `Package { name: "app" }`. Manifests, workspaces, `caps`, `std-store`: `blood guide packages`; C and `Ptr`: `blood guide ffi`; services and layers: `blood guide effects`.

## Ownership

- **Zero-RC 24B buffers:** `buf<T>` (`{ ptr, len, cap }`) and `str` (<=23B inline); `Vec`/`Box<T>` wrap one buffer; recursive enum cells are uniquely owned (stackless `.clone()`). No hidden refcounts/CoW.
- **Sharing:** `Shared<T>`, `Channel<T>`/`Sink<T>`, `std.sys.Waker` use atomic RC. `Shared<T>` is `linear` (`release*`, `try_unwrap_mutex`); call `x.share()` inside `fork { ... }`. Linear `Vec`: `Vec.new_linear<T>()`, `push_linear`/`pop_linear`, `drain_with`.
- **Modes:** bare borrows; `mut` exclusive; `move` takes ownership. Views do not keep buffers alive.

## Naming

No stutter (`csv.parse`), `Owner.Companion`, `Error`/`Owner.Error`/`FooError`, `Options`/`Config`, `as_`/`to_`/`into_`/`from_*`, `blood-lint.json` `{"lexicon": true}` -> `blood guide naming`.

## Pitfalls

- `Map`/`Set`/`OrderedMap` are unseeded (not HashDoS-safe); use `std.SecureMap` for untrusted keys.
- `//`/`///` only (`/* */` refused); one statement/line; empty block is `{}`. `for x in mut xs` forbids aliasing `xs`.
- Closures can't live in locals/fields; `layer` can't capture `mut` borrow. `defer` runs on structured exits (traps skip it).
- `callee_facts` is a cascade (fix first fault); annotate one side of untyped literals; `match` copies enum payloads (use flat non-`Copy` struct/`std.crypto.Secret` for `volatile_zero`); `blood test` exits `2` on zero matches. [traps.md](references/traps.md).

## The CLI

`blood --help` / `--help-all` / `blood VERB -h`. Piped output is compact. `check`, `test` (without `--update`), and `build` preserve files byte-for-byte. Non-test files run sibling `*_tests.blood` + 1-hop callers (widening if none match and none were refused). By default, a bare name picking `>500` tests, or widening by `>500`, needs `--all-reaching` (or `BLOOD_TEST_ALL_REACHING=1`). Outside `--list`, cache hits can lift the cap.

## Where to read next

| Need | Read |
|---|---|
| One topic, offline | `blood guide packages\|ffi\|effects\|bytes\|concurrency\|testing\|ui\|perf` |
| A `std` function | `blood guide std`. Then, inside a project, `blood map --sig 'std.text.*'` for a module, or `blood map --sig 'std.*gzip*'` to search by name |
| How one definition behaves | `blood show --docs std.sys.run_bytes std.time.parse_rfc3339`; for a type, plain `blood show` adds its fields or variants |
| What a package offers | Its `README.md` under `pkg/`, or `blood map --sig 'csv.*'` once it's added |
| A whole program | `examples/` |
| Language rules, errors, surprises | `references/{language,errors,traps}.md` |
| Style and naming | `blood guide style\|naming` |
