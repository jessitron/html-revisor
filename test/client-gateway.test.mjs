// What the tab records of its requests, and what it does when one fails: the spans of a
// directive's save, a Done, and a catch-up, with their parents and attributes; and an ack, a Done,
// and a catch-up that get no answer or a bad one. client-requests.test.mjs pins the bodies, and
// client-sync.test.mjs a save that fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until, agentEdit } from './client-lib.mjs';

// A tab that records its requests in tab.sent: {method, url, headers, body}. tab.stand(which, answer)
// has answer(go) stand in for the next request which(request) picks; go() sends it.
async function tabOn(s, name = 'page.html') {
  const tab = await openTab(s, name);
  const { fetch } = tab.context;
  let standIn = null;
  tab.sent = [];
  tab.stand = (which, answer) => { standIn = { which, answer }; };
  tab.context.fetch = (url, options = {}) => {
    const request = { method: options.method ?? 'GET', url, headers: { ...options.headers }, body: options.body && JSON.parse(options.body) };
    tab.sent.push(request);
    const go = () => fetch(url, options);
    if (!standIn?.which(request)) return go();
    const { answer } = standIn;
    standIn = null;
    return answer(go);
  };
  return tab;
}
const isPut = ({ method }) => method === 'PUT';
const isDone = ({ method, body }) => method === 'POST' && !('ack' in body);
const isAck = ({ method, body }) => method === 'POST' && 'ack' in body;
const isCatchUp = ({ method }) => method === 'GET';
const gate = () => { let open; const opened = new Promise((r) => { open = r; }); return { opened, open }; };

// The spans the tab posted, once those named are all there.
const spansOf = (tab, ...names) => until(async () => {
  const spans = await tab.spans();
  return names.every((name) => spans.some((span) => span.name === name)) && spans;
});
const named = (spans, name) => spans.find((span) => span.name === name);
const traceparent = ({ traceId, spanId }) => `00-${traceId}-${spanId}-01`;
// The attributes, those that differ from run to run by their type alone.
const steady = (attributes) => Object.fromEntries(Object.entries(attributes)
  .map(([k, v]) => [k, /\.ms$|session$|version/.test(k) ? typeof v : v]));

test('spans: a directive\'s save is a trace: the save, with its PUT and the apply of its answer inside', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    const p = tab.idOf('p');
    const html = tab.el('p').outerHTML;
    tab.open('p');
    tab.type('softer');
    const spans = await spansOf(tab, 'save directive', 'PUT', 'apply');
    assert.deepEqual(spans.map((span) => span.name), ['PUT', 'apply', 'save directive'], 'in the order they end');
    const [put, apply, save] = spans;
    assert.match(save.traceId, /^[0-9a-f]{32}$/);
    for (const span of spans) {
      assert.match(span.spanId, /^[0-9a-f]{16}$/);
      assert.equal(span.traceId, save.traceId);
      assert.ok(span.end >= span.start, `${span.name} ends after it starts`);
      assert.deepEqual(span.events, []);
      assert.ok(!('error' in span));
    }
    assert.deepEqual([save, put, apply].map((span) => [span.parentSpanId, span.kind]), [[undefined, undefined], [save.spanId, 'client'], [save.spanId, undefined]]);
    assert.ok(apply.start >= put.end);
    assert.deepEqual(steady(save.attributes), {
      'hrv.change.kind': 'directive', 'hrv.scope.id': p, 'hrv.box.session': 'string', 'hrv.edits': 1,
      'hrv.wait.ms': 'number', 'hrv.quiet.ms': 'number', 'hrv.element': 'p',
      'hrv.html.before.length': html.length, 'hrv.directive.before.length': 0, 'hrv.directive.after.length': 6, 'hrv.directive.length': 6,
    });
    assert.deepEqual(save.text, { 'hrv.html.before': html, 'hrv.directive.before': '', 'hrv.directive.after': 'softer', 'hrv.directive': 'softer' });
    assert.deepEqual(put.attributes, { 'hrv.queued': 0, 'http.response.status_code': 200 });
    assert.deepEqual([apply.attributes, apply.text, put.text], [{}, {}, {}]);
    const request = tab.sent.find(isPut);
    assert.deepEqual(request.headers, { 'Content-Type': 'application/json', traceparent: traceparent(put) });
    assert.equal(save.attributes['hrv.box.session'], request.body.session);
    tab.close();
  }, { telemetry: true }));

test('spans: the PUT ends when its headers come, and the apply starts, before the answer is read', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    const { opened, open } = gate();
    tab.stand(isPut, async (go) => {
      const res = await go();
      return { ok: res.ok, status: res.status, json: () => opened.then(() => res.json()) };
    });
    tab.open('p');
    tab.type('softer');
    assert.deepEqual((await spansOf(tab, 'PUT')).map((span) => span.name), ['PUT']);
    const read = tab.context.performance.timeOrigin + tab.context.performance.now();
    open();
    const spans = await spansOf(tab, 'save directive');
    assert.ok(named(spans, 'apply').start < read && named(spans, 'apply').end >= read);
    tab.close();
  }, { telemetry: true }));

