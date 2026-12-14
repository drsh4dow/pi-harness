# Security checklist

Use the sections relevant to the change under review.

## Secrets

- Secrets come from the environment. `.env.example` holds placeholders, and `.env`, `.env.local`, `.env.*.local`, `*.pem` and `*.key` are gitignored.
- Before committing, run `git diff --cached -i -G'password|secret|api_key|token' --name-only`. It prints file names only, so a matched value never reaches terminal output or tool logs.
- A secret that reached a remote is compromised. Arrange immediate rotation with the owner. Get explicit authorization before rewriting shared history.

## Authentication and sessions

- Passwords are hashed with argon2, scrypt, or bcrypt at 12 or more rounds.
- Session cookies are `httpOnly`, `secure`, and `sameSite` `lax` or `strict`, with a bounded max age. Auth tokens never sit in `localStorage`.
- Login allows about 10 attempts per 15 minutes. Once more than one process serves traffic, the limiter counts in a shared store, because in-memory counters multiply the limit by the instance count and reset on every serverless invocation.
- Reset tokens expire within an hour and work once.
- JWTs are checked for signature, expiry, and issuer. OAuth flows use PKCE and a `state` parameter.

## Authorization

- Every protected endpoint checks authentication, and every resource access checks that the caller owns or may act on that resource (IDOR).
- Admin endpoints verify the role. API keys and service accounts hold the least privilege they need.

## Input and output

- Input is validated at the boundary against an allowlist schema of shapes, lengths, ranges, enums, and formats. Downstream code uses only the parsed value.
- SQL, NoSQL, LDAP, and shell calls are parameterized, never built from input strings.
- HTML goes through the framework's auto-escaping. Raw HTML passes an allowlist sanitizer first.
- Uploads allowlist MIME types, cap size, and check magic bytes when content matters. The extension proves nothing.
- Redirect targets come from an allowlist.
- Webhook payloads verify their signature, and third-party scripts load with subresource integrity hashes.

## Server-side fetches

- A URL the user influences, such as a webhook, an import from URL, an image proxy, or a link preview, has its scheme and host allowlisted.
- The fetch resolves every DNS record and refuses if any address is loopback, link-local (`169.254.169.254`), private, or unique-local, in IPv4 or IPv6. Redirects are forbidden.
- The client resolves DNS again after that check, so a short-TTL record can rebind to an internal address. A high-risk fetch connects to the pinned IP or goes through a filtering agent.

## Destructive path operations

- For deletes, moves and overwrites, resolve symlinks and require a strict descendant of an allowed root. Verify ownership against trusted state before teardown. Refuse missing or conflicting evidence. Do not fall back to a broader path.
- On a shared volume, prevent path swaps during the operation. Use directory handles and no-follow operations or hold the hierarchy fixed.

## Headers, responses, and logs

- Every response sets a CSP that starts from `default-src 'self'`, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy`, and `X-XSS-Protection: 0`.
- CORS allows an explicit origin list from configuration, never `*` with credentials.
- Responses strip `passwordHash`, reset tokens, and similar fields. Error bodies are generic, and stack traces, SQL, and internal messages go to server logs only.
- Logs record security events and never hold passwords, tokens, or full card numbers.

## Personal data

- Each field is classified when added. Personal data includes name, email, IP, and device IDs. Sensitive data includes health, finance, location, biometrics, government IDs, and anything about minors, and it gets stricter access, encryption, and audit logging.
- Collection has a stated purpose, and PII stays out of telemetry.
- Each personal-data store has a retention limit and a deletion path that reaches backups, caches, search indexes, and analytics copies.
- Export, correction, and deletion requests work where the jurisdiction requires them.
- Sending PII to an analytics, ad, or LLM vendor needs consent and a data-processing agreement.
- A privacy incident starts the breach-notification clock. Record the timeline and alert the incident owner.

## Package-manager commands

Confirm the workspace boundary, lockfile and pinned package manager agree with CI. Review new dependencies, provenance and install scripts before execution. Install frozen, audit the lockfile and assess the reachability of findings. Never apply forced fixes automatically.

Check the pinned client's docs before relying on a command. For an unlisted manager or version, read its docs and never borrow another manager's commands.

- **npm.** `npm ci` installs frozen, `npm audit` audits, `npm audit signatures` checks provenance.
- **pnpm.** `pnpm install --frozen-lockfile`, `pnpm audit`, `pnpm audit signatures`.
- **Yarn 2+.** `yarn install --immutable`, `yarn npm audit -A -R`.
- **Yarn 1.** `yarn install --frozen-lockfile`, `yarn audit`.

Install-script policy by client version:

- **npm without verified granular approvals.** Bootstrap with `npm ci --ignore-scripts`, or persist `ignore-scripts=true` to block project-wide. Keep scripts disabled, or upgrade, before allowing any reviewed script.
- **npm 11.18 (verified on 11.18.0).** Unreviewed scripts run with only a warning. Set `strict-allow-scripts=true` before a normal install, then review with `npm install-scripts ls` from the installation boundary, which ignores workspaces. Pin approvals to a version and deny by name.
- **npm 12 (verified on 12.0.1).** Unreviewed scripts are skipped, and `strict-allow-scripts=true` fails the install before they run. Review and approve with `npm install-scripts`.
- **pnpm 11+.** Run `pnpm approve-builds` and commit the `allowBuilds` decisions. `strictDepBuilds` defaults to true.
- **pnpm 10.26 to 10.x.** Set `allowBuilds`, or run `pnpm approve-builds` with the legacy `onlyBuiltDependencies` and `ignoredBuiltDependencies` lists. Set `strictDepBuilds: true`, since v10 defaults it to false.
- **pnpm 10.1 to 10.25.** `pnpm approve-builds` writes the legacy lists. Set `strictDepBuilds` on 10.3 and later.
- **Older or unknown pnpm.** Bootstrap with `pnpm install --frozen-lockfile --ignore-scripts`, and keep scripts disabled unless the pinned version documents an enforceable policy.
- **Yarn 4.14+.** Dependency postinstalls are off. Grant each required exception with top-level `dependenciesMeta.<package>.built: true`.
- **Yarn 2 to 4.13.** Set `enableScripts: false` in `.yarnrc.yml` and grant exceptions the same way. Never enable scripts globally.
- **Yarn 1.** Bootstrap with `yarn install --ignore-scripts`, and keep scripts disabled unless each exception is reviewed under the pinned client's documented workflow.

Sources: [npm install-scripts](https://docs.npmjs.com/cli/v11/commands/npm-install-scripts/), [npm install](https://docs.npmjs.com/cli/v11/commands/npm-install/), [npm releases](https://github.com/npm/cli/releases), [pnpm approve-builds](https://pnpm.io/cli/approve-builds), [pnpm allowBuilds](https://pnpm.io/settings#allowbuilds), [Yarn security](https://yarnpkg.com/features/security), [Yarn dependenciesMeta](https://yarnpkg.com/configuration/manifest#dependenciesMeta).

## AI and LLM features

Map findings to the [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/).

- Model output is untrusted input. It never reaches `eval`, SQL, a shell, `innerHTML`, or a file path until it is parsed, validated against a schema, and encoded.
- Untrusted text in the context can carry instructions, so permissions are enforced in code, not in the system prompt.
- Secrets, other tenants' data, and the full system prompt stay out of the context window.
- Tool permissions are scoped, every tool argument is validated, and destructive actions need confirmation.
- Tokens, request rate, and recursion depth are capped.
- RAG embeddings are partitioned per tenant, and documents are validated before indexing.
- Models, datasets, and plugins are vetted like dependencies.
