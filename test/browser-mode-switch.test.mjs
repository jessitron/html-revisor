// ⌘\ in Chrome: the mode switches from wherever focus is, and the open box stays on its
// element. What the tab can't see: real keys from inside text in place, the markdown field, and
// the box's field (they reach the tool in the capture phase), the caret, and what shows.
// Playwright sends keys straight to the page: a key the browser or the OS takes first passes
// here and fails in a person's Chrome (test/CLAUDE.md, "The browser files").
import assert from 'node:assert/strict';
import { browserTest, withBrowser, open, idOf, clickId, look, focused, painted, until } from './browser-lib.mjs';

const FIELD = 'textarea#hrv-in-page';
const BOX = '#hrv-layer .hrv-box:not(.hrv-tucked)';
const sel = (id) => `[data-hrv="${id}"]`;
const mode = (page) => page.evaluate(() => document.documentElement.getAttribute('data-hrv-mode'));
const editable = (page, id) => page.evaluate((s) => document.querySelector(s).getAttribute('contenteditable'), sel(id));
const tagShows = (page) => look(page, '#hrv-layer .hrv-editing').then((t) => !!t && t.visible);
// Where the caret is in the element: collapsed, and the text after it.
const caret = (page, id) => page.evaluate((q) => {
  const s = getSelection(), el = document.querySelector(q);
  if (!s.rangeCount) return null;
  const r = document.createRange();
  r.setStart(s.anchorNode, s.anchorOffset);
  r.setEnd(el, el.childNodes.length);
  return { collapsed: s.isCollapsed, after: r.toString() };
}, sel(id));

browserTest('⌘\\ from text in place: the text leaves place, the box shows beside it with focus in the directive, nothing moves', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html');
    const id = await idOf(page, 'p#long');
    const before = await look(page, sel(id));
    await clickId(page, id);
    await until(async () => (await editable(page, id)) === 'plaintext-only');
    await page.keyboard.type('Typed ');
    await page.keyboard.press('Meta+Backslash');
    assert.equal(await mode(page), 'directive');
    assert.equal(await editable(page, id), null, 'the text is not in place');
    await page.waitForSelector(BOX);
    const [box, el] = await look(page, [BOX, sel(id)]);
    assert.ok(box.visible && box.inViewport, 'the box shows');
    assert.ok(el.visible && el.inViewport, 'the paragraph in sight');
    assert.ok(Math.abs(el.rect.y - before.rect.y) <= 2, `the paragraph holds its place: ${before.rect.y} → ${el.rect.y}`);
    assert.equal(await focused(page), 'textarea.hrv-directive', 'focus in the directive');
    assert.equal(await tagShows(page), false, 'no editing tag in directive mode');
    await until(() => /Typed /.test(s.read('switching.html')), 3000);
    await page.keyboard.type('a directive');
    await page.keyboard.press('Meta+Backslash');
    assert.equal(await mode(page), 'edit', 'from the directive field');
    await until(async () => (await editable(page, id)) === 'plaintext-only');
    assert.equal(await focused(page), sel(id), 'the caret in the text');
    const c = await caret(page, id);
    assert.ok(c && c.collapsed && c.after === '', `the caret at the end: ${JSON.stringify(c)}`);
    assert.equal(await page.locator(BOX).count(), 0, 'the box tucked');
    assert.equal(await page.locator('#hrv-layer textarea.hrv-directive').inputValue(), 'a directive', 'the directive stays');
    assert.ok(await tagShows(page), 'the editing tag');
  }));

browserTest('⌘\\ from the markdown in the page: the section shows, painted, with the box on it; ⌘\\ again puts the markdown back', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html');
    const id = await idOf(page, 'section#story');
    const sectionBox = await page.locator(sel(id)).boundingBox();
    await page.mouse.click(sectionBox.x + 4, sectionBox.y + 4);
    await page.waitForSelector(FIELD);
    assert.equal(await focused(page), '#hrv-in-page');
    await page.keyboard.press('Meta+Backslash');
    assert.equal(await page.locator(FIELD).count(), 0, 'the markdown leaves the page');
    const [box, el] = await look(page, [BOX, sel(id)]);
    assert.ok(box.visible, 'the box shows');
    assert.ok(el.visible && await painted(page, el.rect), 'the section shows, painted');
    assert.equal(await focused(page), 'textarea.hrv-directive');
    assert.equal(await tagShows(page), false);
    await page.keyboard.press('Meta+/');
    assert.equal(await page.locator(FIELD).count(), 0, '⌘/ in directive mode does nothing');
    await page.keyboard.press('Meta+Backslash');
    await page.waitForSelector(FIELD);
    const f = await look(page, FIELD);
    assert.ok(f.visible && await painted(page, f.rect), 'the field shows, painted');
    assert.equal(await focused(page), '#hrv-in-page', 'focus in the field');
  }));

browserTest('directive mode: a click on a paragraph shows no tag and puts no text in place', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html', { mode: 'directive' });
    const id = await idOf(page, 'p#long');
    await clickId(page, id);
    await page.waitForSelector(BOX);
    assert.equal(await editable(page, id), null);
    assert.equal(await focused(page), 'textarea.hrv-directive');
    await page.waitForTimeout(50);   // the tag repositions on a frame
    assert.equal(await tagShows(page), false, 'no editing tag');
    assert.match(await look(page, '#hrv-layer .hrv-docket-main').then((d) => d.text), /directive mode⌘\\$/, 'the docket names the mode and the key');
  }));