test('spans: a save with no answer ends its PUT and itself with the error', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    tab.stand(isPut, () => Promise.reject(new TypeError('Failed to fetch')));
    tab.open('p');
    tab.type('softer');
    const spans = await spansOf(tab, 'save directive');
    assert.deepEqual(spans.map((span) => [span.name, span.error, span.attributes['http.response.status_code']]), [
      ['PUT', 'save failed: Failed to fetch', undefined], ['save directive', 'save failed: Failed to fetch', undefined],
    ]);
    tab.close();
  }, { telemetry: true }));

test('spans: Done is a trace of its own, and a close while a save is going is an event on the save', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    const p = tab.idOf('p');
    const { opened, open } = gate();
    tab.stand(isPut, (go) => opened.then(go));
    tab.open('p');
    tab.type('softer');
    await until(() => tab.sent.some(isPut));
    tab.done();
    open();
    const spans = await spansOf(tab, 'save directive', 'done');
    const done = named(spans, 'done'), save = named(spans, 'save directive');
    assert.notEqual(done.traceId, save.traceId);
    assert.deepEqual([done.kind, done.parentSpanId, done.events, done.text], ['client', undefined, [], {}]);
    assert.deepEqual(steady(done.attributes), {
      'hrv.box.session': 'string', 'hrv.scope.id': p, 'hrv.close.by': 'done', 'hrv.queued': 0,
      'http.response.status_code': 200, 'hrv.announced': true,
    });
    assert.equal(done.attributes['hrv.box.session'], save.attributes['hrv.box.session']);
    assert.deepEqual(tab.sent.find(isDone).headers, { 'Content-Type': 'application/json', traceparent: traceparent(done) });
    assert.deepEqual(save.events.map(({ name, attributes }) => [name, attributes]),
      [['close box', { 'hrv.close.by': 'done', 'hrv.scope.id': p, 'hrv.pending': 1 }]]);
    assert.ok(save.start <= save.events[0].time && save.events[0].time <= save.end);
    tab.close();
  }, { telemetry: true }));

test('spans: a catch-up is a trace of its own, from the version the tab had to the one it heard of', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    await agentEdit(s, 'First paragraph', 'Opening paragraph');
    const refresh = named(await spansOf(tab, 'refresh'), 'refresh');
    assert.deepEqual([refresh.kind, refresh.parentSpanId, refresh.events, refresh.text], ['client', undefined, [], {}]);
    assert.deepEqual(steady(refresh.attributes), {
      'hrv.version.before': 'string', 'hrv.version.target': 'string', 'hrv.swapped': 1, 'hrv.held': 0, 'hrv.updated': 0,
    });
    const { 'hrv.version.before': before, 'hrv.version.target': target } = refresh.attributes;
    assert.ok(before && target && before !== target);
    const request = tab.sent.find(isCatchUp);
    assert.deepEqual(request.headers, { Accept: 'application/json', traceparent: traceparent(refresh) });
    assert.equal(request.url, `/page.html?since=${encodeURIComponent(before)}`);
    tab.close();
  }, { telemetry: true }));

test('spans: with telemetry off, no request names a trace and nothing is posted', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    tab.open('p');
    tab.type('softer');
    tab.done();
    await until(() => s.announcements().length === 1);
    assert.ok(tab.sent.some(isPut) && tab.sent.some(isDone));
    assert.ok(tab.sent.every(({ headers }) => !('traceparent' in headers)));
    tab.window.dispatchEvent(new tab.window.Event('pagehide'));
    assert.deepEqual(await tab.spans(), []);
    tab.close();
  }));

// ---- The queue, and what a catch-up asks for ----

test('an ack during a save takes its mark off at once, and waits its turn to go', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    const p = tab.idOf('p');
    const mark = () => tab.layer.querySelector(`.hrv-seen[data-for="${p}"]`);
    await agentEdit(s, 'First paragraph', 'Opening paragraph');
    await until(mark);
    const { opened, open } = gate();
    tab.stand(isPut, (go) => opened.then(go));
    tab.open('h1');
    tab.type('louder');
    await until(() => tab.sent.some(isPut));
    tab.click(mark());
    assert.equal(mark(), null, 'gone at once');
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(!tab.sent.some(isAck), 'one at a time: the ack waits');
    open();
    await until(() => tab.sent.some(isAck));
    assert.deepEqual(tab.sent.find(isAck).body, { ack: p });
    assert.ok(s.read('page.html').includes('<!-- @AI: louder -->'), 'after the save landed');
    await until(() => tab.hint() === 'saved');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(mark(), null);
    tab.close();
  }));

