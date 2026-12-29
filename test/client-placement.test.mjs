// Where the box and the markers go: made-up places for elements, and where each thing the tool
// adds lands. Each table runs on the client's arithmetic (client/interface/placement.mjs), then in
// the tab, which shows that what the page measures gets there and the answer reaches the styles.
// linkedom has no layout, so the tab is given one: each element's rectangle, the window's size,
// and the box's height. browser-*.test.mjs see the real thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX_WIDTH, boxSpot, boxWidth, markerSpot } from '../client/interface/placement.mjs';
import { withServer, openTab } from './client-lib.mjs';

const NOWHERE = [0, 0, 0, 0];
const rectOf = ([left, top, right, bottom]) => ({ left, top, right, bottom, width: right - left, height: bottom - top });

// Give the tab a layout. The answer's rects holds [left, top, right, bottom] by element, in the
// window; one that isn't there has no size, so it reads as hidden. A frame runs at once, so
// after layout.place() everything is where it goes.
function layoutOf(tab, { layerAt = [0, 0], view = [1000, 800] } = {}) {
  const layout = {
    rects: new Map([[tab.layer, [...layerAt, ...layerAt]]]), view, boxHeight: 200,
    place: () => tab.window.dispatchEvent(new tab.window.Event('resize')),
  };
  const proto = tab.window.HTMLElement.prototype;
  proto.getBoundingClientRect = function () { return rectOf(layout.rects.get(this) ?? NOWHERE); };
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return this.classList.contains('hrv-box') ? layout.boxHeight : 0; } });
  const root = tab.document.documentElement;
  Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => layout.view[0] });
  Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => layout.view[1] });
  tab.context.requestAnimationFrame = (f) => { f(); return 0; };
  return layout;
}

// ---- The box ----
// el: the element's rectangle. In a window 1000 by 800 with a box 320 by 200, unless the case
// says. was: the side the box is on already. side: where the box goes; notch: how far along its
// edge the notch sits.
const BOX_CASES = [
  ['below, left edges aligned', { el: [100, 100, 300, 120] }, { side: 'below', left: 100, top: 136, notch: 100 }],
  ['below, shifted in from the right edge', { el: [900, 100, 980, 120] }, { side: 'below', left: 672, top: 136, notch: 268 }],
  ['a narrow element at the right edge: past the margin, to keep over it', { el: [980, 100, 1000, 120] }, { side: 'below', left: 684, top: 136, notch: 306 }],
  ['an element half off the left edge: the box keeps over it', { el: [-50, 100, 30, 120] }, { side: 'below', left: 6, top: 136, notch: 12 }],
  ['below, with just enough room', { el: [100, 556, 300, 576] }, { side: 'below', left: 100, top: 592, notch: 100 }],
  ['a pixel too low: above', { el: [100, 557, 300, 577] }, { side: 'above', left: 100, top: 341, notch: 100 }],
  ['above, at the foot of the window', { el: [100, 680, 300, 700] }, { side: 'above', left: 100, top: 464, notch: 100 }],
  ['a tall element: at its right', { el: [100, 100, 300, 700] }, { side: 'right', left: 316, top: 100, notch: 100 }],
  ['a tall element that starts above the window', { el: [100, -400, 300, 700] }, { side: 'right', left: 316, top: 8, notch: 100 }],
  ['a tall element at the right: at its left', { el: [500, 100, 900, 700] }, { side: 'left', left: 164, top: 100, notch: 100 }],
  ['no side fits, more of it low: pinned to the top', { el: [50, 200, 950, 900] }, { side: 'above', left: 50, top: 8, notch: 160 }],
  ['no side fits, more of it high: pinned to the foot', { el: [50, -100, 950, 650] }, { side: 'below', left: 50, top: 592, notch: 160 }],
  ['a window narrower than the box', { el: [10, 100, 290, 120], view: [300, 800] }, { side: 'below', left: 8, top: 136, notch: 142, width: 284 }],
  ['a box dragged wider', { el: [600, 100, 900, 120], dragged: 500 }, { side: 'below', left: 492, top: 136, notch: 258, width: 500 }],
  ['a box taller than the window', { el: [100, 100, 300, 120], height: 900 }, { side: 'right', left: 316, top: 8, notch: 102 }],
  ['room on every side, and it was above: it stays', { el: [100, 300, 300, 320], was: 'above' }, { side: 'above', left: 100, top: 84, notch: 100 }],
  ['it was at the right: it stays', { el: [100, 300, 300, 320], was: 'right' }, { side: 'right', left: 316, top: 296, notch: 14 }],
  ['it was at the left: it stays', { el: [500, 300, 700, 320], was: 'left' }, { side: 'left', left: 164, top: 296, notch: 14 }],
  ['it was above, with no room there now', { el: [100, 100, 300, 120], was: 'above' }, { side: 'below', left: 100, top: 136, notch: 100 }],
];
// A place where only this side has room.
const ONLY = { above: [100, 680, 300, 700], right: [100, 100, 300, 700], left: [500, 100, 900, 700] };

