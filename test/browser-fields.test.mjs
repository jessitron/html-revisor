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

// The page's own scripts may hold the field too, so it stays the same node.
browserTest('fields: the agent changes the field\'s placeholder and the words around it as you type: the focus, the caret, and each key stay', () =>
  withBrowser(async ({ page, s }) => {
    await open(page, s, 'form.html');
    await page.click('textarea');
    await page.keyboard.type('one three');
    await page.evaluate(() => { window.field = document.querySelector('textarea'); });
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    fs.writeFileSync(path.join(s.dir, 'form.html'), s.read('form.html').replace('<textarea', '<textarea placeholder="because…" rows="7"').replace(/(<form[^>]*>)/, '$1Why?'));
    let typed = '';
    await until(async () => {   // on through the catch-up, which waits for a pause
      await page.keyboard.type('x');
      typed += 'x';
      await page.waitForTimeout(430);
      return page.locator('textarea[placeholder="because…"][rows="7"]').count();
    });
    await page.keyboard.type(' two');
    const field = () => page.evaluate(() => {
      const { field } = window;
      return [field === document.querySelector('textarea'), document.activeElement === field, field.value, field.selectionStart];
    });
    const text = `one ${typed} twothree`;
    assert.deepEqual(await field(), [true, true, text, text.length - 5]);
    await until(() => why(s) === text);
    assert.match(s.read('form.html'), /placeholder="because…"/);
    await until(async () => !(await page.locator('.hrv-docket-msg').isVisible()));
    assert.deepEqual(await field(), [true, true, text, text.length - 5], 'and as the save answers');
  }, { extra: { 'form.html': form } }));

browserTest('fields: the agent ticks a box, picks an option, and writes in a field you typed in before: the page shows each', () =>
  withBrowser(async ({ page, s }) => {
    fs.writeFileSync(path.join(s.dir, 'kinds.html'), '<html><head><title>t</title></head><body><input type="checkbox"><select><option>a</option><option>b</option></select><input name="n"><textarea></textarea></body></html>');
    await open(page, s, 'kinds.html');
    await page.check('input[type=checkbox]');
    await page.selectOption('select', 'b');
    await page.fill('input[name=n]', 'one');
    await page.fill('textarea', 'long');
    await page.locator('textarea').blur();
    await until(() => /<input[^>]*checked/.test(s.read('kinds.html')) && /long<\/textarea>/.test(s.read('kinds.html')) && /value="one"/.test(s.read('kinds.html')));
    await until(async () => !(await page.locator('.hrv-docket-msg').isVisible()));
    fs.writeFileSync(path.join(s.dir, 'kinds.html'), s.read('kinds.html').replace(/ checked(="")?/, '').replace(/ selected(="")?/, '')
      .replace(/(<option[^>]*)>a</, '$1 selected>a<').replace('value="one"', 'value="two"').replace('>long<', '>longer<'));
    await until(async () => (await page.locator('textarea').inputValue()) === 'longer');
    assert.deepEqual([await page.isChecked('input[type=checkbox]'), await page.locator('select').inputValue(), await page.locator('input[name=n]').inputValue()], [false, 'a', 'two']);
  }, { extra: { 'form.html': form } }));

// The last save's request outlives the page, and so do the spans' beacons: the browser caps the two
// together, so the save goes first. The tab, with no capture phase, can't show the order. The
// event is made up, sent where the browser sends it; Chrome without a window never hides a page.
browserTest('fields: as the page is hidden, the last text goes out ahead of the spans', () =>
  withBrowser(async ({ page, s }) => {
    await page.addInitScript(() => {
      window.went = [];
      const { fetch } = window;
      window.fetch = (url, options) => {
        if (options?.method === 'PUT') window.went.push(options.keepalive ? 'save, outliving the page' : 'save');
        return fetch(url, options);
      };
      const { sendBeacon } = Navigator.prototype;
      Navigator.prototype.sendBeacon = function (...args) { window.went.push('spans'); return sendBeacon.apply(this, args); };
    });
    await open(page, s, 'form.html');
    await page.click('textarea');
    await page.keyboard.type('first');
    await until(() => why(s) === 'first');
    await until(async () => !(await page.locator('.hrv-docket-msg').isVisible()));   // answered, so its spans wait to go
    await page.keyboard.type(' and last');
    assert.deepEqual(await page.evaluate(() => {
      window.went = [];
      Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      return window.went;
    }), ['save, outliving the page', 'spans']);
    await until(() => why(s) === 'first and last');
  }, { extra: { 'form.html': form }, telemetry: true }));

