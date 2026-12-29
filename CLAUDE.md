# html-revisor: notes for agents

Read `README.md` for usage. Build history is in git log; open work is in `yx`. `OVERVIEW.html` is the picture of the project for humans: architecture now and planned. `SCOPES-DESIGN.html` is the home of the scope, markdown-editing, and element-identity decisions: its Decided tables at the top link to the cases in #scopes. `REPLY-DESIGN.html` is the design for replies, the agent answering a directive in the page: its Decided table, flow, and prototypes; the yak "Replies: a conversation on each element" builds it. `CONCURRENCY.html` is the plan for concurrent changes to one page: its steps, release points, and the design of the steps not built yet. What a step built lives in the code, the README, and the design page it belongs to, not there. `NOTICES-DESIGN.html` is the design for notices, how the user sees what the agent changed: which element wears a mark, what takes one off, and removals and moves. `NAVIGATION-DESIGN.html` is the design for moving through a page's changes and directives by key, and the docket's rows. `research/` holds research agents' reports, each linked from the design doc that asked for it; they are records, not kept current. No design doc asked for two of them: `research/chopin-ideas.html`, interface ideas raided from githubnext/chopin (questions as records, threads pinned to passages, anchors, change marks, message delivery), with Jess's notes on which fit html-revisor; and `research/plannotator-ideas.html`, the same from backnotprop/plannotator (word diff, question cards, quick labels, whole-page comments, a send button), each with its yak. `DESIGN.html` shows everything the tool adds to a page; it links `client.css`, the same stylesheet the server inlines, so it can't drift. `OBSERVABILITY.html` explains the telemetry and links Honeycomb queries for it. `TESTING.html` explains our test strategies and how to keep the suite fast. Its numbers are dated records for comparison, not kept current: don't update them when you add a test. When you measure, add a new dated record. `ASSESSMENT.html` is an architecture and code quality assessment with ranked recommendations. GitHub Pages publishes main as it stands on GitHub, so OVERVIEW and every page and file it links are public once pushed; `index.html` redirects to OVERVIEW. When a change alters the architecture or lands something marked directional there, update it in the same commit and tell Jess.

## Where the code lives

The code lives here. A built output is vendored into the iterate-on-docs plugin at `~/code/jessitron/iterate-on-docs/html-revisor/`, and that copy is the one Jess runs day to day. Don't edit the copy; change it here, merge to main, then run `./deploy` (see README, "Deploy"). `iterate-on-docs/html-revisor/VENDORED.md` records which commit it came from.

When you deploy, push this repo's main to origin too (`git push origin main`), without asking: the deployed commit belongs on GitHub.

