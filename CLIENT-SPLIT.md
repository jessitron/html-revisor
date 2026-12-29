# Splitting client.js into modules

The working plan for the yak "Client as its own small app". Delete this file when the last stage lands; what a stage built lives in the code and the README.

`client/` is written as ES modules. On each GET the server joins them into the one inline `<script id="hrv-client">` it serves today. The split changes no behavior and nothing in the README's Contract. A bug found along the way gets a yak, not a fix.

Names below come from reading `client.js` at 7505f7f, with the field-saving fix in. Refer to functions by name; line numbers move.

## 1. Delivery: joined inline

ASSESSMENT.html sketched modules served from `/.hrv/client/`. Joining them inline is recommended instead. The source is the same either way, so this can change later in one place.

| | Joined inline | Modules from a route |
|---|---|---|
| Timing | As today: runs in place at the end of body | Deferred, so our document capture listeners register later than today |
| Requests | None extra | About 25 per load, while each open tab already holds an EventSource |
| Page and client match | One response, always the same version | A restart or upgrade between requests can mix versions |
| Page saved as a file | As today | Module imports fail on `file://` |
| Test tab | `vm.runInContext` unchanged, so every tab test guards every stage | Needs a rewritten harness while the tests must hold still |

What it costs: a small joiner to own, a restricted import/export syntax, and stack traces that point into the served page, as now.

**The joiner: `domain/client-script.mjs`**, pure, `joinModules(sources, entry)`, where `sources` is `{path: text}`.

- It follows imports from `entry` and emits each reachable module once, dependencies first. Each module gets its own function scope, so two modules can use the same private name.
- Output shape:

```js
(function () {
'use strict';
// client/domain/thread.mjs
const $0 = (function () { /* body */ return { joinTurn, pastSent }; })();
// client/main.mjs
const $1 = (function () { const { joinTurn, pastSent: past } = $0; /* body */ return {}; })();
})();
```

- Accepted, at column 0 only: `import { a, b as c } from './x.mjs';` (names may span lines) and `export function|async function|const|class name`.
- It throws, naming the file, on: any other column-0 `import` or `export` (default, `*`, `export {}`, `export let`), `import(`, `import.meta`, a missing file, a name the target doesn't export, a cycle, `</script` in a source, or a `<!--` with no `-->` after it, which can hide the script's end from the HTML parser. An import takes single quotes, a semicolon, and nothing after it on its line but a comment.
- It is text matching, so a comment or template literal with a line starting `import` or `export` throws too, and so does `import(` in a comment.
- A module keeps its lines: an import leaves its newlines behind, and its names arrive on the line above the module's first.
- `readClientAssets` in `interface/files.mjs` returns `{ css, modules }`: `client.css`, every `.mjs` under `client/`, and `domain/protocol.mjs`. Interface can't import domain, so `getPage` in `server.mjs` calls `joinModules` and passes `{ css, js }` to `injectClient`. The joiner reports only on modules `main.mjs` reaches.
- A module's comments go into every served page, `domain/protocol.mjs`'s too. An acceptance test says no directive or reply is there as an HTML comment, so none is written out in one.
- `client.css` stays at the root; the doc pages link it.

## 2. Module map

**Rules**

- `client/*.mjs` is Tier I, `client/domain/` Tier II, `client/interface/` Tier III. Client code imports only client code, plus `domain/protocol.mjs` from Tiers I and II.
- Interface imports no domain. Orchestration passes it values and callbacks.
- Importing a module does nothing. A stateful module exports a `createX(ports)` factory, and `main.mjs` calls it.
- Shared state is properties on its owner. Never export a variable that gets reassigned.
- Tier I modules don't import each other, except that `main.mjs` imports them all. It connects them with callbacks such as `{ takeHeld: () => answers.takeHeld() }`. Today's call loops (closeBox, seatText, takeHeld, applyScope, dropBox) stay, as named ports.
- Moved code keeps its text and its `var` style, so `git diff --color-moved` shows the real changes.

