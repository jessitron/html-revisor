// What the tool puts in its layer: the order of its children, which is the order they paint in,
// and marks that follow an element's thread to a new ID. The arithmetic of where marks go is in
// client-placement.test.mjs; the notices' own marks are in client-notices.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until, agentEdit } from './client-lib.mjs';

const children = (tab) => [...tab.layer.children].map((c) => c.className.split(' ').filter((name) => /^hrv-(crop|selected|notice|tip|docket|marker|seen|editing|box|image-ask|link-ask)$/.test(name)).join('.'));

test('the layer\'s children: the crops, the tip, the docket, the markers, the notices, then the open box', () =>
  withServer(async (s) => {
    const first = await openTab(s, 'page.html');
    assert.deepEqual(children(first), ['hrv-crop', 'hrv-crop.hrv-selected', 'hrv-tip', 'hrv-docket']);
    first.open('p');
    first.type('softer');
    await until(() => s.read('page.html').includes('@AI: softer'));
    first.close();
    await agentEdit(s, '>Title<', '>Heading<');
    const tab = await openTab(s, 'page.html');
    const closed = ['hrv-crop', 'hrv-crop.hrv-selected', 'hrv-tip', 'hrv-docket', 'hrv-marker', 'hrv-seen', 'hrv-crop.hrv-notice'];
    assert.deepEqual(children(tab), closed);
    tab.open('p');
    assert.deepEqual(children(tab), [...closed, 'hrv-editing', 'hrv-box']);
    tab.done();
    assert.deepEqual(children(tab), closed, 'the box takes its tag with it');
    tab.close();
  }));

test('a thread that moves to a new ID: its marker\'s hover and tip are the new element\'s, and stepping goes on from there', () =>
  withServer(async (s) => {
    const tab = await openTab(s, 'page.html');
    // Every element at a place of its own by tag, so a crop says which one it is on.
    const LEFT = { h1: 100, ul: 200, p: 300 };
    tab.window.HTMLElement.prototype.getBoundingClientRect = function () {
      const left = this === tab.layer ? 0 : LEFT[this.localName] ?? 500;
      return this === tab.layer
        ? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
        : { left, top: 50, right: left + 200, bottom: 70, width: 200, height: 20 };
    };
    for (const name of ['scrollWidth', 'scrollHeight']) Object.defineProperty(tab.document.documentElement, name, { configurable: true, get: () => 2000 });
    const tip = tab.layer.querySelector('.hrv-tip'), crop = tab.layer.querySelector('.hrv-crop');
    const over = (node) => {
      node.dispatchEvent(new tab.window.Event('mouseover', { bubbles: true }));
      node.dispatchEvent(new tab.window.Event('mouseenter'));
    };
    const hovered = () => [crop.style.display, crop.style.left, tip.style.display, tip.textContent];

    tab.open('h1');
    tab.type('shorter');
    tab.done();
    tab.open('ul');
    const from = tab.idOf('ul');
    tab.type('tidy this');
    over(tab.marker('h1'));
    assert.deepEqual(hovered(), ['block', '96px', 'block', 'shorter']);
    tab.type('one and two', tab.content());
    await until(() => !tab.el('ul'));
    const moved = [...tab.document.querySelectorAll('p')].at(-1), to = moved.getAttribute('data-hrv');
    assert.notEqual(to, from);
    tab.done();

    const marker = tab.layer.querySelector(`.hrv-marker[data-for="${to}"]`);
    over(marker);
    assert.deepEqual(hovered(), ['block', '296px', 'block', 'tidy this']);
    marker.dispatchEvent(new tab.window.Event('mouseleave'));
    assert.equal(tip.style.display, 'none');
    tab.key('ArrowUp', { altKey: true });
    assert.equal(tab.steppedTo(), 'h1', 'one back from the element that moved');
    tab.key('ArrowDown', { altKey: true });
    assert.equal(tab.steppedTo(), 'p');
    assert.equal(tip.textContent, 'tidy this');
    tab.close();
  }));