To release after a deploy, run `/Users/jessitron/code/jessitron/iterate-on-docs/release patch --push` by that absolute path: `.claude/settings.json` allows exactly that, and auto mode blocks other spellings. A patch (bug fixes) is always allowed. Adding features is a minor version bump, and often includes an update to the skills in iterate-on-docs (to tell the agent how to use it, if it's an agent-facing feature). This is allowed without asking, too. Any change to this program that would break the current way iterate-on-docs works is a major release, and Jess needs to test and approve it first.

The code is in three tiers, and a file's tier is where it lives: the top-level `*.mjs` files are Tier I, orchestration (the entry points, whose paths the Contract names); `domain/` is Tier II, pure functions; `interface/` and `vendor/` are Tier III. `test/architecture.test.mjs` holds the rules: no import cycles, imports point down, the domain touches no process, console, filesystem, or interface module, and only `interface/` touches the filesystem or spawns processes. Two tiers never share a file, and a cycle is never safe. A new module goes in the directory of its tier; when a rule is in the way, split the module. The domain never imports `interface/`. Orchestration does I/O around a domain call; when the domain needs the world partway through, the domain module declares a port, the shape it needs, as a parameter with a do-nothing default, and orchestration passes in the adapter from `interface/`. The step port in `domain/step-port.mjs` is the example (README, Tier II). The client has the same three tiers, `client/*.mjs`, `client/domain/`, and `client/interface/`; it imports nothing of the server's but `domain/protocol.mjs`, the server never imports it, and its domain names no `document`, `window`, `fetch`, or timer. `client/main.mjs` is the wiring: a function that serves one part of the client goes in that part's module, and reaches the others through ports. README's Design, "The client", says what each module holds.

The README's "Contract with iterate-on-docs" table lists everything iterate-on-docs relies on, including vocabulary: every word the user sees (today, "directive"). If you find a mismatch, the Contract wins. A Contract change travels out of band: you, the agent here, search iterate-on-docs' `skills/` directory and `README.md` for the old value and update every match yourself, in their own commit there, along with the deploy. Don't rely on its file layout; it changes. deploy stays a plain copy. iterate-on-docs/CLAUDE.md states the same rule from its side. For a vocabulary change, that search is `grep -rn -i -E 'old-word' skills README.md`. The tool is html-revisor. The GitHub repo, this directory, and the iterate-on-docs folder all use that name. The CSS and DOM prefix on served pages is `hrv-`.

The domain word for an `<!-- @AI: ... -->` request is **directive**. Avoid note, comment, annotation ("HTML comment" still means the syntax).

A **scope** is any element you can click to leave a directive on: every block, link, image, and span, every `hr`, and an svg with every element inside it. Directives have a scope. Body, a table row, and a field have element IDs and are not scopes. An **editable scope** is a scope whose whole content edits as markdown: a block, link, image, span, or svg `<text>` label under 4 KB of HTML. Scopes nest. In the code, `scopeElements` and the client's `isScope` still mean editable scope (a yak renames them). `domain/scopes.mjs` holds the rules for what is an editable scope, and `domain/to-markdown.mjs` and `domain/from-markdown.mjs` the markdown both ways; SCOPES-DESIGN.html's Decided table holds the reasons. A new scope decision goes in that table, with links to the cases that show it. Write it as it stands now: no dates, no names, no "replaces" or "not X", no commit hashes. A decision is there to cut the context a reader needs; its history goes in the commit message.

## What the HTML files are

The files this tool serves are project-overview documents that Jess's agents generate. She controls them and the instructions for generating them. So:

- The tool may require things of these files, limit what they can contain, and reformat or rewrite them. Rewriting on disk is expected.
- When a file shape causes trouble, normalize it into a shape the tool handles. Don't try to support every HTML a browser would accept. Example: a page without `<html>`/`<head>`/`<body>` gets them added by the formatter.
- If a requirement can't be met by normalizing, add it to the agent instructions in `README.md`.
- No backwards compatibility with pages written under older rules. Don't plan for them, and don't make yaks for them.

## Editing files

Change files with the Edit and Write tools, not sed, perl, heredocs, or scripts. This repo names git in its code and prose, and the worktree guard refuses any Bash command holding the word, so the shell route costs a round trip. Edit also fails loud when its text isn't there, where a substitution that matches nothing says nothing. The exception is a rename across many files: `perl -pi -e`, with a grep after to confirm it landed.

## Notes that load when you need them

- `test/CLAUDE.md`: traps in the test suite and the client test tab. It loads when you read a file in `test/`.
- `domain/CLAUDE.md`: linkedom's traps, `data-hrv`, and regenerating SCOPES-DESIGN's examples. It loads when you read a file in `domain/`.
- Skill `edit-doc-pages`: editing or iterating on the doc pages, keeping IDs out of commits, deploying past them, driving Chrome, `client.css` in DESIGN.html.
- Skill `telemetry`: `spanTime()` on server spans, and checking traces in real Honeycomb.
- Jess's user skill `working-with-yaks`: yx's traps.

## Gotchas

- `vendor/` holds generated bundles: linkedom (480 KB), markdown-it (200 KB), the OTel API and the minified OTel SDK. Don't edit them, and leave `vendor/` out of searches. To read their source, `npm install` and look in `node_modules/`. After changing a version, run `npm run vendor`. The OTel SDK's source is in `@opentelemetry/sdk-trace`; `sdk-trace-base` 2.12 is a shim over it.
- GET normalizes the file in place. To try the server by hand, serve a temp copy of `test/fixtures`, not the directory itself. The Revert button only shows for a file with a commit behind it, so to try Revert, run `git init` in the temp directory and commit the page first.
- `./deploy` refuses when the checkout has uncommitted changes. A doc page holding element IDs counts; the `edit-doc-pages` skill says how to get past it.
- The client is ES modules under `client/`, with no build: on each GET the server joins them into the page's one inline script (`joinModules` in `domain/client-script.mjs`, whose comment says which forms of import and export it takes). A change to `client/` or `client.css` shows on reload. The server imports `domain/protocol.mjs` and the joiner at startup, so after a change to either, restart it. The text of the client's modules and of the protocol, comments and all, goes into every served page, so it holds no directive or reply written out as an HTML comment (an acceptance test looks for one). Client UI work and server work edit different files, but the save protocol spans both: a PUT change touches `domain/protocol.mjs` (its shape), `client/`, and `server.mjs` or `domain/revision.mjs` together.
- Picking yaks to run in parallel: in the client, the unit of collision is the module. Two that touch different modules can run side by side; two in the same one collide. A new port or page listener touches `client/main.mjs`, the wiring. Two that edit `README.md` (its Design section names every module) or move imports collide at rebase, so keep those that move code between domain modules apart. Two branches can each pass the architecture test and make an import cycle once both land, so run the full suite again after every rebase.

## Task tracking: use `yx`

This project tracks work with `yx`, a git-backed TODO CLI. Use the `working-with-yaks` skill for its commands and traps. Don't use TaskCreate/TaskUpdate for durable project work; those are session-scoped.

When starting a new piece of work in this repo, check `yx reset; yx list --ready` first before assuming what's next. When finishing a piece of work, mark the corresponding yak `done` rather than just leaving it.

### Create yaks liberally

Whenever you discover something that we should do, but right this instant is not the time to do it, add a yak!

Whenever the user mentions something additional to do, before you start investigating, add a yak!

When you hit trouble with the tool, add a yak, not a GitHub issue. `CONTRIBUTING.md` says what it holds.

When you want the human to do something, make me a yak! Start the name with 👩🏽‍🦱 so that I can tell it's a job for a human.

### Mountains

The work climbs three mountains: fidelity, ergonomics, performance. Tag a new yak with the one it climbs: `yx tag add <id> @mountain:fidelity`. A yak can carry two, or none (upkeep, publishing). Two more tags say how much Jess wants it: `@priority:low`, and `@maybe` for an idea she hasn't agreed to. Don't start a `@maybe` yak unless she asks for it. OVERVIEW.html's "Where it's headed" draws the mountains with a few example yaks on each trail; when one of those is done, swap in another open yak from the same mountain.