### Tier II, `client/domain/`: no DOM, no fetch

| Module | Owns | Functions moving in | Exports |
|---|---|---|---|
| `caret-spot.mjs` | Where a caret goes in another text | `SYNTAX`, hideSyntax, wordsOf, pairWords, offsetIn | `offsetIn` |
| `thread.mjs` | Rules for turns | joinTurn, pastSent, extendsThread | those three |
| `page-copy.mjs` | The tab's copy of the page as the server last said it | hasText, hasThread, lastSaid, isNewReply, repliesSeen; the data half of setDirective, moveId, applyState (`takeTurns`); taking bases past held ones (`takeBases`) | `createPageCopy(served)`: the data are properties, the functions beside them |
| `notices.mjs` | Notices heard, and acks on their way | becauseOf, beingAcked, settleAck (`settle`); the list half of syncNotices (`hear`) and ackNotice (`ack`). Port: `holds(outerId, innerId)` | `createNotices(list, ports)` |
| `save-queue.mjs` | What waits, what is in flight, what each PUT carries | addUnsent, bodyFor, saveNow, scheduleSave (`schedule`), refused (queue half), sendDone, sendAck, addRefresh, refresh, waiting, htmlPending, markReverted, sendLeft, moveId (queue half), startSave, listen's version check (`heard`); and a text field's typing: isTypedSave, typingUnsaved, fieldBody, finishTyping, and what the `input` and `change` listeners do to the queue (`fieldTyped`, `fieldChanged`) | `createSaveQueue(copy, ports)`, `isContent(kind)` |
| `box-session.mjs` | One opening of the box, data only | draftOf, notice() (the docket's words), isWorking, refused's messages | `createBoxSession(copy, ports)`: one object for every box, its data properties. Ports: replying, `tagOf(id)` |

`createSaveQueue` ports, each with a do-nothing default as in `domain/step-port.mjs`:

- `server`: put, done, ack, state: the gateway's putChange, postDone, postAck and getState, in their shapes. The queue says which save ends typing and should outlive the page (`outlives` in main today); the gateway decides whether it fits in a keepalive request
- `clock`: now, later, cancel
- `trace`: start, text, end. (The one event is closeBox's, on `queue.inFlight.span`)
- `page`: has, ancestorsOf, fieldValue, isTyped, tagOf, htmlOf, all by ID; boxOpen, which marks the change `fromBox` as it goes
- `told`: answered(change, data, body), refused(change, why), settled(change), caughtUp(state, retry), acked(id, notices or null), problem, status. `settled` is where main puts updateDocket, so "saving…" goes, and takeHeld. In `refused`, main asks for `queue.dropLike(change)` when the box is the change's own

Building a field's body changes the queue's state: fieldBody writes `sentValues`, which the next body for that field reads as `over`. So build one body per request sent, and never one to look at.

### Tier III, `client/interface/`

| Module | Functions moving in |
|---|---|
| `page.mjs` | readServed (the served JSON scripts); elementFor, noRevise, targetElement, isField, isPageField (takes `inLayer`), isTyped (both take the element), FIELD, fieldValue, follows, innerFirst, scopesOut, ancestorIds, describe, SPACE, isHidden, isCell, placeInPage, scrollToShow, returnFocus |
| `scope-rules.mjs` | isScope, isTextScope, isLabel, isImage, canGoInPage, canSwitch, hasEditingState, editScope, and the tag lists: `createScopeRules(markdownOf)` |
| `layer.mjs` | the layer; inLayer, layerOrigin, isTool, cropGap, makeCrop, positionCrop: `createLayer()` |
| `placement.mjs` | arithmetic only: clamp, overlapMiddle, overlaps, markerSpot, and boxWidth and boxSpot, the width, side, left, top and notch math from positionBox; their constants |
| `widgets.mjs` | icon, button, label, fieldAction, fit, setField, typeOver |
| `keys.mjs` | `keysFor(platform)`: MAC and the key names, modeKey, isModeKey, isPlaceKey, stepKey, markKey, typingSomewhere |
| `spans.mjs` | randomHex, clock; and startSpan, addEvent, setText, endSpan, flushSpans: `createSpans(path, tracing)` |
| `gateway.mjs` | the requests, the EventSource, traceparent; putOptions and KEEPALIVE_MAX. `putChange(body, outlive, span, answered)`, `postDone(body, span, answered)`, `postAck(body)`, `getState(since, span)`, `hearEvents(handlers)`. `answered(status)` hears the headers arrive, before the body is read. finishTyping's request as the page goes is `putChange` with its answer and its failure ignored, and no span |
| `box-size.mjs` | readBoxSize, `saveBoxSize(size)` |
| `marks.mjs` | hover, markers, tip, notice marks: setHover, positionHover, flash, positionSelected (the open box's crop), positionMarkers, showTip, hideTip, positionTip, noticeMark, positionNotices, noticeElements, dropGone, the drawing half of syncMarker and syncNotices: `createMarks(layer's parts, ports)` |
| `docket.mjs` | the docket's DOM, stepButton, updateDocket as `render(facts)`, showProblem, `showNotice(text)`, replyArrived: `createDocket(layer, modeKey, ports)`. The facts hold the counts (directives, newReplies, changes), `directing`, and the queue's typingUnsaved: a problem's words win over "saving…". When something of its own changes, its `update` port has main gather the facts and render |
| `box-view.mjs` | openBox's DOM (`make`, then `show` puts it in the layer), grip, applyBoxSize, positionBox, threadView, showThread, syncBar's DOM (`showBar`), boxStatus (`status`), wrapTab, clearDirective, toEditButton: `createBoxView(layer, keys, ports)`. `box` and `directive` are getters: the open box's element and its field, or null |
| `editing-tag.mjs` | editingTag (`open`), the drawing half of syncEditing (`sync(now)`), positionEditing (`position(el)`): `createEditingTag(layer's parts, keys, ports)`. toDirectiveButton is an export of its own, for the image's popover too |
| `rich-text.mjs` | tree work on a copy: inOrder, pathTo, nodeAt, cut, textsBetween, markOf, wrapIn, unwrap, unmark, mergeMarks, draftHtml, collapseSpace, takesLines |
| `selection.mjs` | selectionIn, `selectKept` (what puts back the selection askLink kept), selectTexts, putContent, textRuns, textOf, spotOf, spotUnder, caretAtEnd. Each takes the element |
| `rich-edits.mjs` | markText, editSelection, linkText, linkAround: edits to the element they are given, with nothing kept, so they are interface, and `editing.mjs` stays under 450 lines |
| `asks.mjs` | the ⌘K field (askLink), image popover, label field, layOver, askKeys, dropAsk, dropLinkAsk: `createAsks(layer's parts, modeKey, ports)`. Each reports its value by callback. `asking` says whether an image's or a label's field shows |
| `markdown-field.mjs` | the field and its keys (`open`), wearElement and the stand-in cell (`enter`), the DOM half of seatInPage (`seat(el, spill)`) and leavePage (`leave`): `createMarkdownField(ports)`. `field` and `inPage` are getters |
| `swap.mjs` | fragmentFor, replaceRun, firstElement, bodyContent, keepOf, keepsIn, destroys, swapOne, sameElement, setChildren, keepBasesOf. Takes `isTool`, `textEl` and the keep pattern as arguments |

### Tier I, `client/*.mjs`

| Module | Holds |
|---|---|
| `main.mjs` | reads the served state, creates everything but the tag, the asks and the markdown field, which `editing.mjs` makes for itself, connects ports, registers page listeners in order, starts; positionAll and schedulePosition |
| `box.mjs` | openBox, closeBox, dropBox, moveBox, stepScope, boxScopes, syncBar, resolveThread, and syncActions and showThread, what the box shows now: `createBox(copy, queue, ports)`. It asks `editing` to open, finish and close with the box |
| `editing.mjs` | setDirecting, toDirecting, toEditing, switchPlace, seatText, seatInPage, finishText, setAttributes, setLabel, revertScope, revert, shownAs, inText, syncEditing, caretSpot, caretInField, caretInText; `open`, `finish`, `close` and `enter`, for the box; and the text's three listeners, as handlers main registers in their places: `createEditing(copy, queue, ports)`. What the box and the answers read of it (`directing`, `textEl`, `inPage`, `field`, `fieldTyped`) are getters |
| `answers.mjs` | what the server says goes into the page: answered, settled, applyScope, tookHtml, takeHeld, landedOn, applyState, swapIn, turnInBox, moveId. `createAnswers(copy, queue, ports)` gives answered, settled, applyState and takeHeld |
| `stepping.mjs` | step, stepRow, firstReply, firstChange, ackCurrent, directiveElements, directiveCount, newReplyCount, the ⌥ arrows and the c, d, n, p, space and Enter rules, as handlers main registers in their places: `createStepping(copy, marks, ports)` |

### The shared variables: writers today, owner after

| Variables | Written today by | Owner after |
|---|---|---|
| directives | applyScope, applyState, landedOn, moveId, sendLeft, setDirective | page copy |
| threads | applyScope, applyState, moveId, resolveThread, turnInBox | page copy |
| markdowns; committed | applyScope, swapIn, tookHtml; never | page copy |
| bases, version, shown, savedDirectives | saveNow, swapIn, applyState, landedOn, turnInBox | page copy |
| heldBases, staleBases | swapIn, closeBox | page copy (`hold(ids)`, `boxClosed()`, `caughtUp(state)`), private to it; they outlive the box |
| unsent, saving, inFlight, saveTimer | about 10 functions | save queue; `saving` and `saveTimer` are private to it (`sendWaiting()`, `moreToSave()`) |
| drafts, sentValues | the `input` and `change` listeners, finishTyping, fieldBody, refused | save queue, private. moveId moves neither: keep it so |
| edits, htmls, attrs, spills, splitting | openBox, askLabel, finishText, setAttributes, applyScope, moveId, refused, saveNow | save queue |
| notices, heardNotices, acking | syncNotices, ackNotice, settleAck | notices |
| boxId, boxHit, boxOpened, boxSent, boxTucked, boxBehind, boxHeld, boxMovedTo, boxRefused, `box.hrvStart` | openBox, dropBox, moveId, applyState, swapIn, landedOn, refused, closeBox, turnInBox | box session |
| box, statusTimer, boxSize, and the `box.hrv*` and `tag.hrv*` expandos | openBox, dropBox, grip | box view and editing tag, private to each: others read `view.box` and `view.directive`. `box.hrvContent` is not the box's but `editing.mjs`'s |
| directing, textEl, inPage, standIn, fieldTyped, placed, `box.hrvSpot` (`heldSpot`), `box.hrvContent` (`markdown.field`) | setDirecting, seatText, switchPlace, leavePage, the input listeners, caretIn* | `editing.mjs`; inPage, standIn and the field in its `markdown-field` |
| heldHtml | tookHtml, takeHeld, applyScope | `answers.mjs` |
| current, flipping, flashTimer | step, firstChange, the marker click, moveId, clicks | `stepping.mjs` (`startFrom(id)`, `moved(from, to)`) |
| hovered, flashed, tipId, tipOfNotice, markers, noticeMarks | setHover, step, swapIn, showTip, hideTip, sync* | marks (`dropGone()` for swapIn, `flash(el)` for step) |
| problem, problemIsNotice, arrived | showProblem, replyArrived | docket |
| ask, linkAsk, measure | ask*, drop* | asks |

`placed` is also a local name inside positionMarkers and markerSpot. They are different things.

### Order that must not change

1. **Page listeners**, in this order (c = capture): document mouseover c, mouseout c, mousedown c (hideTip); window scroll, resize, ResizeObserver; document keydown c (`⌘\`); window keydown (`m`); document keydown (⌥ arrows); document click c (ends flipping); window keydown (flip keys); document input, beforeinput, keydown c (text in place); document change (a field's save), document input (typing in a field); window blur, window visibilitychange c, window pagehide c (`leave`: finishTyping, then flushSpans); document submit, click c (main). linkedom has no capture phase, so in the test tab this order is the behavior.
   - `leave` calls finishTyping, then flushSpans: a keepalive request and a beacon share one 64 KB allowance, and a field's last save must get it. Keep both calls in one function. pagehide fires on the window itself, where Chrome runs the listeners in the order they registered, `c` or not, so two listeners would put first whichever registered first. Only a browser shows this (`test/browser-fields.test.mjs`).
   - The window's blur listener takes no capture: with it, it would hear every element's blur.
   - The two document input listeners each check their own target (inText, isPageField), so their order doesn't show.
2. **Layer children**: hover crop, selected crop, tip, docket, then markers, then notices (tile, then crop), then the open box's editing tag and the box.
3. **A PUT's answer**: bases (not held or stale), savedDirectives, landedOn, resolve, applyScope, splitting cleared, tookHtml, syncNotices, span text, addRefresh if `before !== version`, shown, version, showProblem, boxStatus. Then spans end, `saving = false`, `inFlight = null`, updateDocket for a field's save, takeHeld, and saveNow if reachable.
4. **Bodies are built when the PUT goes out**, not when queued. Coalescing depends on it.
5. **One PUT at a time, with one exception**: on pagehide, finishTyping sends the typed saves still queued beside the PUT in flight, since no answer may come to start them. They stay in `unsent`, so a page that lives on sends them again, in turn. `over`, the value the tab last sent, is what lets a save with an old base land. finishTyping also moves typed saves to the front of the queue, before saveNow takes one; on blur and hidden it does that and no more.
6. **A field's save whose element left the page** is refused in saveNow before any request, and the queue goes on.
7. **Start**: markers for directives, markers for threads, syncNotices, `data-hrv-mode`, updateDocket, listen.

## 3. `domain/protocol.mjs`

Built, in stage 1: the file is the reference for every shape. It imports nothing, runs on both sides, and fits the joiner's syntax. The tab uses its names and builders since stage 3. The server imports it at startup, so changing it needs a restart.

**Owns**

- Constants: `REPLY` (`@Human`), `PAGE_DATA` (the page's JSON script IDs), `SPANS_PATH`, `CHANGE_EVENT` and `NOTICES_EVENT`, `CONTENT`, agent-change `KINDS` and `WHERE`, `KEEP` (the word alone; the tab's pattern adds the ID). The server and the domain import them from here. `change.mjs` still holds its own `WHERE`.
- Request shapes, each with a comment and a check beside it: a PUT change (directive, markdown, html, attributes, resolve, field), the PUT reply, the PUT agent change, POST ack, POST Done.
- A field change's two extras, which no other kind takes: `draft` (boolean), a save as you type, which prints no Announcement; and `over` (string), the value the tab last sent, on which the save lands whatever its base. The shape is the protocol's; keeping the value from before the first draft is `fieldDrafts` in `server.mjs`, and what `over` allows is `check` in `revision.mjs`.
- Answer shapes as comments: save, 412, reply, agent change, scope read, state with swaps, ack, Done, and both events.

**Exports:** `changeKind(body)`; `wrongChange`, `wrongReply`, `wrongAgentChange`, `wrongAck`, `wrongDone`, each returning null or today's exact 400 text; and the builders for the tab, which give the bodies it sends today, names in the same order:

- `changeBody(kind, id, base, value, extras)`. `extras` holds any of `replies, ancestors, session, spill, paragraphs, draft, over`; the body takes those that go with its kind and aren't null or undefined, so `bodyFor` can pass `session` for every kind. The caller still decides whether a spill is this session's, passes `true` or nothing for `paragraphs` and `draft`, and gives `''` for a base it lacks.
- `doneBody(id, {session, directive, saw, ancestors})` and `ackBody(id)`.

| Who | Checks |
|---|---|
| Protocol | shape: which fields, their types, which go together |
| `server.mjs` | calls the checks, turns a message into a 400, and 409 when replies are off |
| `revision.mjs`, `html-edits.mjs`, `fields.mjs`, `agent-change.mjs` | meaning: stale base, gone ID, not a text scope, blank text |
| The tab | builds through the builders and trusts answers, as today |
| Tests | `test/protocol-lib.mjs` has a checker for each answer and event. `openTab`'s fetch and EventSource record what's wrong with each body, answer and event, and `withServer` asserts there was nothing once the test's function is done, so every tab test is a contract test. (Thrown inside the fetch, it would read as a failed save.) The browser tests don't check |

Keep the quirk: `putChange` tests `'change' in change` before knowing the body is an object, so a JSON string, a number other than 0, or true gives a 500 and null gives the 400.

## 4. Stages

**Every stage**

- Read CLAUDE.md, test/CLAUDE.md and this plan first.
- Move, don't rewrite.
- Add the "tests first" and see them pass on the old code, in their own commit.
- Run `npm test` with no failures and no browser tests skipped; they need Chrome and `node_modules`.
- Commit code, tests and the docs it makes false together.

**Stage 0. Start line.** Done: the field fix is committed, and what it added has its place in the tables and the order list above. The suite at the start line is 598 tests: 597 pass, 0 fail, 1 skipped (the Honeycomb export, which needs a key), in 12 s. Two of its files guard the field saves through every stage below: `test/client-fields.test.mjs` in the tab (each way of leaving, the pagehide save beside one in flight, a refused field, "saving…"), and `test/browser-fields.test.mjs` in Chrome (the tab closes or goes elsewhere right after a keystroke). Run both at stages 3, 4, 5, 7 and 9.

**Stage 1. Protocol, server side.** Done: `domain/protocol.mjs`, `test/protocol.test.mjs`, `test/protocol-lib.mjs`. The suite after it is 612 tests: 611 pass, 1 skipped. `node --test` counts every `.mjs` in `test/`, so a new library file adds one to the total.

**Stage 2. Delivery and tiers.** Done: `client/main.mjs` is the old `client.js`, unchanged, wrapper and all; `domain/client-script.mjs` joins; the architecture test holds the client's rules; the tab tests run the script out of the served page. The suite after it is 650 tests: 649 pass, 1 skipped.

- `client/main.mjs` still has a wrapper around everything. An `import` goes above it, at column 0.
- The docs say "the client" or `client/` where they place a function, so moving one between client files makes few of them false. README's Design says the client is all in `client/main.mjs`, and CLAUDE.md says most of it is: update both as modules leave.

**Stage 3. Pure leaves.** Done: `caret-spot`, `thread`, `keys`, `placement`, `widgets`, `rich-text`, `swap`, and all of `page`'s row are modules, and the tab uses the protocol's names and builders. The suite after it is 666 tests: 665 pass, 1 skipped.

- `test/client-placement.test.mjs` holds the tables of places, run on `placement.mjs` in node and again in the tab, with a layout made up for it (`layoutOf`). `test/client-requests.test.mjs` pins every body word for word, `test/client-thread.test.mjs` the rules for turns.
- `readServed(PAGE_DATA)` in `page.mjs` gives the served state, with `replying` and `tracing`. `isPageField(t, inLayer)` takes `inLayer`, still in main with `isTool`: once `layer.mjs` has them, both are interface, but the layer is made when `main.mjs` runs, so they stay arguments.
- `main.mjs` measures and moves (positionBox, positionMarkers); `boxSpot` and `markerSpot` choose.

**Stage 4. Gateways.** Done: `layer`, `scope-rules`, `box-size`, `spans` and `gateway` are modules, and `main.mjs` makes no request of its own. The suite after it is 680 tests: 679 pass, 1 skipped.

- `test/client-gateway.test.mjs` pins the spans and the requests that fail, for stage 5 too: an ack, a Done or a catch-up that fails leaves the queue as it should. `test/client-placement.test.mjs` has the box's dragged size.
- `boxSize`, FIELD_MAX, applyBoxSize and grip stay in main until stage 8. `layer.hrvRules` is set in main.
- `leave`, which calls flushSpans, is in main, in its place in the order.
- After an ack that fails, the queue waits for the next change; after a Done or a catch-up that fails, it goes on. A save that gets no answer goes back in the queue and waits; one refused lets it go on.

**Stage 5. The sync engine.** Done. The riskiest coupling and the best covered: client-sync, client-agent, client-fields, browser-fields, client.test's reply and spill tests, two text-in-place race tests. Three commits, suite green at each. The suite after it is 714 tests: 713 pass, 1 skipped.
- **5a.** Done: `page-copy` and `notices`. In `main.mjs`, `copy` is the page copy, but a `copy` inside editSelection and what it calls is the element's clone.
- **5b.** Done: `save-queue` with its ports. The answer order above is `answered`, and its end is `settled`.
- **5c.** Done: `client/answers.mjs`, with answered and settled in it too, so the whole order is in one file. Its `view` and `editing` ports read main's loose variables through getters, until stage 8 gives them owners. `refused` and `acked` stay in main.
- Tested first, in the tab: a refused field save outside a box says "Reload to see the page as it is now"; an ack during a save waits its turn; a state naming an element the tab lacks makes the next catch-up take the whole body.
- `test/save-queue.test.mjs` and `test/page-copy.test.mjs` are in plain node with a fake server and clock: coalescing, one PUT at a time, the pagehide exception, typed saves first when you leave, `draft` and `over` across saves, Done after its saves, retry after no answer, a 412 dropping queued content saves but not directives, held and stale bases.

**Stage 6. Box session.** Done: `box-session`. In `main.mjs`, `session` is the box session, one object for every box the tab opens, and answers holds it too, so change it and never replace it. The suite after it is 721 tests: 720 pass, 1 skipped.

- `session.drop()` clears what dropBox did: id, tucked, opened, sent. What the file did under the box and what was refused stay for closeBox, which reads refused and movedTo after dropBox, before clearing them.
- `session.opened` is the object a waiting Done holds, and the queue changes its directive.
- The words for a refused save from no box ("Reload to see the page as it is now") stay in main's `refused`.
- `test/client-box-session.test.mjs` is in plain node (`box-session.test.mjs` is the server's).

**Stage 7. Marks and docket.** Done: `marks`, `docket` and `client/stepping.mjs`, a commit each. The suite after it is 723 tests: 722 pass, 1 skipped.

- `test/client-marks.test.mjs` pins the layer's child order, and that a marker's hover and tip, and the next step, follow a moved ID.
- The selected crop is the marks' too, since it sits between the hover crop and the tip in the layer: `marks.positionSelected(el)`.
- In main stay the halves that know the page copy and the queue: syncMarker, syncNotices, ackNotice, acked, updateDocket. So do `directing`, setDirecting and shownAs, until stage 8.
- Create the marks before the docket, for the layer's order. Whatever stage 8 adds to the layer, it adds when a box opens.

**Stage 8. Box view and editing.** Late because linkedom fakes focus and has no layout; by now the state it touches has owners. Two commits:
- **8a.** Done: `box-view`, `editing-tag`, `client/box.mjs`. `test/browser-box.test.mjs` has the box's sides, its pin and its grip in Chrome, and `test/client-keys.test.mjs` Tab in the box. Interface knows no `REPLY`, so box.mjs tells the view which turns are the agent's. The markdown field is never in the box, so it goes with the editing, not the box view.
- **8b.** Done: `selection`, `rich-edits`, `asks`, `markdown-field`, `client/editing.mjs`. The suite after it is 728 tests: 727 pass, 1 skipped.
- In main stay the halves that know the page copy, the queue and the marks at once: syncMarker, syncNotices, ackNotice, acked, updateDocket, setDirective, scheduleSave, refused, listen.
- Protected by: client-editing, client-in-page, client-edit-mode, client-mode-switch, client-scope-fields, client-rich-edits, and the browser files.
- Tests first: Tab and Shift-Tab wrap in the box, hidden buttons skipped; in the browser, the box beside, above and pinned to its element, and a grip drag.
- askLink and askHostLink were near copies. Now `asks.askLink(el, was, give, back)` is the one field, and `editing.mjs` says what each does with the address.

**Stage 9. Finish.**
- `main.mjs` is wiring only: drop its inner wrapper, aim for under 300 lines, no other client file over about 450.
- Finish the docs, and add a yak for Jess (👩🏽‍🦱) to try the README's manual checklist in Chrome.

## 5. Architecture test, docs, deploy

**`test/architecture.test.mjs`** (built, in stage 2)

- Tiers: `client/x.mjs` 1, `client/domain/` 2, `client/interface/` 3.
- A client file imports only client files or `domain/protocol.mjs`; never `node:` or `vendor/`.
- No server file imports `client/`. Only the joiner reads it, as text.
- `domain/protocol.mjs` imports nothing.
- `client/domain/`, with comments and strings stripped, names no `document`, `window`, `fetch`, `location`, `navigator`, `localStorage`, `setTimeout`, `performance`, `EventSource` or `crypto`.
- Add a made-up violation of each to the existing "catches each kind" test. Don't loosen a rule.
- Tier I modules don't import each other, `client/main.mjs` aside (since stage 5).

**Docs**

| File | Change |
|---|---|
| README Design | "plain script" becomes "modules the server joins into one inline script"; add the client's tiers; replace Tier I's long run of body shapes with a short table linking `domain/protocol.mjs`; fix `client.js` mentions (stage 2 did all of this). Leave the Contract and Directive format alone |
| CLAUDE.md | the "plain browser script" gotcha, "a PUT change touches `client.js`", the tier paragraph, and "two that touch the client collide", which narrows to the same module |
| test/CLAUDE.md, TESTING.html | the harness runs the served script; client domain tests run in plain node |
| OVERVIEW.html | the browser box in the modules diagram, and "inject client" with its sample. Same commit as stage 2, and tell Jess. Use the `edit-doc-pages` skill |
| OBSERVABILITY.html | "plain script inlined with no build": still no build, now joined modules |
| SCOPES-DESIGN, NAVIGATION-DESIGN, `domain/scopes.mjs` comments | file names |
| ASSESSMENT.html | at stage 9, mark recommendations 3 and 4 done; leave its numbers |
| CLEANUP.md | at stage 9, remove item 5; item 6 is then unblocked |

**deploy** archives everything but its `dev_only` list, so `client/` ships with no change. Check that this file does not ship.

## 6. Open yaks that wait for the split

- Rename code identifiers to match scope / editable scope: right after. Keep today's names during the split.
- Everything else that edits the client: hold until stage 9.
- Easier after: the server-is-down notice, the lost save from an out-of-date tab, the half-typed link, ⌘/ right after typing, fetching a scope's markdown when its box opens, Concurrency 4 and 5.
