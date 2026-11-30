# Domain: notes for agents

Tier II: pure functions. The rules are in `test/architecture.test.mjs`; the root CLAUDE.md says how the tiers fit.

## linkedom

- linkedom doesn't create a missing `<html>`/`<head>`/`<body>`. It makes the first element the root, and reading `document.head` or `document.body` silently creates empty ones inside that root. Go through `parse()` in `canonical.mjs`, never `parseHTML` directly.
- `setAttribute` puts a new attribute first, not last. The formatter writes attributes in DOM order, so copying them one by one reverses them. Set them in reverse.
- `innerHTML` on a `div` parses svg children as HTML, so `<rect/>` swallows its siblings. Parse svg content wrapped in `<svg>` (`fragmentOf` in `agent-change.mjs`).

## IDs and layout

- A formatted page carries `data-hrv` on every element, first among its attributes. A normalization that fires on "no attributes" must ignore `data-hrv`, or it never fires on a page seen twice (the cleanup idempotence test on `test/pages` catches it).
- After `scopeFromMarkdown`, the DOM holds markdown-it's raw output, not canonical layout, and `scopeMarkdown` on it falls back to HTML. To read markdown or bases after a save, serialize and `parse` again, as `answerOf` in `revision.mjs` does.

## Scope rules

After changing a case or the rules in `scopes.mjs`, `to-markdown.mjs`, or `from-markdown.mjs`, or the layout in `canonical.mjs`, run `node scopes.mjs --annotate SCOPES-DESIGN.html` from the repo root. SCOPES-DESIGN.html#scopes carries generated HTML and a table of its editable scopes under each `.ex` example; this rewrites them. It writes the page in canonical form, and the report elements that came back keep their IDs and directives (`annotation.mjs`), so the diff shows only what the generated examples changed; no formatter or cleanup run is needed after.
