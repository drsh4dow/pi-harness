---
name: dumpfile
description: "About to reference a screenshot, recording or other local file in a PR, issue or comment: serve it at a public URL first."
disable-model-invocation: true
---

# Dumpfile

Workers return a local path and never upload. Only the primary may upload, and only with explicit human authorization to make this file public on Dumpfile. A request for a PR, issue or comment is not permission to publish an attachment. If in doubt, keep it local and ask. Inspect the final file first. Never publish credentials, raw sessions or private user data.

Run `cli/bin/dumpfile upload <path>` from this skill's directory to upload an asset to R2. The command prints a read-only public URL for sharing videos, images, and other files; `--json` adds the key, byte count, and content type. It installs its own dependencies with Bun on first run.

Uploads are public and subject to 30-day object-age retention once the bucket policy is provisioned. R2 deletes asynchronously, usually within 24 hours after eligibility; links are not permanent. Keep a separate copy of evidence needed later. Expiration cannot recall downloaded copies.

For setup on a new machine, a missing or rejected config file, retention checks, or a cache-header mismatch after upload, read [README.md](README.md). Do not claim retention is deployed from a successful upload alone. Applying retention to existing uploads requires explicit owner approval.
