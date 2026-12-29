// What the tab sends, word for word: the body of each kind of change, of Done, and of an ack, with
// its fields in order. protocol-lib.mjs checks the shape of every body in every tab test; this
// pins which extras go, and with what in them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until, agentEdit, reply } from './client-lib.mjs';

// A tab on the page, the bodies it sends in tab.sent. A base, a version seen, and a session
// differ from run to run: … stands for one that isn't empty.
async function tabOn(s, name, options) {
  const tab = await openTab(s, name, options);
  const { fetch } = tab.context;
  tab.sent = [];
  tab.context.fetch = (url, init) => {
    if (init?.body) tab.sent.push(init.body.replace(/"(base|saw|session|shown)":"[^"]+"/g, '"$1":"…"'));
    return fetch(url, init);
  };
  return tab;
}
const edit = (tab, el, html) => {
  el.innerHTML = html;
  el.dispatchEvent(new tab.window.Event('input', { bubbles: true }));
};

test('a directive, then Done: the replies seen, the elements around it, the session', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'switching.html');
    const [item, ...around] = ['li li', 'li ul', 'li', 'section > ul', 'section:last-of-type', 'body'].map(tab.idOf);
    tab.open('li li');
    tab.type('softer');
    await until(() => tab.hint() === 'saved');
    tab.done();
    await until(() => tab.sent.length === 2);
    assert.deepEqual(tab.sent, [
      `{"id":"${item}","base":"…","directive":"softer","replies":0,"ancestors":${JSON.stringify(around)},"session":"…","shown":"…"}`,
      `{"id":"${item}","session":"…","directive":"","saw":"…","ancestors":${JSON.stringify(around)}}`,
    ]);
    tab.close();
  }));

test('a turn after a reply counts it; an empty one and Resolve', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'page.html');
    const [p, body] = ['p', 'body'].map(tab.idOf);
    tab.open('p');
    tab.type('shorter');
    await until(() => s.read('page.html').includes('shorter'));
    await reply(s, 'page.html', p, 'Done.');
    await until(() => tab.turns().length === 2);
    tab.sent.length = 0;
    tab.type('and');
    await until(() => tab.hint() === 'saved');
    tab.type('');
    await until(() => tab.sent.length === 2);
    await until(() => tab.hint() === 'saved');
    tab.click(tab.button('Resolve'));
    await until(() => tab.sent.length === 4);
    assert.deepEqual(tab.sent, [
      `{"id":"${p}","base":"…","directive":"and","replies":1,"ancestors":["${body}"],"session":"…","shown":"…"}`,
      `{"id":"${p}","base":"…","directive":"","replies":1,"ancestors":["${body}"],"session":"…","shown":"…"}`,
      `{"id":"${p}","base":"…","resolve":true,"shown":"…"}`,
      `{"id":"${p}","session":"…","directive":"","saw":"…","ancestors":["${body}"]}`,
    ]);
    tab.close();
  }));

test('markdown, and the elements the last save made', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'page.html');
    const p = tab.idOf('p');
    tab.open('p');
    tab.type('One <p>two', tab.content());
    await until(() => [...tab.document.querySelectorAll('p')].some((e) => e.textContent.trim() === 'two'));
    const spill = [...tab.document.querySelectorAll('p')].slice(1, -1).map((e) => e.getAttribute('data-hrv'));
    tab.type('One <p>two, and', tab.content());
    await until(() => tab.sent.length === 2);
    assert.deepEqual(tab.sent, [
      `{"id":"${p}","base":"…","markdown":"One <p>two","session":"…","shown":"…"}`,
      `{"id":"${p}","base":"…","markdown":"One <p>two, and","session":"…","spill":${JSON.stringify(spill)},"shown":"…"}`,
    ]);
    tab.close();
  }));

