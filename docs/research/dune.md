# Dune: what Lauren Tan has shown in public

Dune is the internal client framework Lauren Tan (poteto) built for Grok Bot at SpaceX/xAI. It is not open source. She calls it "a collection of ideas and principles rather than something that will open source". This page collects every Dune fact that traces to her own words, a slide, or a page she showed on screen. It then compares them with `agent/skills/dunstify/SKILL.md`. Research date: 2026-12-02.

## Primary sources

| Key | Source                                                                                                                                                                                                                                         | Kind                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KN  | [AIE CODE 2026 keynote "All Code Is Slop (Except Mine)"](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine), 2026-11-11, YouTube `O_zcc6Xl12g`                                                                                | Captions with timestamps and slide images                                                                                                                 |
| WS  | [Maven workshop "How Cursor Turned AI Agents Into Better Engineers"](https://maven.com/p/e23d9c), 2026-08-12, reupload YouTube `Cmoh-yR-usA`                                                                                                   | [Transcript](https://aipodcast.jasonlin.tech/e/laurentan-aiinside-2026/) and screen share                                                                 |
| TP  | ["How I Shipped 2000 PRs Last Month"](https://www.textpurr.com/transcript/how-i-shipped-2000-prs-last-month-trusting-ai-agentsgrok-botlauren-tan), Sept 2026                                                                                   | Transcript, no timestamps                                                                                                                                 |
| MW  | [Matt Pocock livestream](https://mwolf.dev/library/live-poteto-creator-of-pstack-on-shipping-1-000-s-of-pr-s-a-month-at-spacex/live-poteto-creator-of-pstack-on-shipping-1-000-s-of-pr-s-a-month-at-spacex), 2026-10-03, YouTube `MN9dGgmLyso` | Transcript with timestamps                                                                                                                                |
| DOC | Internal page "Agent-friendly architecture", shown on screen in WS at about 44:11                                                                                                                                                              | [Gist capture](https://gist.github.com/michaelaflores/5bfed43ea91f89f425be0915c025d2d6) and [video OCR](https://twirank.stream/video/2104207220724359563) |
| X   | Her posts on x.com as `poteto`, cited by status id                                                                                                                                                                                             | Written                                                                                                                                                   |
| PS  | [pstack](https://github.com/cursor/plugins/tree/main/pstack), mostly her commits, `/correct` added 2026-10-03                                                                                                                                  | Written                                                                                                                                                   |

The gist and the OCR were made by different people from the workshop video. They agree word for word, so DOC counts as her text. The gist cuts off mid-sentence in two places.

## What Dune is

- "Dune is a client framework that we created for Grok Bot to implement this idea for organic architecture. It's not really that interesting technically... kind of like Next.js for Electron apps." (KN 4:51)
- "It's designed for agents to write." (WS 40:42) Her launch post says it lets agents "even the ones who have very little context, to write high quality code by default" ([LinkedIn](https://www.linkedin.com/posts/laurenelizabethtan_extremely-excited-to-share-that-we-just-launched-activity-7492995597491372032-UdMn)).
- It came from performance problems in Cursor's agent window (TP) and from the first Grok Bot versions, which were "eight God files, which were, like, at least 10,000 lines long" (MW 31:16).
- Moving Grok Bot onto Dune took "over 600 PRs" (WS 36:52).
- She wrote a tutorial for Dune before the framework (X 2097732320606507506).
- "Pretty annoying for humans to work in because it's so locked down... but it actually creates the perfect environment for agents" (TP).

## The written page

DOC states the design inputs, the rules, and the nouns. Quoted in full where captured:

> Dune assumes many contributors arrive with a narrow prompt, a few nearby files, and no complete model of Sand. [...] the locally obvious change the globally correct change. Unsafe shortcuts fail with an error that names the supporte[...]

A coding agent usually optimizes for what fits in its context:

- copy the nearest working pattern;
- edit the file already open;
- choose the shortest path that compiles;
- avoid deleting code whose callers are not visible;
- follow the requested implementation even when it conflicts with a system invariant.

"These behaviors are predictable inputs to the framework design. Dune follows five rules:"

1. The conventional path requires fewer decisions than a shortcut.
2. Forbidden dependencies fail mechanically.
3. Every durable value has one obvious writer.
4. New product work adds isolated files rather than branches in shared roots.
5. Exceptions are narrow, explicit, and reviewed as architecture changes.

"The five public nouns carry those rules."

| Noun                          | DOC text                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Feature                       | "creates an owned folder"                                                                                     |
| Entrypoints, Transcript cards | "discovered from reserved files rather than registered in shared inventories"                                 |
| Client                        | "gives durable laptop state one writer behind named hooks and commands"                                       |
| Host                          | "behavior stays in the box behind one typed contract"                                                         |
| Package boundary              | "Dune lives at `sand/dune`, the application lives under `sand/src`, and Dune never imports application code." |

Spoken, she describes the same nouns. An entry point is "like a route", transcript cards are "all the cards that you see in the chat", and the host "runs on the Grok Bot virtual machine" (TP, WS 45:46). "For 80% of the work, it's mostly just very encapsulated" in one feature directory (WS). Features are found by "a thing that discovers features, like through a registry and, like, crawling the code base" (MW 30:31).

## Layout

The KN slide "directory structure is a form of context" (6:10) shows this tree:

```text
electron-renderer/
	features/
	client/
	primitives/
electron-main/
	startup/
	notifications/
	update/
shared/          "shared types"
```

A crossed-out arrow between the renderer's `features/` and `electron-main/` reads "not even types". She says imports between the two "are forbidden or banned by our dependency graph analyzer and some lint rules" (KN 6:28), checked in CI (WS 44:21). The reason is frame time. Main-process code in the renderer caused "long tasks and jank" past the 16 ms frame budget (TP).

The same slide shows a side project file `src/sim/tick.hot.ts`, labeled "runs every tick, no allocations". A filename suffix carries a rule there.

## Bans and lint messages

- `useEffect`: "ban it in product code, and it's really only allowed in some places inside of Dune APIs... categorically eliminated" (KN 5:53). Slide: "nuance tends to lead to slop / just design better APIs".
- Comments: "ban 99% of comments uh because they go stale easily... it gives an agent the an escape hatch to justify not doing the right thing" (KN 8:12). Slide: 65,824 comments on Jul 31, 1,227 at the talk. Which comments survive is never stated.
- Unsolicited markdown: slide "stop agents from writing unsolicited markdown" (KN 6:43).
- Timers: from Cursor, agents used `setTimeout`, `requestAnimationFrame` and `requestIdleCallback` to patch over an architecture clash. A slide traces one such fix to 183 timers in five weeks (KN 7:10).
- The general policy: "we just ban everything you can imagine like the agents are bad at" (WS).
- Messages: "lint rules that give good and very helpful error messages telling the agent to fix the root cause, the real problem, rather than just patch around it" (KN 8:41). No literal message text is public. `/correct` says the error "names the file, type, or function to use instead" ([PS correct](https://github.com/cursor/plugins/blob/main/pstack/skills/correct/SKILL.md)).

## How a correction becomes a check

- "Every time we correct our agents, it turns into one of these deterministic checks or we think about how to categorically eliminate that problem in the code" (KN 9:10). A slide titled "whenever you correct your agent" shows a count rising from 7 on Jul 1 to 167 on Nov 1. The axis has no label.
- Order of work: "start with a lint rule to prevent new occurrences of anti-patterns and then clean up those old patterns" (KN 15:11). `/correct` says "If the pattern is already common, fail only when a change adds more."
- The ladder, from the KN slide "the poteto pyramid", widest first: codebase, static analysis, verification, prose (rules, skills, `AGENTS.md`), human review. X 2089067865098113024 gives the same order and ends "have humans review the code to catch it (ngmi)".
- Exceptions in `/correct`: "Exceptions go on the offending line with a reason, an expiry date, and a human's approval."
- `/correct` names the contributor model: "Assume every contributor is an agent that sees only the files it opened, copies the nearest example, and takes the shortest path that compiles."

## Claims with no Tan source

These appear in write-ups or in this repo but in no transcript, slide, or DOC:

| Claim                                                                           | Where it appears                                                                            | Status                                                                |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 5,000-token file cap, 20-entry folder cap, the folder rule, the placement order | `agent/skills/codebase-design/SKILL.md`                                                     | Invented by dunst                                                     |
| Every stable lint group at error                                                | `agent/skills/dunstify/references/gates.md`                                                 | Invented. She says "really, really restrictive lint rules" (MW 29:38) |
| `useSubscription` and `useMutation` as the Dune hooks                           | [tungdadev](https://mike.tungdadev.com/blog/all-code-is-slop)                               | Illustration by the author                                            |
| `ElectronMain`, `ElectronRenderer` casing                                       | [podwise](https://podwise.ai/blog/agent-slop-codebase-constraints)                          | Contradicted by the slide                                             |
| "Five-layer enforcement" with `sand/dune` as layer 1                            | [tenten](https://skills.tenten.co/en/docs/skills-atlas-lauren-tan-agent-trust)              | Label and merge by the site                                           |
| Tan is `backnotprop` on GitHub                                                  | tenten                                                                                      | Contradicted. That repo is a mirror                                   |
| A "What it blocks" column per rule, a blessed scaffold generator                | [Dahhrk/dark-factory](https://github.com/Dahhrk/dark-factory/blob/main/docs/dune-method.md) | Fan gloss                                                             |
| Dune is for Cursor's Electron apps                                              | mwolf analysis, thoughtfulbits                                                              | Contradicted. She says "our Electron apps" for Grok Bot               |

## How dunstify compares

| Dune element                                      | dunstify today                                                                                                                                                  | Gap                                                         |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| The five rules                                    | Quoted verbatim                                                                                                                                                 | None                                                        |
| The five agent habits                             | Absent                                                                                                                                                          | The rules have no stated inputs to judge a layout against   |
| Runtime folders, `shared/`, no types across       | Matches the slide                                                                                                                                               | None                                                        |
| `features/`, `client/`, `primitives/`             | Matches the slide. Contents are dunstify's inference                                                                                                            | Nothing public says what `primitives/` holds                |
| Reserved files, discovered                        | The layout map names a reserved filename per noun that new product work adds, and the Reserved files gate fails when a registry differs from its reserved files | None. A registry the map keeps names its reason             |
| Framework package that never imports the app      | Absent. A ban's owner is one file or folder                                                                                                                     | Dune puts banned APIs inside `sand/dune`, a one-way package |
| Client as one writer via named hooks and commands | `client/` is the one writer and holds outside-system adapters                                                                                                   | Dune splits Host behind one typed contract from Client      |
| Lint error names the fix                          | Every message names the owner or function                                                                                                                       | None                                                        |
| 99% of comments banned                            | All comments banned but license and directives                                                                                                                  | Stricter than Dune                                          |
| Stop new occurrences, then clean up               | Baseline that only falls, then burn-down                                                                                                                        | None                                                        |
| Exceptions with reason, expiry, approval          | Ledger reason and user approval                                                                                                                                 | No expiry date                                              |
| Tutorial first                                    | One example feature for a new repo                                                                                                                              | No tutorial                                                 |
| Filename suffix carries a rule (`.hot.ts`)        | Folder names carry rules                                                                                                                                        | Suffix rules unused                                         |
| Unsolicited markdown banned                       | Absent                                                                                                                                                          | No check                                                    |
| File and folder caps                              | 5,000 tokens, counted as bytes divided by 4, by the File size gate, a script with no lint rule. 20 entries by the Width gate                                    | dunst's own. Dune's stated cause is God files               |
