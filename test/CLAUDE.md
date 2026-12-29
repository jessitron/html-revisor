# Tests: notes for agents

TESTING.html holds the test strategies and how to keep the suite fast. These are the traps.

## Running

- Run tests under caps and an outer clock: `npm test` sets the caps, and for one file, `NODE_OPTIONS='--max-old-space-size=2048 --import=./test/dom-inspect.mjs' timeout 120 node --test --test-timeout=60000 test/<file>.test.mjs`, one file at a time. A run of `test/client-*.test.mjs` grew to 312 GB in 90 s, twice, and nearly took the machine down. The cause was a failing assert on a linkedom element: assert's diff walked the DOM's cycles (see Asserting). That walk is synchronous, so neither `--test-timeout` nor the heap cap stopped it, and only an outer `timeout` did. `NODE_OPTIONS` reaches the child process that runs each file; a flag on the command line reaches only the runner.

- `node --test` piped prints the spec reporter, so `grep '^not ok'` finds nothing and looks like a pass. Add `--test-reporter=tap`.
- When a domain module fails to load (a name declared twice, say), every test file fails at once, and the list names files, not the error. `node -e "import('./domain/to-markdown.mjs')"` prints it (it loads most of the domain).
- A failing run ends with `Failed (n):`, one line per failing test: file, line, name, message (`failures-reporter.mjs`, which `npm test` runs after the spec reporter). Read those lines first; the stack above them is the spec reporter's.
- A flake is a race, and a race can be the product's. To find one, run the whole suite many times, two or three at once for load, each in its own copy of the committed tree, one without `node_modules` as deploy's is. TESTING.html#flakes-2026-12-01 has the numbers and the script's shape. Then pin the race in one test by making the slow side slower (wrap `tab.context.fetch` to hold answers 50 ms, or press Done on the keystroke), so it fails every run, and fix that.
- To show a test catches a bug, copy the repo with every top-level `.mjs` (`server.mjs` imports `formatter.mjs`), break the copy, and run an unbroken control through the same script. The control is what shows a failure is false.

## Asserting

- Don't assert on wall time to show code is fast enough: under load the machine is slow, not the code. dom-inspect's 50 ms bound failed at 124 ms. Assert on what the code gave back, and keep a time bound only as a backstop, seconds wide.

- Node's assert builds a failure's diff with `util.inspect`, custom inspectors off and depth 1000, even when you pass a message. On a linkedom node it walked the whole cyclic tree, and the file ran until killed. `dom-inspect.mjs` wraps assert's comparisons so that a node, at the top or in arrays and plain objects, compares as a one-line name that holds its identity, `<p class="x"> "text" #3`. It loads with `client-lib.mjs`, `acceptance-lib.mjs`, and `npm test`'s `--import`. A test file that parses with linkedom and runs without `npm test` imports it itself. Keep the habit anyway: compare elements with `assert.ok(a === b, msg)`. `revise` gives back the document it built, so assert on `.conflict` or `.conflict?.why`, not on the whole outcome.
- `normalize` and `format` add element IDs (`data-hrv`). A test about layout alone compares `serialize(parse(html))`, as `normalize.test.mjs` does; ID behavior is in `ids.test.mjs`.
- A formatted element carries `data-hrv` first among its attributes, so a regex matches `<details[^>]*class="x"`, not `<details class="x"`.
- `fixtures/page.html` holds `line two` in its `pre` and a `<strong>` in its second paragraph, so `includes('two')` or `p strong` matches more than the element you edited. Match by the element's ID or its closing tag (`>two</li>`).

## Server tests

- A test that spawns `server.mjs` puts `...exitWithParent` (`exit-with-parent.mjs`) before the server's file in the arguments. A killed test process runs no `finally`, and without it the server lives on.
- fs.watch on macOS drops writes: libuv makes its one FSEvents stream again whenever any watch in the process starts or stops, and a write in that gap fires nothing. Tests start and stop servers all the time, so a test that writes the file and waits for the disk notice met it about 1 run in 20. `watchFile` in `interface/files.mjs` polls the file's stat every 250 ms beside the watch, so a dropped write comes 250 ms late. Don't take the poll out to speed a test, and don't wait less than about 500 ms for a disk notice.

- A box session's saves are drafts the server keeps (`boxSessions` in server.mjs) until Done takes them. A test that posts Done and wants a revision sends the same `session` on its markdown PUTs and on the Done; without one, Done announces no revision.

## The client test tab

`client-lib.mjs` builds it, for `client.test.mjs` and most of `client-*.test.mjs`. It runs the script the served page carries, so a change to the client reaches it through the joiner. A test of a module in `client/domain/`, or of `client/interface/placement.mjs`, needs no tab: import it in plain node, and hand it fakes for its ports, as `save-queue.test.mjs` does with a server and a clock.

