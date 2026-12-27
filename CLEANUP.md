# Cleanup candidates

Surveyed 2026-12-27 at `2e650c5`. A working list: delete this file when the last item is done or declined.

**Recommendation:** do 1 through 4 now, in that order. They are small and collide with nothing. Then give 5 its own session. 6 waits for 5.

## 1. Merged branches and leftover worktree directories

**What's there.** 12 local branches besides main, one stray remote branch, and two directories in `.claude/worktrees/` that `git worktree list` doesn't know about.

| What | Found | Do |
|---|---|---|
| 7 `away/*` branches, and `worktree-design-revert`, `-observability-doc`, `-reply-design`, `-telemetry-client` | No commits missing from main | Delete |
| `worktree-observability-revert` | 6 commits not in main by hash. Its one code change, `hrv.reverted` on a markdown save, is in main's `client.js`, and OBSERVABILITY.html and README describe it. The other 5 are iterations on OBSERVABILITY.html, which main has since moved past | Delete |
| `.claude/worktrees/reply-design/` (4 MB) | Every file outside `.yaks` matches a version in this repo's history | Delete |
| `.claude/worktrees/contenteditable-demo/` | Holds only a `.yaks` directory | Delete |
| `origin/claude/dreamy-allen-1d7k23` | 4 commits from a cloud session, adding one file, `TODO.md`: yaks waiting to move into `yx`. Much of it is built (text in place, the pencil, step up, markdown in the page). "Directives on a phrase" overlaps the open yak "A directive on selected words" | Compare it with `yx`, add what's missing, then delete the branch on GitHub |

**Risk.** Low. Local branches can come back from the reflog for a while. The two directories can't, and I haven't compared their `.yaks` copies with the live yaks. I would do that first.

## 2. Deploy copies pages the plugin doesn't use

**What's there.** `./deploy` copies this repo into iterate-on-docs, leaving out a `dev_only` list. The list names OVERVIEW, DESIGN, and CONCURRENCY. Pages written since then were never added, so the plugin carries seven doc pages and `research/`: about 430 KB of its 3.3 MB. Your yak: "check what deploy copies over, I bet it is too much". You were right.

**Options.**
- **a. Add the names to the list.** The next new page leaks again.
- **b. Leave out every top-level `*.html` and `research/` by pattern.** New pages stay home without anyone remembering. *Recommended.*

`test/` (1.2 MB) has to stay as things are: deploy runs the suite in the copy before it commits. The code reads none of these pages, though comments and the README point to some, and those pointers would lead nowhere in the copy, as OVERVIEW's do today.

## 3. Two test-suite leaks

**Leftover servers.** After one away round, two `server.mjs --replies` processes outlived their test run. One test in `test/acceptance.test.mjs` passes that flag, through `spawned()` in `test/acceptance-lib.mjs`, so the search starts there. None are running today.

**Two flaky client tests.** "Revert shows once a scope differs" and "the element under the open box is gone" failed once each in 2 of 5 full runs, and pass alone. The yak's guess is a wait on the file where it should wait on the tab's DOM.

**Why now.** Items 5 and 6 lean on this suite. A test that fails now and then makes a real break easy to dismiss.

## 4. One declaration of the step port

**What's there.** The step port is how domain code lets orchestration time its steps. `justRun`, its do-nothing default, is written three times: `domain/revision.mjs`, `domain/agent-change.mjs`, and `domain/served-page.mjs`. The first two pass a `note` function to the step; the third passes nothing. A step in `served-page.mjs` that calls `note` would throw whenever the default is in use.

**Do.** One small domain module holds the port, and all three import it. The yak lists two copies; `agent-change.mjs` is a third.

## 5. client.js is the big one

**What's there.** `client.js` is 3,477 lines in one script. ASSESSMENT.html called it the largest strain at 1,474 lines, so it has more than doubled. The directive box, the docket, saving, live notices, rich edits, and the caret all share its variables. The next largest code file, `server.mjs`, is 675.

**Options.**
- **a. The full plan** in ASSESSMENT.html, recommendation 3: `client/` in three tiers, ES modules, and a `domain/protocol.mjs` shared with the server. It asks for a design pass first.
- **b. Start with the protocol module** (recommendation 4). The save protocol's shapes get one owner. It is smaller, and the full plan needs it anyway. *Recommended as the first step of a.*
- **c. Leave it.** Any two client yaks keep colliding, so they can't run in parallel.

## 6. Rename `isScope` and friends

**What's there.** In our vocabulary a scope is anything you can click, and an editable scope is one that edits as markdown. In the code, `scopeElements` and `isScope` still mean the editable kind. The yak "Rename code identifiers to match scope / editable scope" has the full table of names.

**Do.** Wait for 5. It touches `client.js` in many places, and doing it first means moving the same lines twice.

## Not worth doing

- **Trim `vendor/`.** 1.1 MB, and it is what lets the tool run with no install.
- **Refresh ASSESSMENT.html's numbers.** It is a dated record. A new assessment after 5 would say more.
