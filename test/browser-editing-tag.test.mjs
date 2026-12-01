// The editing tag in Chrome: what it says, and that a person can read it.
import assert from 'node:assert/strict';
import { browserTest, withBrowser, open, idOf, clickId, look } from './browser-lib.mjs';

browserTest('a text scope open in edit mode wears a tag: Text, and ⌘/ markdown on one line, unclipped', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'switching.html');
    const id = await idOf(page, 'section#story p');
    await clickId(page, id);
    await page.waitForSelector(`#hrv-layer .hrv-editing[data-for="${id}"]:not([hidden])`);
    const [tag, mode, key] = await look(page,
      ['#hrv-layer .hrv-editing', '#hrv-layer .hrv-editing-mode', '#hrv-layer .hrv-editing .hrv-switch']);
    assert.ok(tag.visible && tag.inViewport, 'the tag shows');
    assert.equal(mode.text, 'Text');
    assert.equal(key.text, '⌘/ markdown');
    for (const [name, part] of [['mode', mode], ['key', key]]) {
      assert.ok(part.visible, `${name} shows`);
      assert.equal(part.lines, 1, `${name} sits on one line: ${JSON.stringify(part.rect)}`);
      assert.ok(part.fits, `${name}'s text fits its box`);
      assert.ok(part.rect.x >= tag.rect.x && part.rect.right <= tag.rect.right + 0.5 &&
        part.rect.y >= tag.rect.y - 0.5 && part.rect.bottom <= tag.rect.bottom + 0.5, `${name} sits inside the tag, unclipped: ${JSON.stringify([part.rect, tag.rect])}`);
    }
  }));
