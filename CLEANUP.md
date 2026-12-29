# Cleanup candidates

Surveyed 2026-12-27. Items 1 to 5 (old branches, what deploy copies, test leaks, the step port, the client in one file) are done; the git log has them. One is left. Delete this file, and its name in `deploy`, when it is done or declined.

**Recommendation:** do 6. Nothing blocks it.

## 6. Rename `isScope` and friends

**What's there.** In our vocabulary a scope is anything you can click, and an editable scope is one that edits as markdown. In the code, `scopeElements` and `isScope` still mean the editable kind. The yak "Rename code identifiers to match scope / editable scope" has the full table of names, and where each one is.

**Do.** It is unblocked. It touches several client modules and several domain modules, so run it with no other code yak beside it.

## Not worth doing

- **Trim `vendor/`.** 1.1 MB, and it is what lets the tool run with no install.
- **Refresh ASSESSMENT.html's numbers.** It is a dated record. A new assessment would say more.