test('text in place, and its lines as paragraphs once it is done', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'page.html');
    const p = tab.idOf('p');
    tab.edit('p');
    edit(tab, tab.el('p'), 'One\ntwo');
    await until(() => tab.hint() === 'saved');
    tab.done();
    await until(() => tab.sent.length === 3);
    assert.deepEqual(tab.sent.slice(0, 2), [
      `{"id":"${p}","base":"…","html":"One<br>two","session":"…","shown":"…"}`,
      `{"id":"${p}","base":"…","html":"One\\ntwo","paragraphs":true,"session":"…","shown":"…"}`,
    ]);
    tab.close();
  }));

test('an image\'s attributes', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'page.html', { mode: 'edit' });
    const img = tab.idOf('img');
    tab.open('img');
    tab.layer.querySelector('.hrv-image-ask input[name="alt"]').value = 'a drawing';
    tab.key('Enter', {}, tab.layer.querySelector('.hrv-image-ask input[name="alt"]'));
    await until(() => tab.sent.length === 2);
    assert.equal(tab.sent[0], `{"id":"${img}","base":"…","attributes":{"alt":"a drawing"},"session":"…","shown":"…"}`);
    tab.close();
  }));

test('fields: a draft as you type, over what was served or sent before, then the save that ends it; a tick', () =>
  withServer(async (s) => {
    s.write('form.html', '<html><head><title>t</title></head><body><form><textarea name="why"></textarea><input type="checkbox" name="ok">' +
      '<select multiple name="days"><option value="m">M</option><option value="t">T</option></select></form></body></html>');
    const tab = await tabOn(s, 'form.html');
    const [why, ok, days] = ['textarea', 'input', 'select'].map((name) => tab.el(name));
    const [whyId, okId, daysId] = ['textarea', 'input', 'select'].map(tab.idOf);
    const change = (el) => el.dispatchEvent(new tab.window.Event('change', { bubbles: true }));
    const saved = (n) => until(() => tab.sent.length === n && !tab.docket().classList.contains('hrv-saving'));
    tab.type('be', why);
    await saved(1);
    tab.type('because', why);
    await saved(2);
    change(why);
    await saved(3);
    tab.type('', why);
    await saved(4);
    change(why);
    await saved(5);
    ok.checked = true;
    change(ok);
    ok.checked = false;
    change(ok);
    await saved(7);
    Object.defineProperty(days, 'options', { value: [{ value: 'm', selected: true }, { value: 't', selected: true }] });
    Object.defineProperty(days, 'multiple', { value: true });
    change(days);
    await saved(8);
    assert.deepEqual(tab.sent, [
      `{"id":"${whyId}","base":"…","field":"be","draft":true,"over":"","shown":"…"}`,
      `{"id":"${whyId}","base":"…","field":"because","draft":true,"over":"be","shown":"…"}`,
      `{"id":"${whyId}","base":"…","field":"because","over":"because","shown":"…"}`,
      `{"id":"${whyId}","base":"…","field":"","draft":true,"over":"because","shown":"…"}`,
      `{"id":"${whyId}","base":"…","field":"","over":"","shown":"…"}`,
      `{"id":"${okId}","base":"…","field":true,"shown":"…"}`,
      `{"id":"${okId}","base":"…","field":false,"shown":"…"}`,
      `{"id":"${daysId}","base":"…","field":["m","t"],"shown":"…"}`,
    ]);
    tab.close();
  }));

test('an ack, of one element and of all', () =>
  withServer(async (s) => {
    const tab = await tabOn(s, 'page.html');
    const p = tab.idOf('p');
    const changed = () => tab.layer.querySelector(`.hrv-seen[data-for="${p}"]`);
    await agentEdit(s, 'First paragraph', 'First');
    tab.click(await until(changed));
    await until(() => tab.sent.length === 1);
    await agentEdit(s, 'First', 'First again');
    await until(changed);
    tab.click(tab.layer.querySelector('.hrv-seen-all'));
    await until(() => tab.sent.length === 2);
    assert.deepEqual(tab.sent, [`{"ack":"${p}"}`, '{"ack":"all"}']);
    tab.close();
  }));
