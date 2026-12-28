// A page's own text fields in Chrome: what the tab can't show, a page that goes away with the
// focus in the field, and the events Chrome fires, and doesn't, on the way.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browserTest, withBrowser, open, until } from './browser-lib.mjs';

const form = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'html-revisor-form-')), 'form.html');
fs.writeFileSync(form, '<html><head><title>t</title></head><body><h1>Questions</h1><form><textarea></textarea><input type="radio" name="when"></form></body></html>');
process.on('exit', () => fs.rmSync(path.dirname(form), { recursive: true, force: true }));
// A read can catch the file half written: no match then, and until asks again.
const why = (s) => /<textarea[^>]*>([^<]*)<\/textarea>/.exec(s.read('form.html'))?.[1] ?? null;

const away = {
  'goes to another page': (page) => page.goto('about:blank'),
  closes: (page) => page.close(),
};
for (const [how, go] of Object.entries(away)) {
  browserTest(`fields: the last text typed is in the file after the tab ${how} right away`, () =>
    withBrowser(async ({ page, s }) => {
      await open(page, s, 'form.html');
      await page.click('textarea');
      await page.keyboard.type('first');
      await page.click('input[type=radio]');
      await until(() => why(s) === 'first');
      await page.click('textarea');
      await page.keyboard.type(' and last');
      await go(page);
      await until(() => why(s)?.includes(' and last'));
    }, { extra: { 'form.html': form } }));
}

browserTest('fields: typing shows saving… in the docket, then saves with the focus still in the field', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'form.html');
    await page.click('textarea');
    await page.keyboard.type('hello');
    const msg = page.locator('.hrv-docket-msg');
    assert.equal(await msg.textContent(), 'saving…');
    assert.ok(await msg.isVisible());
    await until(() => why(s) === 'hello');
    await until(async () => !(await msg.isVisible()));
    assert.equal(await page.evaluate(() => document.activeElement.localName), 'textarea');
  }, { extra: { 'form.html': form } }));
