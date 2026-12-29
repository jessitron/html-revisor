// The markdown in the page as saves answer, in Chrome: the field stays shown, painted, and
// focused while the answers replace the element it stands in for. A file of its own beside
// browser-in-page-paths.test.mjs: these wait on real saves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browserTest, withBrowser, open, idOf, clickId, look, focused, painted, until } from './browser-lib.mjs';

const FIELD = 'textarea#hrv-in-page';
const sel = (id) => `[data-hrv="${id}"]`;
const SECTION = 'section#story';

async function fieldShows(page, id, starts) {
  await until(() => page.locator(FIELD).count(), 2000).catch(() => {});
  const [f, el] = await look(page, [FIELD, sel(id)]);
  assert.ok(f, 'the markdown field is in the page');
  assert.ok(f.visible && f.inViewport, `the field shows: ${JSON.stringify(f.rect)}`);
  assert.ok(f.rect.height >= 20, `the field has height: ${f.rect.height}`);
  assert.ok(f.value.startsWith(starts), `the field holds the markdown: ${JSON.stringify(f.value.slice(0, 60))}`);
  assert.equal(el.visible, false, 'the element hides');
  assert.ok(await painted(page, f.rect), 'the field is painted, not blank');
  assert.equal(await focused(page), '#hrv-in-page', 'focus is in the field');
  return f;
}

// Where the heading after the section sits: the page below moves only as the field grows.
const below = (page) => look(page, 'section.part:nth-of-type(2) h2');

// Click inside the section's padding, on no child.
async function clickSection(page, id) {
  const box = await page.locator(sel(id)).boundingBox();
  await page.mouse.click(box.x + 4, box.y + 4);
}

browserTest('edit mode: type in a paragraph, ⌘/ at once: the field shows what you typed, and stays as the save answers', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html');
    const id = await idOf(page, `${SECTION} p`);
    await clickId(page, id);
    await page.keyboard.press('Meta+ArrowRight');   // End scrolls the page on a Mac
    await page.keyboard.type(' Typed');
    await page.keyboard.press('Meta+/');
    await fieldShows(page, id, 'Its first paragraph');
    await until(() => s.read('switching.html').includes('in it. Typed</p>'), 4000);
    await page.waitForTimeout(300);   // the answer lands in the page
    const f = await fieldShows(page, id, 'Its first paragraph');
    assert.match(f.value, /Typed$/);
  }));

browserTest('edit mode: type in the section\'s markdown: each save\'s answer leaves the field shown and focused', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html');
    const id = await idOf(page, SECTION);
    await clickSection(page, id);
    await fieldShows(page, id, '## A section');
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.type(' More.');
    await until(() => s.read('switching.html').includes('More.'), 4000);
    await page.waitForTimeout(300);
    await page.keyboard.type(' Again.');
    await until(() => s.read('switching.html').includes('Again.'), 4000);
    await page.waitForTimeout(300);
    await fieldShows(page, id, '## A section');
  }));

// ---- ⌘/ on the keystroke ----
// The field comes in with the markdown from before the last edit of the text, and takes the edit
// when its save answers. What you type in the field meanwhile stays, where you typed it.

const TWO = '<!doctype html><html><head><title>t</title></head><body><p>First words here.</p><p>Second</p></body></html>';

// A page with one paragraph to edit. slow: each PUT's answer waits this long, in ms.
async function openTwo(page, s, slow = 0) {
  fs.writeFileSync(path.join(s.dir, 'two.html'), TWO);
  if (slow) await page.route('**/two.html', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, slow));
    await route.fulfill({ response });
  });
  await open(page, s, 'two.html');
  const id = await idOf(page, 'p');
  await clickId(page, id);
  await page.keyboard.press('Meta+ArrowRight');
  return id;
}
const paragraphs = (s) => s.read('two.html').replace(/^[^]*<body[^>]*>|<\/body>[^]*$/g, '').replace(/ data-hrv="\d+"/g, '').replace(/\s+/g, ' ').trim();
const saysField = (page) => page.locator(FIELD).evaluate((f) => [f.value, f.selectionStart, f.selectionEnd]);
// The file comes to hold this, and still does once a later save would have landed.
async function comesTo(page, s, body) {
  await until(() => paragraphs(s) === body, 5000).catch(() => {});
  await page.waitForTimeout(500);
  assert.equal(paragraphs(s), body);
}

