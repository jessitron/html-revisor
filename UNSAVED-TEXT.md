# When your text can't be saved

Three decisions for Jess. Four yaks wait on them. Each question stands alone, so you can answer them in any order; write your answer under **Answer**.

Delete this file, and its name in `deploy`, when the yaks are done. The decisions then live in the README and the code.

**Recommendation:** 1a, 2a, 3a. Together they make one rule: *text you typed is in the file, or it is on your screen marked "not saved".*

## 1. The agent changed the same words you were editing. What do you see?

**Background.** Each save says which version of the element you started from. If the agent changed that element since, the server refuses the save, so your edit can't wipe out the agent's.

While your box is open this works: the docket says your edit didn't save, and your text stays in the field for you to copy. Once the box is closed there is no field. Today one of two things happens:

- The tab catches up with the agent's change just before your save goes out. Your save then lands on top of the agent's words, and nobody is told. This is reproduced (yak `7qyk`).
- The save is refused. The docket says "not saved … Reload to see the page as it is now", and reloading loses your text. You reported a lost edit from an out-of-date tab with no warning at all on 2026-11-10 (yak `7d9q`). That one is not reproduced, and may be the first case.

**Options.**
- **a. Refuse the save, and keep your text.** *Recommended.* The page shows the agent's version, with a "not saved" mark on the element. Click the mark, and the box opens with your text beside the agent's. You choose: use yours, or drop it.
- **b. Merge the two.** Keep the words each of you put in. There is code for this now, for two edits of your own made close together. Between you and an agent it can make a sentence that neither of you wrote.
- **c. Yours wins, and the docket says so.** The simplest. The agent's words are gone from the page, and you have to notice and ask for them again.

**Answer:**

## 2. The server is down and you typed. What do you see, and where is your text?

**Background.** When a save gets no answer, the docket says "save failed: …". The change waits in the tab, and goes out with your next edit after the server is back. Nothing tries again by itself. If you close or reload the tab first, your text is gone, because it lives only in the tab's memory. This is your "urgent" yak (`x7bn`), which has no notes yet.

**Options.**
- **a. Say so, keep it, and retry.** *Recommended.* The docket says "server is down: 3 edits not saved" for as long as that is true. The tab keeps the unsaved text in the browser's own storage, so it survives a reload or a crash. When the server answers again, the edits go out by themselves and the docket says so. An edit the agent has overtaken meanwhile goes to question 1.
- **b. Say so and retry, but keep nothing.** Closing the tab asks "Leave site? Changes may not be saved". Less to build, but a crash still loses your text.
- **c. Lock the page while the server is down.** You can't type what can't be saved. You also can't finish your sentence.

**A cost of a:** text from your pages sits in the browser's storage until it is saved. It would be removed as soon as the save lands.

**Answer:**

## 3. You click outside the directive box in the middle of a sentence. What happens?

**Background.** A click outside closes the box, and closing is what tells the agent "this directive is ready". So a stray click sends half a sentence, and the agent starts on it. Two of your directives in try-me.html were cut off on 2026-10-12, one ending "there's a reason the". A stray click is the likely cause, not a proven one (yak `wx09`).

**Options.**
- **a. A click outside puts the box aside, and doesn't send.** *Recommended.* If you typed in the box, the click closes it and keeps your text as a draft: the element's marker shows it as unfinished, and the agent isn't told. Clicking the marker brings the box back with the caret where it was. Escape, ⌘↵ and the box's close button send, as now. If you typed nothing, a click outside closes the box as it does today.
- **b. A click outside does nothing while there is text you typed.** The box stays until you press Escape or ⌘↵. Nothing is ever sent by accident, but clicking from one element to the next takes an extra key each time.
- **c. Leave it, and give the agent a few seconds' delay.** The box closes, and the agent hears a little later, so you can reopen it in time. You have to notice within those seconds.

**A cost of a:** you could forget a draft. The docket would count drafts beside directives, and an agent reading the file has to be told to leave them alone. That last part is a new marker in the file, so it changes what iterate-on-docs tells agents.

**Answer:**
