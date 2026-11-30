// Markdown in the page: ⌘/ (or In page) moves the open box's Content field into the page, in
// place of its element, and ⌘/ again (or Escape, or Render) puts it back. A file of its own, so
// it runs beside the other tab tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until } from './client-lib.mjs';

const HIDDEN = 'data-hrv-in-markdown';

// A key on target. Gives true when the tab took it.
function press(tab, target, key, init = {}) {
  const e = new tab.window.Event('keydown', { bubbles: true, cancelable: true });
  Object.assign(e, { key }, init);
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const inPage = (tab) => tab.document.getElementById('hrv-in-page');
const place = (tab) => tab.button('In page') || tab.button('Render');

test('⌘/ moves the Content field into the page before its element, which hides; ⌘/ again puts it back', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'page.html');
    tab.open('p');
    const p = tab.el('p');
    const field = tab.content();
    assert.equal(place(tab).textContent, 'In page');
    assert.ok(press(tab, tab.field(), '/', { metaKey: true }), 'the box takes ⌘/');
    assert.ok(inPage(tab) === field, 'the same field, now in the page');
    assert.equal(tab.content(), null, 'the box has no Content field while it is in the page');
    assert.ok(field.nextSibling === p, 'the field sits where its element is');
    assert.ok(p.hasAttribute(HIDDEN), 'the element hides');
    assert.ok(tab.document.activeElement === field, 'focus goes to the field');
    assert.equal(field.value, 'First paragraph');
    assert.ok(tab.box(), 'the box stays open, for the directive');
    assert.equal(tab.button('Render').textContent, 'Render');
    assert.equal(tab.el('h1').hasAttribute(HIDDEN), false, 'the rest of the page doesn\'t change');

    assert.ok(press(tab, field, '/', { metaKey: true }), 'the field takes ⌘/ in the page');
    assert.equal(inPage(tab), null);
    assert.ok(tab.content() === field, 'back in the box');
    assert.equal(p.hasAttribute(HIDDEN), false, 'the element shows');
    assert.equal(field.style.getPropertyValue('display'), '', 'it takes off the element\'s look');
    assert.equal(place(tab).textContent, 'In page');
    tab.close();
  }));

test('typing in the page saves through the markdown PUT; the answer\'s element hides behind the field, and shows on Render', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'page.html');
    tab.open('p');
    const id = tab.idOf('p');
    tab.click(tab.button('In page'));
    const field = inPage(tab);
    assert.ok(field, 'the button moves it too');
    tab.type('First paragraph, **edited**', field);
    await until(() => tab.el(`[data-hrv="${id}"] strong`));
    assert.match(s.read('page.html'), /First paragraph, <strong>edited<\/strong>/);
    const p = tab.el(`[data-hrv="${id}"]`);
    assert.ok(p.hasAttribute(HIDDEN), 'the new element hides too');
    assert.ok(field.nextSibling === p, 'the field stays in its place');
    assert.equal(tab.document.querySelectorAll('#hrv-in-page').length, 1);
    await until(() => tab.hint() === 'saved');
    tab.click(tab.button('Render'));
    assert.equal(p.hasAttribute(HIDDEN), false);
    assert.equal(p.innerHTML, 'First paragraph, <strong>edited</strong>', 'it renders from the saved markdown');
    tab.close();
  }));

test('Escape in the page puts the field back and keeps the box; closing the box from the page shows the element', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'page.html');
    tab.open('ul');
    const ul = tab.el('ul');
    press(tab, tab.field(), '/', { ctrlKey: true });
    let field = inPage(tab);
    assert.ok(field, 'Ctrl-/ too');
    assert.equal(field.value, '- one\n- two');
    let heard = false;
    tab.document.addEventListener('keydown', () => { heard = true; });
    assert.ok(press(tab, field, 'Escape'));
    assert.equal(heard, false, 'the page\'s own shortcuts don\'t hear the field\'s keys');
    assert.equal(inPage(tab), null);
    assert.ok(tab.box(), 'the box stays open');
    assert.equal(ul.hasAttribute(HIDDEN), false);

    tab.click(tab.button('In page'));
    field = inPage(tab);
    assert.ok(press(tab, field, 'Enter', { metaKey: true }), '⌘↵ closes the box from the page');
    assert.equal(tab.box(), null);
    assert.equal(inPage(tab), null, 'the field goes with the box');
    assert.equal(ul.hasAttribute(HIDDEN), false, 'the element shows');

    tab.open('ul');
    tab.click(tab.button('In page'));
    tab.open('h1');
    assert.equal(inPage(tab), null, 'opening another box takes the field out of the page');
    assert.equal(ul.hasAttribute(HIDDEN), false);
    tab.close();
  }));

test('in the page, a content edit on an element that changed on disk is refused, and the field keeps your text', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'page.html');
    tab.open('p');
    tab.click(tab.button('In page'));
    s.write('page.html', s.read('page.html').replace('First paragraph', 'First paragraph, from an editor'));
    await until(() => tab.message() === 'this element changed; close the box to see it');
    const onDisk = s.read('page.html');
    tab.type('First paragraph, mine', inPage(tab));
    await until(() => tab.hint() === 'not saved');
    assert.match(tab.message(), /^this changed while your box was open/);
    assert.equal(s.read('page.html'), onDisk, 'the file is untouched');
    assert.equal(inPage(tab).value, 'First paragraph, mine');
    tab.done();
    await until(() => tab.el('p').textContent === 'First paragraph, from an editor');
    assert.equal(tab.el('p').hasAttribute(HIDDEN), false);
    tab.close();
  }));

test('a table cell keeps its markdown in the box: a field can\'t take its place', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'demo.html');
    tab.open('td');
    assert.ok(tab.content(), 'the cell has a Content field');
    assert.equal(tab.button('In page').hidden, true);
    press(tab, tab.field(), '/', { metaKey: true });
    assert.equal(inPage(tab), null);
    assert.ok(tab.content());
    tab.close();
  }));