// pagehide fires on the window itself, where Chrome runs listeners in the order they registered,
// capture or not: only a real navigation shows what goes first. The spans here are big, and so is
// the save, so the browser refuses whichever comes second. The page's 2 s timers never fire, so
// the spans wait for the page to go, and at the end neither does the 400 ms pause before a save.
// What went is told by the page after it, of the same origin.
const big = path.join(path.dirname(form), 'big.html');
fs.writeFileSync(big, `<html><head><title>t</title></head><body><p>${'words '.repeat(7500)}</p><form><textarea></textarea></form></body></html>`);
browserTest('fields: as the page goes elsewhere, the last text goes out ahead of a big batch of spans, and is in the file', () =>
  withBrowser(async ({ page, s }) => {
    await page.addInitScript(() => {
      const { setTimeout, fetch } = window;
      window.setTimeout = (f, ms, ...args) => setTimeout(f, ms === 2000 || (ms === 400 && window.going) ? 1e6 : ms, ...args);
      window.addEventListener('pagehide', () => localStorage.setItem('went', ''));   // the first to hear it
      const went = (what) => localStorage.setItem('went', (localStorage.getItem('went') ?? '') + what + '\n');
      window.fetch = (url, options) => {
        if (options?.method === 'PUT') went(options.keepalive ? 'save, outliving the page' : 'save');
        return fetch(url, options);
      };
      const { sendBeacon } = Navigator.prototype;
      Navigator.prototype.sendBeacon = function (url, blob) { went(blob.size > 40000 ? 'many spans' : 'spans'); return sendBeacon.call(this, url, blob); };
    });
    const typed = () => /<textarea[^>]*>([^<]*)<\/textarea>/.exec(s.read('big.html'))?.[1] ?? '';
    const answered = () => until(async () => !(await page.locator('.hrv-docket-msg').isVisible()));
    await open(page, s, 'big.html', { mode: 'directive' });
    await page.fill('textarea', 'x'.repeat(25000));
    await until(() => typed().length === 25000);
    await answered();
    await page.evaluate(() => document.activeElement.blur());
    await page.click('p', { position: { x: 20, y: 10 } });
    await page.keyboard.type('shorter');
    await until(async () => (await page.locator('.hrv-box .hrv-hint').textContent()) === 'saved');
    await page.evaluate(() => {
      window.going = true;
      const field = document.querySelector('textarea');
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    });
    await page.keyboard.type(' and last');
    await page.goto(`${s.base}/page.html`);
    const went = await page.evaluate(() => localStorage.getItem('went').trim().split('\n'));
    assert.deepEqual(went, ['save, outliving the page', 'many spans']);
    await until(() => typed().endsWith(' and last'));
  }, { extra: { 'big.html': big }, telemetry: true }));

// ---- the agent changes what holds the field you are typing in ----
// The next key goes in the field, at the caret, and the field's change event still comes as you
// leave it. The change event is what ends the typing.

const held = path.join(path.dirname(form), 'held.html');
fs.writeFileSync(held, `<html><head><title>t</title></head><body><section><h1>Questions</h1><form><label>Why? <textarea></textarea></label></form><p>Edit me here</p>
<table><tbody><tr><td>Cell one</td><td>Cell two</td></tr></tbody></table></section></body></html>`);

const around = {
  'an attribute on the form': [/<form/, '<form class="x"'],
  'an attribute on the form and on the section around it': [/<section([^]*)<form/, '<section class="y"$1<form class="x"'],
  'a new parent for the form': [/(<form[^]*<\/form>)/, '<div class="x">$1</div>'],
  'words before the form\'s label': [/<label/, 'Say: <span class="x">it</span> <label'],
  'the place of the form': [/(<form[^]*<\/form>)([^]*)(<\/section>)/, '$2<p class="x">Last:</p>$1$3'],
};
const changeAround = async (page, s, [was, now]) => {
  const before = s.read('held.html');
  const after = before.replace(was, now);
  assert.notEqual(after, before);
  fs.writeFileSync(path.join(s.dir, 'held.html'), after);
  await until(() => page.locator('.x').count());
};

for (const [what, change] of Object.entries(around)) {
  browserTest(`the agent changes ${what} as you type in a field: the focus and the caret stay`, () =>
    withBrowser(async ({ page, s }) => {
      await open(page, s, 'held.html');
      await page.click('textarea');
      await page.keyboard.type('one three');
      const said = () => /<textarea[^>]*>([^<]*)</.exec(s.read('held.html'))?.[1];
      await until(() => said() === 'one three');
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
      await page.evaluate(() => {
        window.field = document.querySelector('textarea');
        window.changed = 0;
        document.addEventListener('change', () => { window.changed++; });
      });
      await changeAround(page, s, change);
      await page.keyboard.type('two ');
      assert.deepEqual(await page.evaluate(() => {
        const { field } = window;
        return [field === document.querySelector('textarea'), document.activeElement === field, field.value, field.selectionStart];
      }), [true, true, 'one two three', 8]);
      await until(() => said() === 'one two three');
      await page.evaluate(() => document.activeElement.blur());
      assert.equal(await page.evaluate(() => window.changed), 1);
    }, { extra: { 'held.html': held } }));
}

for (const [where, selector, attribute] of [['a paragraph', 'p', 'section'], ['a cell', 'td', 'table']]) {
  for (const how of ['text in place', 'markdown in the page']) {
    browserTest(`the agent changes an attribute around ${where} whose ${how} you edit: the focus and the caret stay`, () =>
      withBrowser(async ({ page, s }) => {
        await open(page, s, 'held.html');
        await page.click(selector);
        if (how !== 'text in place') await page.keyboard.press('Meta+/');
        await page.keyboard.press('Meta+ArrowRight');
        await page.keyboard.press('ArrowLeft');
        await changeAround(page, s, [`<${attribute}`, `<${attribute} class="x"`]);
        await page.keyboard.type('!?');
        const text = selector === 'p' ? 'Edit me her!?e' : 'Cell on!?e';
        await until(() => s.read('held.html').includes(text));
      }, { extra: { 'held.html': held } }));
  }
}
