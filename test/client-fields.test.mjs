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

// ---- the agent changes the field you are in ----

const setting = (s, attributes, text = '') => s.write('form.html', s.read('form.html').replace(/(<textarea[^>]*)>[^<]*/, `$1 ${attributes}>${text || why(s)}`));

test('fields: the agent changes the placeholder of the field you type in: it shows, the field keeps its focus and your text, and your text saves', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.context.setTimeout = (f, ms) => setTimeout(f, ms);   // a pause as long as a browser's: the agent is quicker
    const { why: field } = tab;
    field.focus();
    tab.type('mine', field);
    setting(s, 'placeholder="because…" rows="4"');
    await until(() => tab.el('textarea').getAttribute('placeholder') === 'because…');
    assert.ok(tab.el('textarea') === field, 'the same field');
    assert.ok(tab.document.activeElement === field);
    assert.equal(field.value, 'mine');
    await until(() => why(s) === 'mine');
    await until(() => tab.message() === '');
    tab.type('mine too', field);
    await until(() => why(s) === 'mine too');
    await until(() => tab.message() === '');
    assert.match(s.read('form.html'), /<textarea[^>]*placeholder="because…"/);
    tab.close();
  }));

test('fields: what you type as the tab catches up with the field stays, and saves', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    const { fetch } = tab.context;
    let release;
    const held = new Promise((r) => { release = r; });
    let asked = false;
    tab.context.fetch = async (url, options) => {
      const res = await fetch(url, options);
      if (options?.method !== 'PUT') { asked = true; await held; }
      return res;
    };
    setting(s, 'placeholder="because…"');
    await until(() => asked);
    tab.type('mine', tab.why);
    release();
    await until(() => tab.el('textarea').getAttribute('placeholder') === 'because…');
    assert.equal(tab.el('textarea').value, 'mine');
    await until(() => why(s) === 'mine');
    await until(() => tab.message() === '');
    tab.close();
  }));

test('fields: a save that lands before the tab hears of a new placeholder leaves it to show', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('mine', tab.why);
    await until(() => why(s) === 'mine' && tab.message() === '');
    tab.deafen();
    setting(s, 'placeholder="because…"');
    tab.type('mine too', tab.why);
    await until(() => tab.el('textarea').getAttribute('placeholder') === 'because…');
    assert.ok(tab.el('textarea') === tab.why);
    assert.deepEqual([tab.why.value, why(s)], ['mine too', 'mine too']);
    tab.close();
  }));

test('fields: the agent writes in the field as you type in it: your text stays in sight, the docket says it isn\'t saved, and the agent\'s stays in the file', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.context.setTimeout = (f, ms) => setTimeout(f, ms);
    tab.type('mine', tab.why);
    setting(s, 'placeholder="because…"', 'theirs');
    await until(() => tab.message().startsWith('not saved: that element changed on disk'));
    await until(() => tab.el('textarea').getAttribute('placeholder') === 'because…');
    assert.equal(tab.el('textarea').value, 'mine');
    s.write('form.html', s.read('form.html').replace('Questions', 'Two questions'));
    await until(() => tab.el('h1').textContent === 'Two questions');
    tab.type('mine too', tab.why);
    fire(tab, tab.why, 'change');
    await until(() => tab.message().startsWith('not saved'));
    assert.deepEqual([why(s), tab.why.value], ['theirs', 'mine too']);
    tab.close();
  }));

test('fields: a field you aren\'t typing in takes the agent\'s value, and your next text goes over it', () =>
  withServer(async (s) => {
    const tab = await formTab(s);
    tab.type('mine', tab.why);
    fire(tab, tab.why, 'change');
    await until(() => why(s) === 'mine' && tab.message() === '');
    setting(s, 'rows="4"', 'theirs');
    await until(() => tab.el('textarea').value === 'theirs');
    assert.ok(tab.el('textarea') === tab.why);
    tab.type('theirs and mine', tab.why);
    await until(() => why(s) === 'theirs and mine');
    tab.close();
  }));

test('fields: the agent changes ticks, picks, and a field\'s kind: the page shows each', () =>
  withServer(async (s) => {
    s.write('kinds.html', '<html><head><title>t</title></head><body><input type="checkbox"><select><option>a</option><option>b</option></select><input name="n" value="1"></body></html>');
    const tab = await openTab(s, 'kinds.html');
    s.write('kinds.html', s.read('kinds.html').replace('type="checkbox"', 'type="checkbox" checked')
      .replace(/<option([^>]*)>b<\/option>/, '<option$1>b</option><option selected>c</option>').replace('name="n"', 'type="radio" name="n"'));
    await until(() => tab.el('option[selected]'));
    assert.equal(tab.el('input[type=checkbox]').checked, true);
    assert.deepEqual([...tab.document.querySelectorAll('option')].map((o) => o.textContent), ['a', 'b', 'c']);
    assert.ok(tab.el('input[type=radio][name=n]'));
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
