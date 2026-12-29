// The page's own text fields in the tab (client-lib.mjs): typing saves, leaving saves what's
// left, and the agent hears once, when you finish. Ticks and picks are in client.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until } from './client-lib.mjs';

const FORM = `<html><head><title>t</title></head><body>
  <h1>Questions</h1>
  <form><input name="store" value="Kroger"><textarea name="why"></textarea>
  <input type="radio" name="when" value="am"><input type="radio" name="when" value="pm"></form>
</body></html>`;

// A read can catch the file half written: no match then, and until asks again.
const why = (s) => /<textarea[^>]*>([^<]*)<\/textarea>/.exec(s.read('form.html'))?.[1] ?? null;
const heard = (s) => s.announcements().map((a) => [a.field.before, a.field.after]);
const fire = (tab, target, type) => target.dispatchEvent(new tab.window.Event(type, { bubbles: target !== tab.window }));

// The page on its way out, or behind another: what the browser fires on the window and document.
const leave = {
  'window blur': (tab) => fire(tab, tab.window, 'blur'),
  hidden(tab) {
    Object.defineProperty(tab.document, 'visibilityState', { configurable: true, value: 'hidden' });
    fire(tab, tab.document, 'visibilitychange');
  },
  pagehide: (tab) => fire(tab, tab.window, 'pagehide'),
};

// A tab on the form, its PUTs recorded: {body, options}. hold() keeps answers from the tab until
// the function it gives is called.
async function formTab(s) {
  s.write('form.html', FORM);
  const tab = await openTab(s, 'form.html');
  const { fetch } = tab.context;
  let gate = null;
  tab.puts = [];
  tab.context.fetch = async (url, options) => {
    if (options?.method !== 'PUT') return fetch(url, options);
    tab.puts.push({ body: JSON.parse(options.body), options });
    const waitFor = gate;
    const res = await fetch(url, options);
    await waitFor;
    return res;
  };
  tab.hold = () => { let open; gate = new Promise((r) => { open = r; }); return () => { gate = null; open(); }; };
  tab.why = tab.el('textarea');
  return tab;
}
// Long enough for a save the tab should not make to reach the file: the debounce is 40 ms here.
const quiet = () => new Promise((r) => setTimeout(r, 200));

for (const [how, go] of Object.entries(leave)) {
  test(`fields: text typed after coming back to a field is saved on ${how}, with the focus still in it`, () =>
    withServer(async (s) => {
      const tab = await formTab(s);
      tab.type('first', tab.why);
      fire(tab, tab.why, 'change');
      await until(() => why(s) === 'first');
      const pm = tab.el('input[value=pm]');
      pm.checked = true;
      fire(tab, pm, 'change');
      await until(() => /checked[^>]*value="pm"|value="pm"[^>]*checked/.test(s.read('form.html')));
      tab.context.setTimeout = () => 0;   // no debounce saves it: leaving does
      tab.type('second thoughts', tab.why);
      go(tab);
      await until(() => why(s) === 'second thoughts');
      await until(() => heard(s).length === 3);
      assert.deepEqual(heard(s), [['', 'first'], [false, true], ['first', 'second thoughts']]);
      assert.equal(tab.puts.at(-1).options.keepalive, true, 'the save outlives the page');
      tab.close();
    }));
}

test('fields: typing saves at each pause, and the agent hears once, when you finish', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    for (const text of ['one', 'one two', 'one two three']) {
      tab.type(text, tab.why);
      await until(() => why(s) === text);
    }
    await quiet();
    assert.deepEqual(heard(s), [], 'a pause is no answer');
    fire(tab, tab.window, 'blur');
    await until(() => heard(s).length);
    await until(() => tab.message() === '');
    const sent = tab.puts.length;
    fire(tab, tab.why, 'change');
    fire(tab, tab.window, 'pagehide');
    await quiet();
    assert.equal(tab.puts.length, sent, 'the change event after it sends nothing');
    assert.deepEqual(heard(s), [['', 'one two three']]);
    tab.close();
  }));