for (const slow of [0, 300]) {
  browserTest(`type, ⌘/, and type on at once: both are in the file${slow ? ', when saves are slow' : ''}`, () =>
    withBrowser(async ({ page, s }) => {
      await openTwo(page, s, slow);
      await page.keyboard.type(' In text');
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' and **in** markdown');
      const [seen] = await saysField(page);
      assert.match(seen, /and \*\*in\*\* markdown/, 'each key shows as you type it');
      await comesTo(page, s, '<p>First words here. In text and <strong>in</strong> markdown</p> <p>Second</p>');
      const text = 'First words here. In text and **in** markdown';
      assert.deepEqual(await saysField(page), [text, text.length, text.length]);
      assert.equal(await focused(page), '#hrv-in-page');
    }));
}

browserTest('Return, a line, a save on its way, another line, then ⌘/ and typing at once: every line is in the file', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 300);
    await page.keyboard.press('Enter');
    await page.keyboard.type('line two');
    await page.waitForTimeout(500);   // its save is on its way
    await page.keyboard.press('Enter');
    await page.keyboard.type('line three');
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' ends', { delay: 60 });
    await comesTo(page, s, '<div> <p>First words here.</p> <p>line two</p> <p>line three ends</p> </div> <p>Second</p>');
  }));

browserTest('the caret in the middle of what you typed: ⌘/ and typing at once goes there', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 300);
    await page.keyboard.type(' black cat');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' and white', { delay: 60 });
    await comesTo(page, s, '<p>First words here. black and white cat</p> <p>Second</p>');
  }));

browserTest('⌘/, typing at once, then Escape before the save answers: both edits are in the file', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 300);
    await page.keyboard.type(' In text');
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' in markdown');
    await page.keyboard.press('Escape');
    await comesTo(page, s, '<p>First words here. In text in markdown</p> <p>Second</p>');
  }));

browserTest('⌘/, then an edit elsewhere in the field at once: both edits are in the file', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 300);
    await page.keyboard.type(' In text');
    await page.keyboard.press('Meta+/');
    await page.keyboard.press('Meta+ArrowUp');
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await page.keyboard.type('Opening');
    await comesTo(page, s, '<p>Opening words here. In text</p> <p>Second</p>');
    assert.deepEqual((await saysField(page)).slice(1), [7, 7], 'the caret stays after what you typed');
  }));

// ---- back to the text on the keystroke ----
// The text is the element the last answer made, so while markdown is on its way the field stays,
// and what you type goes in it. The text takes its place when the save answers.

// The paragraph, its text in place, holds the focus and says this, the caret this far in.
async function textHas(page, id, says, at = says.length) {
  const now = () => page.evaluate((id) => {
    const el = document.querySelector(`[data-hrv="${id}"]`), sel = getSelection(), r = document.createRange();
    if (document.activeElement !== el) return [document.activeElement.id || document.activeElement.localName];
    r.setStart(el, 0);
    r.setEnd(sel.focusNode, sel.focusOffset);
    return [el.getAttribute('contenteditable'), el.textContent, r.toString().length];
  }, id);
  await until(async () => (await now())[1] === says).catch(() => {});
  assert.deepEqual(await now(), ['plaintext-only', says, at]);
}

