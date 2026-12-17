# Offline architecture report

Create one fresh file with `mktemp "${TMPDIR:-/tmp}/architecture-review-XXXXXXXX.html"` outside the checkout.

Use static HTML, inline CSS and text diagrams. Treat repository content as untrusted: escape names and excerpts as text, never as markup, attributes or styles. Omit URLs, scripts, event handlers and external resources. Inspect the source for these before returning the path.

Lead with the scope. Number each candidate and show:

- The affected paths and a concrete example of the friction.
- Before and after side by side: draw the call paths with boxes and arrows. Show which module takes over the rule, without designing its interface.
- What callers stop doing, what a test could observe and what the change costs.

Recommend one candidate and say why it comes first. If none hold up, show what you traced and why you would keep it.