test('a box opened while the last one\'s save is on its way doesn\'t call that save its own', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    const { opened, open } = gate();
    tab.stand(isPut, (go) => opened.then(go));
    tab.open('h1');
    tab.type('louder');
    await until(() => tab.sent.some(isPut));
    tab.open('p');
    const hint = tab.hint();
    const seen = [];
    const { fetch } = tab.context;
    tab.context.fetch = (url, options) => { seen.push(tab.hint()); return fetch(url, options); };
    open();
    await until(() => tab.sent.some(isDone));
    assert.deepEqual([...seen, tab.hint()], [hint, hint]);
    tab.close();
  }));

test('a state that names an element the tab lacks makes the next catch-up take the whole body', () =>
  withServer(async (s) => {
    const tab = await tabOn(s);
    let stood = false;
    tab.stand(isCatchUp, async (go) => {
      const state = await (await go()).json();
      stood = true;
      return new Response(JSON.stringify({ ...state, swaps: [{ id: '999', html: '<p data-hrv="999">Not here</p>' }] }));
    });
    await agentEdit(s, 'First paragraph', 'Opening paragraph');
    await until(() => tab.sent.filter(isCatchUp).length === 2);
    assert.ok(stood);
    const since = tab.sent.filter(isCatchUp).map(({ url }) => new URL(url, s.base).searchParams.get('since'));
    assert.notEqual(since[0], 'none');
    assert.equal(since[1], 'none', 'the page is no version the server knows');
    await until(() => tab.el('p').textContent.includes('Opening paragraph'));
    // It kept its bases while it was lost, and has the file's now: a save lands.
    tab.open('p');
    tab.type('softer');
    await until(() => tab.hint() === 'saved');
    assert.equal(tab.message(), '');
    tab.close();
  }));

// ---- Requests that fail ----
const FAILURES = [
  ['no answer', () => Promise.reject(new TypeError('Failed to fetch')), 'Failed to fetch', undefined],
  ['a 500', async () => new Response('broken', { status: 500 }), 'HTTP 500', 500],
];

for (const [what, fail, why, status] of FAILURES) {
  test(`an ack that gets ${what} puts its mark back, and the docket says so; the next one lands`, () =>
    withServer(async (s) => {
      const tab = await tabOn(s);
      const p = tab.idOf('p');
      const mark = () => tab.layer.querySelector(`.hrv-seen[data-for="${p}"]`);
      await agentEdit(s, 'First paragraph', 'Opening paragraph');
      const first = await until(mark);
      tab.stand(isAck, fail);
      tab.click(first);
      assert.equal(mark(), null, 'gone at once');
      await until(mark);
      assert.equal(tab.message(), `ack failed: ${why}`);
      assert.ok(tab.docket().classList.contains('hrv-error'));
      tab.click(mark());
      await until(() => tab.sent.filter(isAck).length === 2);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(mark(), null, 'seen');
      tab.close();
    }));

  test(`a Done that gets ${what} says nothing on the page, and the save behind it goes out`, () =>
    withServer(async (s) => {
      const tab = await tabOn(s);
      const { opened, open } = gate();
      tab.stand(isDone, () => opened.then(fail));
      tab.open('p');
      tab.done();
      tab.open('h1');
      tab.type('louder');
      await new Promise((r) => setTimeout(r, 100));
      assert.deepEqual(tab.sent.map(({ method }) => method), ['POST'], 'one at a time: the save waits');
      open();
      await until(() => tab.hint() === 'saved');
      assert.ok(s.read('page.html').includes('<!-- @AI: louder -->'));
      assert.equal(tab.message(), '');
      const done = named(await spansOf(tab, 'done'), 'done');
      assert.deepEqual([done.error, done.attributes['http.response.status_code'], 'hrv.announced' in done.attributes], [`done failed: ${why}`, status, false]);
      tab.close();
    }, { telemetry: true }));

  test(`a catch-up that gets ${what} says nothing on the page, the save behind it goes out, and its answer catches up`, () =>
    withServer(async (s) => {
      const tab = await tabOn(s);
      const { opened, open } = gate();
      tab.stand(isCatchUp, () => opened.then(fail));
      await agentEdit(s, 'First paragraph', 'Opening paragraph');
      await until(() => tab.sent.some(isCatchUp));
      tab.open('h1');
      tab.type('louder');
      await new Promise((r) => setTimeout(r, 100));
      assert.deepEqual(tab.sent.map(({ method }) => method), ['GET'], 'one at a time: the save waits');
      assert.ok(!tab.el('p').textContent.includes('Opening'));
      open();
      await until(() => s.read('page.html').includes('<!-- @AI: louder -->'));
      await until(() => tab.el('p').textContent.includes('Opening paragraph'));
      assert.equal(tab.message(), '');
      const refresh = named(await spansOf(tab, 'refresh'), 'refresh');
      assert.deepEqual([refresh.error, 'hrv.swapped' in refresh.attributes], [`refresh failed: ${why}`, false]);
      tab.close();
    }, { telemetry: true }));
}