for (const slow of [0, 300]) {
  const when = slow ? ', when saves are slow' : '';
  browserTest(`type markdown, ⌘/, and type on at once: both are in the file, and the text comes in place${when}`, () =>
    withBrowser(async ({ page, s }) => {
      const id = await openTwo(page, s, slow);
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' **bold** and');
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' typed');
      await comesTo(page, s, '<p>First words here. <strong>bold</strong> and typed</p> <p>Second</p>');
      await textHas(page, id, 'First words here. bold and typed');
      await page.keyboard.type(' and on');
      await comesTo(page, s, '<p>First words here. <strong>bold</strong> and typed and on</p> <p>Second</p>');
    }));

  browserTest(`type markdown, ⌘/, and type on at a person's speed: every word and space is in the file${when}`, () =>
    withBrowser(async ({ page, s }) => {
      const id = await openTwo(page, s, slow);
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' **bold** and');
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' a b c and then more', { delay: 45 });
      await comesTo(page, s, '<p>First words here. <strong>bold</strong> and a b c and then more</p> <p>Second</p>');
      await textHas(page, id, 'First words here. bold and a b c and then more');
    }));

  browserTest(`type markdown in the middle, ⌘/, and type on at once: it goes in after what you typed${when}`, () =>
    withBrowser(async ({ page, s }) => {
      const id = await openTwo(page, s, slow);
      await page.keyboard.press('Meta+/');
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
      await page.keyboard.type(' *odd* or');
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' old');
      await comesTo(page, s, '<p>First words <em>odd</em> or old here.</p> <p>Second</p>');
      await textHas(page, id, 'First words odd or old here.', 'First words odd or old'.length);
    }));

  browserTest(`type markdown, ⌘\\ twice, and type on at once: both are in the file${when}`, () =>
    withBrowser(async ({ page, s }) => {
      const id = await openTwo(page, s, slow);
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' **bold** and');
      await page.keyboard.press('Meta+Backslash');
      await page.keyboard.press('Meta+Backslash');
      await page.keyboard.type(' typed');
      await comesTo(page, s, '<p>First words here. <strong>bold</strong> and typed</p> <p>Second</p>');
      await textHas(page, id, 'First words here. bold and typed');
    }));

  browserTest(`type markdown, Escape, click the paragraph again, and type at once: both are in the file${when}`, () =>
    withBrowser(async ({ page, s }) => {
      const id = await openTwo(page, s, slow);
      const { x, y } = await page.locator(sel(id)).boundingBox();   // the answer may put in a new paragraph as you click
      await page.keyboard.press('Meta+/');
      await page.keyboard.type(' **bold** and');
      await page.keyboard.press('Escape');
      await page.mouse.click(x + 40, y + 10);
      await page.keyboard.press('Meta+ArrowRight');
      await page.keyboard.type(' typed');
      await comesTo(page, s, '<p>First words here. <strong>bold</strong> and typed</p> <p>Second</p>');
      await textHas(page, id, 'First words here. bold and typed');
    }));
}

browserTest('type markdown, then ⌘/ twice before the save answers: you stay in the markdown', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 300);
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' **bold** and');
    await page.keyboard.press('Meta+/');
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' *typed*');
    await comesTo(page, s, '<p>First words here. <strong>bold</strong> and <em>typed</em></p> <p>Second</p>');
    assert.equal(await focused(page), '#hrv-in-page');
  }));

browserTest('⌘/, then composing at once: the composition goes on as the save answers', () =>
  withBrowser(async ({ page, s }) => {
    await openTwo(page, s, 200);
    const ime = await page.context().newCDPSession(page);
    const compose = (text) => ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await page.keyboard.type(' In text');
    await page.keyboard.press('Meta+/');
    await page.keyboard.type(' ');
    await compose('に');
    await page.waitForTimeout(700);   // the text's save has answered, and the markdown's has gone out
    await compose('にほ');
    await ime.send('Input.insertText', { text: '日本' });
    await comesTo(page, s, '<p>First words here. In text 日本</p> <p>Second</p>');
    assert.equal((await saysField(page))[0], 'First words here. In text 日本');
  }));
