# Cleanup candidates

Surveyed 2026-12-27. Items 1 to 4 (old branches, what deploy copies, test leaks, the step port) are done; the git log has them. Two are left. Delete this file, and its name in `deploy`, when both are done or declined.

**Recommendation:** give 5 its own session. 6 waits for 5.

## 5. The client is one big file

**What's there.** The client, `client/main.mjs`, was 3,477 lines in one script when surveyed. CLIENT-SPLIT.md is the plan for option a, under way. ASSESSMENT.html called it the largest strain at 1,474 lines, so it has more than doubled. The directive box, the docket, saving, live notices, rich edits, and the caret all share its variables. The next largest code file, `server.mjs`, is 675.

**Options.**
- **a. The full plan** in ASSESSMENT.html, recommendation 3: `client/` in three tiers, ES modules, and a `domain/protocol.mjs` shared with the server. It asks for a design pass first.
- **b. Start with the protocol module** (recommendation 4). The save protocol's shapes get one owner. It is smaller, and the full plan needs it anyway. *Recommended as the first step of a.*
- **c. Leave it.** Any two client yaks keep colliding, so they can't run in parallel.

## 6. Rename `isScope` and friends

**What's there.** In our vocabulary a scope is anything you can click, and an editable scope is one that edits as markdown. In the code, `scopeElements` and `isScope` still mean the editable kind. The yak "Rename code identifiers to match scope / editable scope" has the full table of names.

**Do.** Wait for 5. It touches `client/main.mjs` in many places, and doing it first means moving the same lines twice.

## Not worth doing

- **Trim `vendor/`.** 1.1 MB, and it is what lets the tool run with no install.
- **Refresh ASSESSMENT.html's numbers.** It is a dated record. A new assessment after 5 would say more.
