// The directive box in Chrome: the side of its element it takes, with the notch on it, and the
// grip that sizes it. test/client-placement.test.mjs holds the arithmetic, case by case, on a
// layout made up for it; here the elements, the box, and the pointer are real.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { browserTest, withBrowser, open, look, focused, until } from './browser-lib.mjs';

const BOX = '#hrv-layer .hrv-box:not(.hrv-tucked)';
const FIELD = `${BOX} textarea.hrv-directive`;
const GRIP = `${BOX} .hrv-grip`;
const GAP = 16, MARGIN = 8;   // BOX_GAP and BOX_MARGIN in client/interface/placement.mjs

// One element in a window 1000 by 700, placed by its style.
const PAGE = `<!DOCTYPE html>
<html><head><title>Placed</title><style>
body { margin: 0; height: 2000px; }
div { position: absolute; background: #eee; }
#high { left: 100px; top: 60px; width: 300px; height: 40px; }
#low { left: 100px; top: 640px; width: 300px; height: 40px; }
#tall { left: 60px; top: 120px; width: 200px; height: 500px; }
#tallright { left: 700px; top: 120px; width: 200px; height: 500px; }
#wide { left: 20px; top: 150px; width: 960px; height: 600px; }
</style></head><body>`;

const withPlaced = (id, fn) => withBrowser(async ({ page, s }) => {
  fs.writeFileSync(path.join(s.dir, 'placed.html'), `${PAGE}<div id="${id}">Here</div></body></html>`);
  await open(page, s, 'placed.html', { mode: 'directive' });
  await page.locator(`#${id}`).click({ position: { x: 5, y: 5 } });
  await page.waitForSelector(BOX);
  await page.waitForTimeout(50);   // it places again on a frame
  const [box, el] = await look(page, [BOX, `#${id}`]);
  assert.ok(box.visible && box.inViewport, 'the box shows');
  await fn({ page, s, box: box.rect, el: el.rect, side: await page.locator(BOX).getAttribute('data-side') });
}, { viewport: { width: 1000, height: 700 } });

// The middle of the notch, in the window.
const notch = (page) => page.evaluate((q) => {
  const b = document.querySelector(q), r = b.getBoundingClientRect(), at = getComputedStyle(b, '::before');
  return { x: r.x + parseFloat(at.left) + parseFloat(at.width) / 2, y: r.y + parseFloat(at.top) + parseFloat(at.height) / 2 };
}, BOX);
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a}, not ${b}`);

browserTest('the box sits below its element, or above one at the foot of the window, their left edges aligned', async () => {
  await withPlaced('high', async ({ page, box, el, side }) => {
    assert.equal(side, 'below');
    near(box.y, el.bottom + GAP, 'its top');
    near(box.x, el.x, 'its left');
    const n = await notch(page);
    near(n.y, box.y, 'the notch is on the top edge');
    assert.ok(n.x > el.x && n.x < el.right, 'and under the element');
  });
  await withPlaced('low', async ({ page, box, el, side }) => {
    assert.equal(side, 'above');
    near(box.bottom, el.y - GAP, 'its foot');
    near(box.x, el.x, 'its left');
    near((await notch(page)).y, box.bottom, 'the notch is on the bottom edge');
    // The box grows up as the directive does, and stays clear of the element.
    await page.keyboard.type('one\ntwo\nthree\nfour\nfive\nsix');
    await page.waitForTimeout(50);
    const grown = (await look(page, BOX)).rect;
    assert.ok(grown.height > box.height + 20, 'the box grew');
    near(grown.bottom, el.y - GAP, 'its foot, still');
  });
});

browserTest('the box sits beside an element too tall to sit under, on the side with room', async () => {
  await withPlaced('tall', async ({ page, box, el, side }) => {
    assert.equal(side, 'right');
    near(box.x, el.right + GAP, 'its left');
    near(box.y, el.y, 'its top');
    near((await notch(page)).x, box.x, 'the notch is on the left edge');
  });
  await withPlaced('tallright', async ({ page, box, el, side }) => {
    assert.equal(side, 'left');
    near(box.right, el.x - GAP, 'its right');
    near((await notch(page)).x, box.right, 'the notch is on the right edge');
  });
});

browserTest('no side has room: the box pins to the window\'s edge, and stays there as the page scrolls under it', () =>
  withPlaced('wide', async ({ page, box, side }) => {
    assert.equal(side, 'above', 'more of the element is low, so the box is at the top');
    near(box.y, MARGIN, 'its top');
    await page.evaluate(() => scrollTo(0, 200));
    await until(async () => (await page.locator(BOX).getAttribute('data-side')) === 'below');
    const [now] = await look(page, [BOX]);
    near(now.rect.bottom, 700 - MARGIN, 'more of it is high now, so the box is at the foot');
  }));

browserTest('a drag on the grip sizes the box, a reload keeps the size, and a double-click goes back', () =>
  withPlaced('high', async ({ page, s, box }) => {
    const middle = async (selector) => {
      const { rect } = await look(page, selector);
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    };
    await page.keyboard.type('short');
    const field = (await look(page, FIELD)).rect;
    const [x, y] = await middle(GRIP);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 3 });
    await page.mouse.move(x + 100, y + 60, { steps: 5 });
    const [wide, tall] = await look(page, [BOX, FIELD]);
    near(wide.rect.width, box.width + 100, 'as wide as the pointer went');
    near(tall.rect.height, 300, 'the field holds its height, 240 and 60 more, short text or not');
    assert.ok(tall.rect.height > field.height);
    await page.mouse.up();
    await page.mouse.move(x + 200, y + 200);
    assert.deepEqual((await look(page, BOX)).rect, wide.rect, 'let go, it stays');
    assert.equal(await focused(page), 'textarea.hrv-directive', 'and the focus is still in the directive');

    await until(() => /short/.test(s.read('placed.html')));
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForSelector('#hrv-layer .hrv-docket');
    await page.locator('#high').click({ position: { x: 5, y: 5 } });
    near((await look(page, BOX)).rect.width, box.width + 100, 'after a reload');
    await page.mouse.dblclick(...await middle(GRIP));
    near((await look(page, BOX)).rect.width, box.width, 'the usual size');
  }));