test('the box\'s spot: the side with room, kept while it fits, and the notch over the element', () => {
  for (const [what, { el, view: [vw, vh] = [1000, 800], dragged = BOX_WIDTH, height = 200, was }, { side, width = 320, ...spot }] of BOX_CASES) {
    const w = boxWidth(dragged, vw);
    assert.equal(w, width, what);
    const { side: fits, pointing, ...got } = boxSpot(rectOf(el), { width: vw, height: vh }, { width: w, height }, was);
    assert.deepEqual({ side: pointing, ...got }, { side, ...spot }, what);
    assert.equal(fits, what.startsWith('no side fits') ? null : side, `${what}: the side to keep`);
  }
});

test('the box in the tab goes beside its element, on the side with room, and its notch points at it', () =>
  withServer(async (s) => {
    for (const layerAt of [[0, 0], [-30, 40]]) {
      for (const [what, { el, view = [1000, 800], dragged, height = 200, was }, { width = 320, ...spot }] of BOX_CASES) {
        const storage = new Map(dragged ? [['hrv-box-size', JSON.stringify({ width: dragged, field: 240 })]] : []);
        const tab = await openTab(s, 'page.html', { storage });
        const layout = layoutOf(tab, { layerAt, view });
        layout.boxHeight = height;
        const p = tab.el('p');
        if (was) layout.rects.set(p, ONLY[was]);
        tab.open('p');
        const box = tab.box();
        const now = () => ({
          side: box.getAttribute('data-side'),
          left: parseFloat(box.style.left) + layerAt[0], top: parseFloat(box.style.top) + layerAt[1],
          notch: parseFloat(box.style.getPropertyValue('--hrv-notch')), width: parseFloat(box.style.width),
        });
        if (was) assert.equal(now().side, was, `${what}: first`);
        layout.rects.set(p, el);
        layout.place();
        assert.deepEqual(now(), { ...spot, width }, what);
        layout.rects.delete(p);
        layout.place();
        assert.deepEqual(now(), { ...spot, width }, `${what}: an element out of sight moves no box`);
        tab.close();
      }
    }
  }));

// ---- The box's size ----
test('the grip: a drag sizes the box, the size survives a reload, and a double-click goes back to the usual', () =>
  withServer(async (s) => {
    const storage = new Map();
    const open = async () => {
      const tab = await openTab(s, 'page.html', { storage });
      layoutOf(tab).rects.set(tab.el('p'), [100, 100, 300, 120]);
      tab.open('p');
      const box = tab.box(), grip = box.querySelector('.hrv-grip');
      Object.defineProperty(box, 'offsetWidth', { get: () => parseFloat(box.style.width) });
      grip.setPointerCapture = () => {};
      tab.grip = (type, clientX = 0, clientY = 0) =>
        grip.dispatchEvent(Object.assign(new tab.window.Event(type, { bubbles: true, cancelable: true }), { clientX, clientY, pointerId: 1 }));
      tab.size = () => [box.style.width, box.style.getPropertyValue('--hrv-field-max'), box.classList.contains('hrv-sized')];
      return tab;
    };
    const stored = () => storage.get('hrv-box-size');
    const USUAL = ['320px', '240px', false];

    const one = await open();
    assert.deepEqual(one.size(), USUAL);
    one.grip('pointermove', 900, 900);
    assert.deepEqual(one.size(), USUAL, 'a move with no press');
    one.grip('pointerdown', 400, 300);
    one.grip('pointermove', 500, 350);
    assert.deepEqual(one.size(), ['420px', '290px', true]);
    assert.equal(stored(), undefined, 'kept once you let go');
    one.grip('pointerup', 500, 350);
    assert.equal(stored(), '{"width":420,"field":290}');
    one.close();

    const two = await open();
    assert.deepEqual(two.size(), ['420px', '290px', true], 'after a reload');
    two.grip('pointerdown', 400, 300);
    two.grip('pointermove', -900, -900);
    assert.deepEqual(two.size(), ['240px', '56px', true], 'no smaller');
    two.grip('pointermove', 9000, 9000);
    two.grip('pointercancel');
    assert.equal(stored(), '{"width":984,"field":640}', 'no bigger than the window');
    two.grip('dblclick');
    assert.deepEqual(two.size(), USUAL);
    assert.equal(stored(), undefined);
    two.close();

    for (const kept of [null, 'not JSON', 'null']) {
      if (kept) storage.set('hrv-box-size', kept);
      const three = await open();
      assert.deepEqual(three.size(), USUAL, `stored: ${kept}`);
      three.close();
    }
  }));

