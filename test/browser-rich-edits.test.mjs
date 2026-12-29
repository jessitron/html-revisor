// The selection through a rich edit, in Chrome: ⌘B, ⌘I, and ⌘K put new content in the text, and
// the words you had selected stay selected, so the next key works on them. The tab
// (client-rich-edits.test.mjs) checks the HTML each edit makes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browserTest, withBrowser, open, idOf, clickId } from './browser-lib.mjs';

// Click the paragraph with this content, in edit mode, and select from one offset in its text to
// another. fn gets the page, now(), the paragraph's HTML with the selection between brackets, and
// select(from, to).
const withText = (html, fn) => withBrowser(async ({ page, s }) => {
  fs.writeFileSync(path.join(s.dir, 'rich.html'), `<!doctype html><html><head><title>t</title></head><body><p>${html}</p><p>Next</p></body></html>`);
  await open(page, s, 'rich.html');
  await clickId(page, await idOf(page, 'p'));
  const select = (from, to) => page.evaluate(([a, b]) => {
    const walker = document.createTreeWalker(document.querySelector('p'), NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let at = 0;
    for (let n = walker.nextNode(); n; at += n.data.length, n = walker.nextNode()) {
      if (a >= at && a <= at + n.data.length) range.setStart(n, a - at);
      if (b >= at && b <= at + n.data.length) { range.setEnd(n, b - at); break; }
    }
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, [from, to]);
  const now = () => page.evaluate(() => {
    const p = document.querySelector('p');
    const { startContainer, startOffset, endContainer, endOffset } = getSelection().getRangeAt(0);
    const show = (n) => [...n.childNodes].map((c) => {
      if (c.nodeType !== 3) return `<${c.localName}>${show(c)}</${c.localName}>`;
      let text = c.data;
      if (c === endContainer) text = text.slice(0, endOffset) + ']' + text.slice(endOffset);
      if (c === startContainer) text = text.slice(0, startOffset) + '[' + text.slice(startOffset);
      return text;
    }).join('');
    return show(p).replace(/\u00a0/g, ' ');
  });
  await fn({ page, now, select });
});

browserTest('⌘B, ⌘B, ⌘I on a selected word: each works on the word', () =>
  withText('one two three', async ({ page, now, select }) => {
    await select(4, 7);
    await page.keyboard.press('Meta+b');
    assert.equal(await now(), 'one <strong>[two]</strong> three');
    await page.keyboard.press('Meta+b');
    assert.equal(await now(), 'one [two] three');
    await page.keyboard.press('Meta+i');
    assert.equal(await now(), 'one <em>[two]</em> three');
    await page.keyboard.press('Meta+i');
    assert.equal(await now(), 'one [two] three');
  }));

browserTest('⌘B takes bold off a part, or off words in and out of italics; the words stay selected', () =>
  withText('a <strong>bold <em>words</em> here</strong> b', async ({ page, now, select }) => {
    await select(2, 6);
    await page.keyboard.press('Meta+b');
    assert.equal(await now(), 'a [bold]<strong> <em>words</em> here</strong> b');
    await select(5, 9);
    await page.keyboard.press('Meta+b');
    assert.equal((await now()).replace(/<[^>]*>/g, ''), 'a bol[d wo]rds here b');
  }));

browserTest('⌘B with the caret in bold takes it off, and the caret stays where it was', () =>
  withText('a <strong>bold</strong> b c', async ({ page, now, select }) => {
    await select(4, 4);
    await page.keyboard.press('Meta+b');
    assert.equal(await now(), 'a bo[]ld b c');
  }));

browserTest('⌘K with an empty address takes the link off, and its words stay selected', () =>
  withText('see <a href="b">the page</a> now', async ({ page, now, select }) => {
    await select(4, 12);
    await page.keyboard.press('Meta+k');
    await page.keyboard.press('Meta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    assert.equal(await now(), 'see [the page] now');
    await page.keyboard.press('Meta+k');
    await page.keyboard.type('c.html');
    await page.keyboard.press('Enter');
    assert.equal(await now(), 'see <a>[the page]</a> now');
  }));