test('fields: typing put back as it was announces nothing', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    const store = tab.el('input[name=store]');
    tab.type('Aldi', store);
    await until(() => /value="Aldi"/.test(s.read('form.html')));
    tab.type('Kroger', store);
    fire(tab, store, 'change');
    await until(() => /value="Kroger"/.test(s.read('form.html')));
    await quiet();
    assert.deepEqual(heard(s), []);
    tab.close();
  }));

test('fields: the docket says saving… until the edit is in the file, and an edit the server never got stays marked and goes out as you leave', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('hello', tab.why);
    assert.equal(tab.message(), 'saving…');
    assert.ok(!tab.docket().classList.contains('hrv-error'), 'no error');
    await until(() => tab.message() === '');
    assert.equal(why(s), 'hello');
    s.down = true;
    tab.type('hello again', tab.why);
    await until(() => tab.message() === 'save failed: Failed to fetch');
    s.down = false;
    fire(tab, tab.window, 'blur');
    await until(() => why(s) === 'hello again');
    await until(() => tab.message() === '');
    assert.deepEqual(heard(s), [['', 'hello again']]);
    tab.close();
  }));

test('fields: the page goes while a save is on its way: the last text lands, and is announced once', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    const release = tab.hold();
    tab.type('half', tab.why);
    await until(() => why(s) === 'half');   // in the file, and the tab hasn't heard
    tab.type('half and the rest', tab.why);
    fire(tab, tab.window, 'pagehide');
    await until(() => why(s) === 'half and the rest');
    // The page may live on, as when it comes back from the browser's cache: no false alarm.
    release();
    await until(() => tab.message() === '');
    tab.type('and more', tab.why);
    fire(tab, tab.why, 'change');
    await until(() => why(s) === 'and more');
    await until(() => heard(s).length === 2);
    assert.deepEqual(heard(s), [['', 'half and the rest'], ['half and the rest', 'and more']]);
    assert.equal(tab.message(), '');
    tab.close();
  }));

test('fields: a text too big for a request that outlives the page goes as a plain one', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('é'.repeat(40000), tab.why);
    fire(tab, tab.window, 'blur');
    await until(() => why(s)?.length === 40000);
    assert.ok(!tab.puts.at(-1).options.keepalive, 'the browser refuses a keepalive body over 64 KB');
    tab.close();
  }));

test('fields: a field changed on disk while you typed is refused, and the docket says so', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('mine', tab.why);
    await until(() => why(s) === 'mine' && tab.message() === '');
    tab.deafen();
    s.write('form.html', s.read('form.html').replace('>mine<', '>theirs<'));
    tab.type('mine too', tab.why);
    await until(() => tab.message().startsWith('not saved: that element changed on disk'));
    assert.equal(why(s), 'theirs');
    tab.close();
  }));

test('fields: a field taken out of the page before its save says so, and later saves go on', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('gone', tab.why);
    tab.why.remove();
    await until(() => tab.message().startsWith('not saved: that element is gone'));
    tab.type('Aldi', tab.el('input[name=store]'));
    await until(() => /value="Aldi"/.test(s.read('form.html')));
    tab.close();
  }));

// A field has no box, so there is none to close to see the change: the docket suggests a reload.
test('fields: a refused field says to reload, whatever box is open, and the box\'s own saves go on', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('mine', tab.why);
    await until(() => why(s) === 'mine' && tab.message() === '');
    tab.open('h1');
    tab.deafen();
    s.write('form.html', s.read('form.html').replace('>mine<', '>theirs<'));
    tab.type('mine too', tab.why);
    await until(() => tab.message() !== '' && tab.message() !== 'saving…');
    assert.equal(tab.message(), 'not saved: that element changed on disk. Reload to see the page as it is now');
    assert.ok(tab.docket().classList.contains('hrv-error'));
    tab.type('fewer questions');
    await until(() => s.read('form.html').includes('<!-- @AI: fewer questions -->'));
    await until(() => tab.hint() === 'saved');
    assert.equal(why(s), 'theirs');
    tab.close();
  }));
