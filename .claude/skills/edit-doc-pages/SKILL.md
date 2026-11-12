---
name: edit-doc-pages
description: Edit or iterate on html-revisor's own doc pages (OVERVIEW, DESIGN, SCOPES-DESIGN, REPLY-DESIGN, CONCURRENCY, NAVIGATION-DESIGN, OBSERVABILITY, TESTING, ASSESSMENT, index), by hand or with iterate-on-docs, or try client.css changes in DESIGN.html. Also when a doc page in the checkout shows up with data-hrv IDs in it, or deploy refuses over one.
---

# Editing html-revisor's doc pages

The doc pages are committed in canonical form with no element IDs (`data-hrv`). The tool adds IDs whenever it formats or serves a page, so most of these traps are about keeping IDs out of commits.

## After a hand edit

1. Check the page holds no directives you need: `grep '<!-- *@AI:' <page>`. Grep that pattern, not bare `@AI:`; OVERVIEW talks about directives and holds the bare prefix in examples. The formatter decodes entities, so escaping can't hide one.
2. `node formatter.mjs <page>`, then `node cleanup.mjs <page>`. The formatter alone numbers every element; cleanup takes the IDs and the directives out. (`--check` doesn't check: it formats in place, IDs and all.)

Leave `data-hrv` off elements you add. A number you make up can match an existing ID, and the formatter retires every copy, so the existing element loses its ID too.

SCOPES-DESIGN.html's generated examples come from `node scopes.mjs --annotate SCOPES-DESIGN.html` instead; see `domain/CLAUDE.md`.

## IDs left in a page

A doc page in the main checkout with element IDs in it is left over from Jess trying the tool on it; she doesn't always run the finish step. Revert it (`git restore <page>`). First check the IDs are the whole change: `node cleanup.mjs` on a copy of the page and on a copy of `HEAD`'s should give the same file. If they differ, the page holds an edit or a directive: tell Jess instead of reverting.

With a tab open on a page, cleanup doesn't stick: the tab hears of the change, its catch-up GET formats the file, and the IDs are back within moments. `git commit -- <page>` reads the working tree, so it commits them. Run cleanup and `git add` the page in the same command, check `git show :<page> | grep -c 'data-hrv="'` says 0, then a plain `git commit`, which reads the index.

`./deploy` refuses while a page has IDs in it. Revert as above. If a page holds more than IDs, deploy from a clean detached checkout of main: `git worktree add --detach $CLAUDE_JOB_DIR/tmp/deploy-wt main`, run `./deploy` there, then `git worktree remove` it.

## Reading a page

The formatter puts each element of an `<svg>` on its own line, so a directive inside a diagram is in reach of Read, which cuts lines off at 2000 characters. A `<text>` stays whole on one line; its whitespace renders. Every element inside an svg can take a directive. Commenting on SVG text works and Jess likes it; see the SVG yak before changing it.

## Iterating with Jess (iterate-on-docs)

- The browser saves a directive while Jess types it, so a directive can be half-written when you find it ("I like it. It"). Before editing the file, wait until its mtime has been still for about 20 seconds; an edit mid-typing makes her next save fail as stale.
- In a background session, edits in the shared checkout get refused, so the loop runs in a worktree. Enter the worktree before the first turn and start the server on the worktree directory, so Jess's browser saves land where you edit. If you start in the main checkout and move later, commit her turn on main first (the worktree branches from it), then restart the server on the worktree and give her the new URL. When the loop ends, merge to main so the document edits land in a lump, nicely grouped.
- Only html-revisor takes directives, so show a page with `./run`, not a static server.
- Every question for Jess goes in the page, in its Questions section or beside what it's about, never in chat alone. Chat scrolls away; the page is where she answers.

## Driving Chrome

- A click right after `navigate` can land before the client script runs. Wait a second first.
- Navigating to the same URL with a new `#hash` only scrolls; it doesn't reload. Add `?r=N` to force a fresh load.

## DESIGN.html and client.css

`client.css` holds every style the tool adds to a page. DESIGN.html links it and draws each component from the real classes inside a `.hrv-layer` wrapper; try style changes there, against its stress test of hostile backgrounds. The stress test's photo, `design/cat-on-table.png`, is Jess's own, so it can be public; GitHub Pages serves DESIGN.html with it. Any photo added here must be one she has the rights to.