- `withServer` there checks every body its tabs send and every answer and event they hear against `protocol-lib.mjs`, once the test's own function is done. A field new to a body or an answer goes in that file first; without it, tab tests fail with `has "x", which its shape doesn't`.
- A page opens in directive mode, so `tab.open` opens a box in sight. Pass `{ mode: 'edit' }` and `openTab` presses `m` for edit mode; there a click on an editable scope opens its box tucked, which `tab.tucked()` finds and `tab.box()` doesn't.
- Directive mode edits nothing: no text in place, and `⌘/` does nothing. `tab.edit(selector)` puts that element itself in its editing state (a click in directive mode, then `⌘\`), and `tab.content()` switches to edit mode before `⌘/`. Both leave the tab in edit mode with the box tucked: no box is in sight while an element edits. `tab.box()` is null then; `tab.tucked()` finds the box, and its field and buttons are in the tab's reach.
- linkedom has no capture phase: a capture listener on the document hears an event in bubble order, after any `stopPropagation`. The box, the markdown field, and an image's or label's field stop their keys, so the tab can't hear `⌘\` from them; press it on the body, and test those in the browser. Listeners on the document run in the order `client/main.mjs` adds them, capture or not.
- It runs a fast clock: its `setTimeout` divides every length by `FAST` (10), so the save debounce and the green ring take a tenth of their real time. A test that needs a timer's real length gives it its own there.
- The file can change before the tab applies the server's answer. Wait on the tab's DOM, not only the file. An assert on the tab right after `until(() => s.read(...))` is a race: the Revert test lost it 6 times in 60 loaded runs.
- Waiting on the file before Done lets a save's answer land first, and hides a race a person meets by pressing Done on the keystroke. A held box lost the agent's change that way (`staleBases` in `client/domain/page-copy.mjs`). When a test waits before Done, ask whether a test without the wait belongs beside it.
- `console.log` is the server's log (`withServer` captures it), so a scratch script's `console.log` prints nothing. Write to `process.stdout` to see it.
- linkedom has no focus model: `focus()` fires an event and nothing more, and `document.activeElement` is undefined. The tab fakes it; a focus test reads the fake. It has no `execCommand` either, so the browser's undo (⌘Z after Clear or Revert) is out of the tab's reach.
- An element the box closed on holds `tabindex="-1"` until it loses focus (`returnFocus`). Code comparing the tab's attributes with the file's (`sameElement` in the swap) has to look past it.
- `getBoundingClientRect` gives zeros, so every mark reads as hidden. To test placement, stub `window.HTMLElement.prototype.getBoundingClientRect` after `openTab` and trigger a reposition. `layoutOf` in `client-placement.test.mjs` does it for the window, the box, and any element.
- The client hangs its copy of the scope rules on the layer, `tab.layer.hrvRules`, for `client-scope-rules.test.mjs`. No test page held `data-no-revise` until `fixtures/switching.html`; a rule about a shape the pages lack passes the parity test however it's broken.
- A test of what the client puts on a span goes in the tab: `withServer(fn, { telemetry: true })` and `tab.spans()`. `telemetry.test.mjs` hands the server made-up spans, so it can't see what the client writes.

## The browser files

`browser-lib.mjs` drives installed Google Chrome through `playwright-core`; TESTING.html#tiers says what goes here and what stays in the tab or the domain.

- Never run `playwright install`: the files use `channel: 'chrome'`, the Chrome in `/Applications`. With no Chrome or no `playwright-core` (deploy's copy in iterate-on-docs has no `node_modules`), each test skips with the reason.
- Measure elements that move together in one `look(page, [selectors])`. The editing tag repositions on a frame, so two separate `look`s can catch it in two places, and under load the tag's key read as outside the tag.
- Chrome gives a `contenteditable="plaintext-only"` element `white-space: pre-wrap` in its style adjuster; no author rule, `!important` or not, moves it. That's why `collapseSpace` in the client exists. Check computed style before you trust a CSS fix for editing.
- On a Mac, `End` scrolls the page and leaves the caret where it was. Press `Meta+ArrowRight` for the end of a line.
- Directive mode edits nothing: a click gives focus to the box's directive, and no text goes in place. To edit a scope from directive mode, press `Meta+Backslash`, or click the scope again: a second click on the scope the box is on switches to edit mode, so `clickId` twice edits.
- Playwright sends a key straight to the page, so a key the browser or the OS takes first passes here and does nothing in a person's Chrome. ⌥⌘↑ stepped the box in every test while Chrome on a Mac took it to cycle focus through its toolbars. Before a new hotkey, check Chrome's and macOS's published shortcut lists, and have Jess press it in her Chrome. A passing browser test doesn't show the key reaches the page.
- A long paragraph in a fixture is on lines of its own after GET: the formatter wraps it. Match the file with `\s*` around the text, not `>text</p>`.
- A failing test prints the path of a full-page screenshot. Read it: the picture often says more than the assertion.
- A scratch script that sweeps a page (open each scope, check it) is too slow for the suite: 1126 scopes of SCOPES-DESIGN took 90 s. Write it under `/tmp`, import `browser-lib.mjs` by absolute path, and pass the page in `withBrowser`'s `extra`.

## Round-trip pages

The round-trip tests read `pages/`: frozen copies of OVERVIEW, DESIGN, and SCOPES-DESIGN, not the live pages (a live page is not test input). Refresh a copy on purpose, in its own commit, when you want its new shapes tested. `mintlify-animal-fables.html` there is a published docs page, anonymized, with divs nested ~12 deep: the test case for save performance.

A seed picks a scope by its place in `scopeElements`, under the 4 KB limit or not, so changing that numbering moves every seed to another scope and can hide a bug a seed found. Guard a bug a seed found with an example test in `scopes.test.mjs`. Hand-written examples with one link or one stand-in each miss pairing bugs: put two alike side by side.
