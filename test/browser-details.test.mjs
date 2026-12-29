// A <details> you opened or closed, in Chrome: it stays that way through a save, a catch-up, and a
// reload, and the file and the agent never hear of it. The tab has no toggling, and no reload.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { browserTest, withBrowser, open, until } from './browser-lib.mjs';

const PAGE = `<!doctype html><html><head><title>t</title></head><body>
  <h1>Notes</h1>
  <details class="shut"><summary>Why</summary><p>Because it is so.</p><textarea></textarea></details>
  <details class="wide" open><summary>How</summary><p>With care.</p><details class="inner"><summary>More</summary><p>Much care.</p></details></details>
</body></html>`;

async function openPage(page, s, name = 'details.html') {
  fs.writeFileSync(path.join(s.dir, name), PAGE);
  await open(page, s, name);
}
const states = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('body > details, .inner')].map((d) => [d.className, d.open])));
// A plain click on a summary is the tool's, so a reader's goes with Option.
const toggle = (page, name) => page.click(`.${name} > summary`, { modifiers: ['Alt'] });
const agentWrites = (s, from, to) => {
  const text = s.read('details.html'), next = text.replace(from, to);
  assert.notEqual(next, text, `the page holds ${from}`);
  fs.writeFileSync(path.join(s.dir, 'details.html'), next);
};
const TURNED = { shut: true, wide: false, inner: true };
async function turnAll(page) {
  await toggle(page, 'shut');
  await toggle(page, 'inner');
  await toggle(page, 'wide');
  assert.deepEqual(await states(page), TURNED);
}
const said = (page) => page.locator('.hrv-docket-msg').textContent();

browserTest('details: one you opened stays open as you edit it and close the box, and the file has no open', () =>
  withBrowser(async ({ page, s }) => {
    await openPage(page, s);
    await toggle(page, 'shut');
    const box = await page.locator('.shut').boundingBox();
    await page.mouse.click(box.x + box.width - 3, box.y + box.height - 3);   // on the details, on no child
    await page.waitForSelector('textarea#hrv-in-page');
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.type('\n\nAnd so on.');
    await until(() => s.read('details.html').includes('And so on.'));
    await page.keyboard.press('Escape');
    await until(() => page.locator('.shut p', { hasText: 'And so on.' }).isVisible());
    assert.equal((await states(page)).shut, true);
    assert.doesNotMatch(s.read('details.html'), /class="shut"[^>]* open/);
  }));

browserTest('details: what you opened and closed stays so when the agent changes the words in it, and the field you are in keeps the focus', () =>
  withBrowser(async ({ page, s }) => {
    await openPage(page, s);
    await turnAll(page);
    await page.click('textarea');
    const before = s.read('details.html');
    fs.writeFileSync(path.join(s.dir, 'details.html'), before.replace('</summary>', '</summary>Well.').replace('How', 'How so').replace('More', 'More of it'));
    await until(async () => (await page.locator('.shut').textContent()).includes('Well.'));
    await until(async () => (await page.locator('.inner > summary').textContent()) === 'More of it');
    assert.deepEqual(await states(page), TURNED);
    assert.equal(await page.evaluate(() => document.activeElement.localName), 'textarea');
    assert.equal(await said(page), '');
  }));

browserTest('details: what you opened and closed stays so after a reload, on its own page alone', () =>
  withBrowser(async ({ page, s }) => {
    await openPage(page, s);
    await turnAll(page);
    const file = s.read('details.html');
    await page.reload();
    await page.waitForSelector('#hrv-layer .hrv-docket');
    assert.deepEqual(await states(page), TURNED);
    await toggle(page, 'shut');
    await page.reload();
    await page.waitForSelector('#hrv-layer .hrv-docket');
    assert.deepEqual(await states(page), { ...TURNED, shut: false }, 'the last way you left it');
    assert.equal(s.read('details.html'), file, 'the file never hears of it');
    await openPage(page, s, 'other.html');
    assert.deepEqual(await states(page), { shut: false, wide: true, inner: false });
  }));

browserTest('details: one you never touched follows the file, and one you touched doesn\'t', () =>
  withBrowser(async ({ page, s }) => {
    await openPage(page, s);
    await toggle(page, 'wide');
    agentWrites(s, 'class="shut"', 'class="shut" open');
    await until(async () => (await states(page)).shut);
    agentWrites(s, 'class="shut" open', 'class="shut"');
    await until(async () => !(await states(page)).shut);
    agentWrites(s, /(class="wide")[^>]*>\s*<summary([^>]*)>How/, '$1><summary$2>How now');
    await until(async () => (await page.locator('.wide > summary').textContent()) === 'How now');
    agentWrites(s, 'class="wide"', 'class="wide" open');
    agentWrites(s, 'How now', 'How again');
    await until(async () => (await page.locator('.wide > summary').textContent()) === 'How again');
    assert.equal((await states(page)).wide, false);
    await page.reload();
    await page.waitForSelector('#hrv-layer .hrv-docket');
    assert.deepEqual(await states(page), { shut: false, wide: false, inner: false });
  }));

browserTest('details: opening one is no change: a save in it after that lands, and nothing is sent for it', () =>
  withBrowser(async ({ page, s }) => {
    const puts = [];
    page.on('request', (r) => { if (r.method() !== 'GET') puts.push(r.postData()); });
    await openPage(page, s);
    await turnAll(page);
    await page.waitForTimeout(600);
    assert.deepEqual(puts, []);
    await page.click('.shut p');
    await page.keyboard.press('Meta+ArrowRight');
    await page.keyboard.type(' Really.');
    await until(() => s.read('details.html').includes('so. Really.'));
    await page.keyboard.press('Escape');
    assert.equal(await said(page), '');
    assert.ok(puts.every((body) => !/open/.test(body)), puts.join('\n'));
    assert.equal((await states(page)).shut, true);
  }));