// ---- The markers ----
// at: the top left of each element on the page, in the page's order. spots: where the marker of
// each goes. The last element's marker takes its place first.
const MARKER_CASES = [
  ['left of the element, at its top', [[100, 50]], [[80, 50]]],
  ['two elements that start in one place: the outer one steps left', [[100, 50], [100, 50]], [[58, 50], [80, 50]]],
  ['three', [[100, 50], [100, 50], [100, 50]], [[36, 50], [58, 50], [80, 50]]],
  ['one under the other, touching', [[100, 50], [100, 70]], [[80, 50], [80, 70]]],
  ['a pixel of overlap', [[100, 50], [100, 69]], [[58, 50], [80, 69]]],
  ['side by side', [[100, 50], [120, 50]], [[80, 50], [100, 50]]],
  ['no room at the left: above the corner', [[10, 50]], [[2, 30]]],
  ['no room at the left, further in', [[21, 50]], [[11, 30]]],
  ['just enough room at the left, for one', [[22, 50], [22, 50]], [[2, 50], [2, 50]]],
  ['above the corner, the next steps up', [[10, 50], [10, 50]], [[2, 8], [2, 30]]],
  ['no more room to step up', [[10, 50], [10, 50], [10, 50]], [[2, 8], [2, 8], [2, 30]]],
  ['in the page\'s corner', [[10, 10]], [[2, 2]]],
];
const MARKED = '<html><head><title>t</title></head><body><h1><!-- @AI: a -->One</h1><h2><!-- @AI: b -->Two</h2><h3><!-- @AI: c -->Three</h3></body></html>';

test('a marker\'s spot: outside its element, past the ones placed already', () => {
  for (const [what, at, spots] of MARKER_CASES) {
    const placed = [];
    for (const [x, y] of at.toReversed()) placed.push(markerSpot(x, y, placed));
    assert.deepEqual(placed.reverse().map(({ x, y }) => [x, y]), spots, what);
  }
  const row = Array.from({ length: 20 }, (_, i) => ({ x: 980 - 22 * i, y: 50 }));
  assert.deepEqual(markerSpot(1000, 50, row), { x: 540, y: 50 }, 'past twenty in a row');
});

test('a marker in the tab sits outside its element, and steps away from one already there', () =>
  withServer(async (s) => {
    s.write('marked.html', MARKED);
    const tab = await openTab(s, 'marked.html');
    const els = ['h1', 'h2', 'h3'].map((name) => tab.el(name));
    const layout = layoutOf(tab);
    for (const scroll of [[0, 0], [15, 400]]) {
      Object.assign(tab.window, { scrollX: scroll[0], scrollY: scroll[1] });
      const inWindow = ([x, y]) => [x - scroll[0], y - scroll[1]];
      layout.rects.set(tab.layer, [...inWindow([0, 0]), ...inWindow([0, 0])]);
      for (const [what, at, spots] of MARKER_CASES) {
        els.forEach((el, i) => {
          const [x, y] = at[i] ? inWindow(at[i]) : [];
          if (at[i]) layout.rects.set(el, [x, y, x + 200, y + 20]);
          else layout.rects.delete(el);
        });
        layout.place();
        const shown = els.map((el) => tab.marker(el.localName)).filter((m) => m.style.display !== 'none');
        assert.deepEqual(shown.map((m) => [parseFloat(m.style.left), parseFloat(m.style.top)]), spots, what);
      }
    }
    tab.close();
  }));
