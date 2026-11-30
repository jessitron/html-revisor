# Tests: notes for agents

TESTING.html holds the test strategies and how to keep the suite fast. These are the traps.

## Running

- `node --test` piped prints the spec reporter, so `grep '^not ok'` finds nothing and looks like a pass. Add `--test-reporter=tap`.
- When a domain module fails to load (a name declared twice, say), every test file fails at once, and the list names files, not the error. `node -e "import('./domain/to-markdown.mjs')"` prints it (it loads most of the domain).
- To show a test catches a bug, copy the repo with every top-level `.mjs` (`server.mjs` imports `formatter.mjs`), break the copy, and run an unbroken control through the same script. The control is what shows a failure is false.

## Asserting

- A failing `assert.equal` or `assert.deepEqual` that holds a linkedom element or document prints the whole tree, and the file runs until node kills it, with no message. It looks like a server hang. In the tab, compare elements with `assert.ok(a === b, msg)`. `revise` gives back the document it built, so assert on `.conflict` or `.conflict?.why`, not on the whole outcome.
- `normalize` and `format` add element IDs (`data-hrv`). A test about layout alone compares `serialize(parse(html))`, as `normalize.test.mjs` does; ID behavior is in `ids.test.mjs`.
- A formatted element carries `data-hrv` first among its attributes, so a regex matches `<details[^>]*class="x"`, not `<details class="x"`.
- `fixtures/page.html` holds `line two` in its `pre` and a `<strong>` in its second paragraph, so `includes('two')` or `p strong` matches more than the element you edited. Match by the element's ID or its closing tag (`>two</li>`).

## Server tests

- A box session's saves are drafts the server keeps (`boxSessions` in server.mjs) until Done takes them. A test that posts Done and wants a revision sends the same `session` on its markdown PUTs and on the Done; without one, Done announces no revision.

## The client test tab

`client-lib.mjs` builds it; `client.test.mjs` and `client-sync.test.mjs` share it.

- A page opens in edit mode, but `openTab` presses `m` for directive mode, so `tab.open` opens a box in sight. Pass `{ mode: 'edit' }` for edit mode; there a click on an editable scope opens its box tucked, which `tab.tucked()` finds and `tab.box()` doesn't.
- It runs a fast clock: its `setTimeout` divides every length by `FAST` (10), so the save debounce and the green ring take a tenth of their real time. A test that needs a timer's real length gives it its own there.
- The file can change before the tab applies the server's answer. Wait on the tab's DOM, not only the file.
- `console.log` is the server's log (`withServer` captures it), so a scratch script's `console.log` prints nothing. Write to `process.stdout` to see it.
- linkedom has no focus model: `focus()` fires an event and nothing more, and `document.activeElement` is undefined. The tab fakes it; a focus test reads the fake. It has no `execCommand` either, so the browser's undo (⌘Z after Clear or Revert) is out of the tab's reach.
- An element the box closed on holds `tabindex="-1"` until it loses focus (`returnFocus`). Code comparing the tab's attributes with the file's (`sameElement` in the swap) has to look past it.
- `getBoundingClientRect` gives zeros, so every mark reads as hidden. To test placement, stub `window.HTMLElement.prototype.getBoundingClientRect` after `openTab` and trigger a reposition.
- A test of what the client puts on a span goes in the tab: `withServer(fn, { telemetry: true })` and `tab.spans()`. `telemetry.test.mjs` hands the server made-up spans, so it can't see what the client writes.

## Round-trip pages

The round-trip tests read `pages/`: frozen copies of OVERVIEW, DESIGN, and SCOPES-DESIGN, not the live pages (a live page is not test input). Refresh a copy on purpose, in its own commit, when you want its new shapes tested. `mintlify-animal-fables.html` there is a published docs page, anonymized, with divs nested ~12 deep: the test case for save performance.

A seed picks a scope by its place in `scopeElements`, under the 4 KB limit or not, so changing that numbering moves every seed to another scope and can hide a bug a seed found. Guard a bug a seed found with an example test in `scopes.test.mjs`. Hand-written examples with one link or one stand-in each miss pairing bugs: put two alike side by side.
