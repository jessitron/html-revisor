// The tab's queue (client/domain/save-queue.mjs) in plain node, with a fake server and clock: what
// goes out, in what order, what each body holds, and what waits, goes on, or is dropped when an
// answer is a refusal or never comes. The tab tests run the same code with the real page around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPLY } from '../domain/protocol.mjs';
import { createPageCopy } from '../client/domain/page-copy.mjs';
import { createSaveQueue } from '../client/domain/save-queue.mjs';

// A queue on a page of elements 1 to 3 and text fields w and x. fields holds the fields' values,
// served the ones they were served with, and an
// element in gone has left the page. sent holds each request, {what, body, outlive}, with land(answer)
// and lose(message) to answer it; told, what the queue said. pass(ms) lets time go by.
function setUp({ typed = ['w', 'x'], threads = {} } = {}) {
  const copy = createPageCopy({
    directives: {}, threads, markdowns: {}, committed: {}, version: 'v1',
    bases: { 1: 'a1', 2: 'a2', w: 'aw', x: 'ax', tick: 'at' },
  });
  const q = { copy, fields: { w: '', x: '', tick: true }, served: {}, gone: new Set(), around: {}, sent: [], told: [], boxOpen: true };
  let now = 0, timers = [];
  const request = (what, more) => new Promise((resolve, reject) => {
    const settle = (how) => async (value) => { how(value); await new Promise(setImmediate); };
    q.sent.push({ what, ...more, land: settle(resolve), lose: settle((message) => reject(new Error(message))) });
  });
  const say = (what) => (...args) => { q.told.push([what, ...args]); };
  q.queue = createSaveQueue(copy, {
    server: {
      put: (body, outlive) => request('put', { body, outlive }),
      done: (body) => request('done', { body }),
      ack: (body) => request('ack', { body }),
      state: (since) => request('state', { since }),
    },
    clock: {
      now: () => now,
      later: (f, ms) => { const timer = { f, at: now + ms }; timers.push(timer); return timer; },
      cancel: (timer) => { timers = timers.filter((t) => t !== timer); },
    },
    page: {
      has: (id) => !q.gone.has(id), ancestorsOf: (id) => q.around[id] ?? ['around ' + id],
      fieldValue: (id) => q.fields[id], servedValue: (id) => q.served[id], isTyped: (id) => typed.includes(id), boxOpen: () => q.boxOpen,
    },
    told: {
      answered: (change) => { q.told.push(['answered', change.kind, change.id]); q.onAnswer?.(change); },
      refused: (change, why) => { q.told.push(['refused', change.kind, change.id, why]); if (q.boxOpen) q.queue.dropLike(change); },
      settled: (change) => { q.told.push(['settled', change.kind, change.id, q.queue.inFlight]); },
      caughtUp: (state, retry) => { q.told.push(['caughtUp', state, retry]); q.onState?.(state, retry); return {}; },
      acked: say('acked'), problem: say('problem'), status: say('status'),
    },
  });
  q.pass = (ms) => { now += ms; const due = timers.filter((t) => t.at <= now); timers = timers.filter((t) => t.at > now); due.forEach((t) => t.f()); };
  q.type = (id, text) => { q.fields[id] = text; q.queue.fieldTyped(id); };
  q.direct = (id, text, session = 's') => { copy.setDirective(id, text); q.queue.schedule('directive', id, session); };
  q.edit = (id, markdown, session = 's') => { q.queue.edits[id] = markdown; q.queue.schedule('markdown', id, session); };
  q.done = (id, session = 's', opened = { session, directive: '' }) => { q.queue.addDone(id, { opened, saw: 'a' + id, ancestors: [], span: null }); q.queue.saveNow(); };
  q.waits = () => q.queue.unsent.map(({ kind, id }) => (id ? `${kind} ${id}` : kind));
  q.last = () => q.sent.at(-1);
  return q;
}
const ok = { ok: true };
const refusal = { ok: false, error: 'changed on disk' };

// ---- What goes out, and when ----

test('typing goes out at the pause, once, as it stands then', () => {
  const q = setUp();
  q.direct('1', 'soft');
  q.pass(300);
  q.direct('1', 'softer');
  q.pass(399);
  assert.equal(q.sent.length, 0, 'the pause starts again');
  assert.equal(q.queue.unsent[0].edits, 2);
  q.pass(1);
  assert.deepEqual(q.sent.map(({ body }) => body), [{ id: '1', base: 'a1', directive: 'softer', replies: 0, ancestors: ['around 1'], session: 's', shown: 'v1' }]);
});

test('one PUT at a time, and a change that waits is built as it goes: the latest text, on the latest base', async () => {
  const q = setUp();
  q.direct('1', 'soft');
  q.pass(400);
  q.direct('1', 'softer');
  q.edit('2', 'two');
  q.pass(400);
  assert.deepEqual([q.sent.length, q.waits()], [1, ['directive 1', 'markdown 2']]);
  q.direct('1', 'softer still');
  q.pass(400);
  assert.deepEqual(q.waits(), ['directive 1', 'markdown 2'], 'it joins the one that waits, in its place');
  q.onAnswer = () => { q.copy.takeAnswer({ bases: { 1: 'b1' } }); };
  await q.last().land(ok);
  assert.equal(q.sent.length, 2);
  assert.deepEqual([q.last().body.directive, q.last().body.base], ['softer still', 'b1']);
  await q.last().land(ok);
  assert.deepEqual(q.last().body, { id: '2', base: 'a2', markdown: 'two', session: 's', shown: 'v1' });
});

test('each kind of save carries what goes with it', async () => {
  const thread = [{ prefix: '@AI', text: 'why' }, { prefix: REPLY, text: 'because' }];
  const q = setUp({ threads: { 1: thread } });
  q.queue.addAttributes('2', { alt: 'a cat' });
  q.queue.addUnsent('attributes', '2', 's');
  q.queue.addAttributes('2', { src: 'cat.png' });
  q.queue.htmls['1'] = 'a<br>b';
  q.queue.splitting['1'] = true;
  q.queue.addUnsent('html', '1', 's');
  q.queue.edits['1'] = 'a\n\nb';
  q.queue.spills['1'] = { session: 's', ids: ['8'] };
  q.queue.addUnsent('markdown', '1', 's');
  q.queue.addUnsent('directive', '1', 's');
  q.queue.addUnsent('resolve', '1', 's');
  q.queue.addUnsent('field', 'tick', null);
  q.queue.saveNow();
  for (let n = 0; n < 6; n++) await q.sent[n].land(ok);
  assert.deepEqual(q.sent.map(({ body }) => body), [
    { id: '2', base: 'a2', attributes: { alt: 'a cat', src: 'cat.png' }, session: 's', shown: 'v1' },
    { id: '1', base: 'a1', html: 'a<br>b', paragraphs: true, session: 's', shown: 'v1' },
    { id: '1', base: 'a1', markdown: 'a\n\nb', session: 's', spill: ['8'], shown: 'v1' },
    { id: '1', base: 'a1', directive: '', replies: 1, ancestors: ['around 1'], session: 's', shown: 'v1' },
    { id: '1', base: 'a1', resolve: true, shown: 'v1' },
    { id: 'tick', base: 'at', field: true, shown: 'v1' },
  ]);
});

test('more to save is an edit that waits: an ack, a Done, or a catch-up behind a save is none', () => {
  const q = setUp();
  q.direct('1', 'softer');
  assert.ok(q.queue.moreToSave(), 'waiting for the pause');
  q.queue.saveNow();
  q.queue.addAck('2');
  q.done('3');
  q.queue.addRefresh(null);
  assert.deepEqual([q.waits(), q.queue.moreToSave()], [['ack 2', 'done 3', 'refresh'], false]);
  q.queue.addUnsent('field', 'tick', null);
  assert.ok(q.queue.moreToSave());
});

test('a spill is its own box session\'s: another session\'s save leaves it out', () => {
  const q = setUp();
  q.queue.spills['1'] = { session: 'before', ids: ['8'] };
  q.edit('1', 'one');
  q.queue.saveNow();
  assert.ok(!('spill' in q.last().body));
});

test('Done goes out after its box\'s saves, and an ack and a catch-up take their turns', async () => {
  const q = setUp();
  q.direct('1', 'softer');
  q.done('1');
  q.queue.addAck('2');
  q.queue.heard('v2');
  q.queue.heard('v3');
  assert.deepEqual([q.sent.length, q.waits()], [1, ['done 1', 'ack 2', 'refresh']]);
  await q.last().land(ok);
  assert.deepEqual(q.last().body, { id: '1', session: 's', directive: '', saw: 'a1', ancestors: [] });
  await q.last().land({ announced: true });
  assert.deepEqual(q.last().body, { ack: '2' });
  await q.last().land({ notices: [{ id: '3', kind: 'changed' }] });
  assert.deepEqual([q.last().what, q.last().since], ['state', 'v1']);
  await q.last().land({ version: 'v3' });
  assert.deepEqual(q.sent.map(({ what }) => what), ['put', 'done', 'ack', 'state']);
  assert.deepEqual(q.told.filter(([what]) => what === 'acked'), [['acked', '2', [{ id: '3', kind: 'changed' }]]]);
});

test('a version the tab holds is no news, heard or by the time its catch-up\'s turn comes', async () => {
  const q = setUp();
  q.queue.heard('v1');
  assert.deepEqual([q.sent.length, q.waits()], [0, []]);
  q.direct('1', 'softer');
  q.pass(400);
  q.queue.heard('v2');   // the notice of this very save, ahead of its answer
  q.onAnswer = () => { q.copy.version = 'v2'; };
  await q.last().land(ok);
  assert.deepEqual([q.sent.length, q.waits()], [1, []]);
  q.queue.addRefresh(null);
  q.queue.heard('v2');
  q.queue.heard('v9');
  assert.deepEqual(q.sent.map(({ what }) => what), ['put', 'state'], 'one to whatever the file holds goes, whatever it is');
});

test('a catch-up heard of while you type waits for the pause', () => {
  const q = setUp();
  q.direct('1', 'soft');
  q.queue.heard('v2');
  assert.equal(q.sent.length, 0);
  q.pass(400);
  assert.deepEqual([q.last().what, q.waits()], ['put', ['refresh']]);
});

// ---- An answer that is a refusal, and none ----

test('no answer: the change waits again, marked as it was, and the queue with it, until the next change', async () => {
  const q = setUp();
  q.edit('1', 'as committed');
  q.queue.markReverted('1');
  q.queue.addUnsent('directive', '2', 's');
  q.queue.saveNow();
  await q.last().lose('Failed to fetch');
  assert.deepEqual(q.told, [['status', ''], ['problem', 'save failed: Failed to fetch'], ['settled', 'markdown', '1', null]]);
  assert.deepEqual([q.sent.length, q.waits()], [1, ['markdown 1', 'directive 2']]);
  assert.equal(q.queue.unsent[0].reverted, true);
  q.pass(10000);
  assert.equal(q.sent.length, 1, 'nothing tries again by itself');
  q.edit('1', 'as committed');
  q.pass(400);
  await q.last().land(ok);
  assert.deepEqual(q.sent.map(({ body }) => Object.keys(body)[2]), ['markdown', 'markdown', 'directive']);
});

// Each pair: what fails, then what you did next to the same element, while it was on its way.
const THEN = {
  'text, then markdown': ['html', 'markdown'],
  'an address, then markdown': ['attributes', 'markdown'],
  'a directive, then Resolve': ['directive', 'resolve'],
  'Resolve, then a new directive': ['resolve', 'directive'],
};
for (const [name, [first, next]] of Object.entries(THEN)) {
  test(`no answer to ${name}: the first goes out again before the next`, async () => {
    const q = setUp();
    q.queue.htmls['1'] = q.queue.edits['1'] = 'one';
    q.queue.addAttributes('1', { href: 'x' });
    q.queue.addUnsent(first, '1', 's');
    q.queue.saveNow();
    q.queue.addUnsent(next, '1', 's');
    q.queue.addDone('1', { opened: { session: 's', directive: '' }, saw: 'a1', ancestors: [], span: null });
    await q.last().lose('Failed to fetch');
    assert.deepEqual(q.waits(), [`${first} 1`, `${next} 1`, 'done 1']);
  });
}

test('no answer to a change, and a newer one of its kind waits: they go as one, in the newer one\'s place', async () => {
  const q = setUp();
  q.direct('1', 'soft');
  q.pass(400);
  q.queue.addUnsent('resolve', '1', 's');
  q.direct('1', 'softer');
  await q.last().lose('Failed to fetch');
  assert.deepEqual([q.waits(), q.queue.unsent[1].edits], [['resolve 1', 'directive 1'], 2]);
});

test('no answer to an image\'s new alt, and its src set since: both go', async () => {
  const q = setUp();
  q.queue.addAttributes('1', { alt: 'a cat', src: 'a.png' });
  q.queue.addUnsent('attributes', '1', 's');
  q.queue.saveNow();
  q.queue.addAttributes('1', { src: 'cat.png' });
  q.queue.addUnsent('attributes', '1', 's');
  await q.last().lose('Failed to fetch');
  q.queue.saveNow();
  assert.deepEqual([q.last().body.attributes, q.waits()], [{ alt: 'a cat', src: 'cat.png' }, []]);
});

test('a refused content save takes every content save waiting on its element, and leaves the directive, the Done, and the rest', async () => {
  const q = setUp();
  q.edit('1', 'one');
  q.queue.saveNow();
  q.edit('1', 'one, more');
  q.queue.htmls['1'] = 'one, more';
  q.queue.addUnsent('html', '1', 's');
  q.queue.addAttributes('1', { alt: 'x' });
  q.queue.addUnsent('attributes', '1', 's');
  q.edit('2', 'two');
  q.direct('1', 'softer');
  q.done('1');
  await q.last().land(refusal);
  assert.deepEqual(q.told[0], ['refused', 'markdown', '1', 'changed on disk']);
  assert.equal(q.last().body.markdown, 'two', 'a refusal is an answer: the queue goes on');
  assert.deepEqual(q.waits(), ['directive 1', 'done 1']);
});

test('a refused directive leaves the content saves, and a refused split of lines may be typed again', async () => {
  const q = setUp();
  q.queue.htmls['1'] = 'a\nb';
  q.queue.splitting['1'] = true;
  q.queue.addUnsent('html', '1', 's');
  q.queue.saveNow();
  await q.last().land(refusal);
  assert.ok(!q.queue.splitting['1']);
  q.direct('1', 'softer');
  q.pass(400);
  q.direct('1', 'softer still');
  q.edit('1', 'one');
  await q.last().land(refusal);
  assert.deepEqual([q.last().body.markdown, q.waits()], ['one', []], 'the turn that waited went, and the content save goes on');
});

test('a turn refused for a reply catches up first, then what\'s left of it goes ahead of its Done', async () => {
  const q = setUp();
  q.direct('1', 'why\nand how');
  const opened = { session: 's', directive: '' };
  q.done('1', 's', opened);
  await q.last().land({ ok: false, error: 'a reply came in', replies: 1 });
  assert.deepEqual([q.last().what, q.waits()], ['state', ['done 1']]);
  assert.ok(!q.told.some(([what]) => what === 'refused'));
  q.onState = (state, retry) => {
    assert.deepEqual(retry, { id: '1', text: 'why\nand how' });
    q.queue.sendLeft('1', 'and how', '');
  };
  await q.last().land({ version: 'v2' });
  assert.deepEqual([q.last().body.directive, q.last().body.session, q.copy.directives['1']], ['and how', 's', 'and how']);
  assert.deepEqual(q.waits(), ['done 1']);
});

test('after a failed ack the queue waits; after a failed Done or catch-up it goes on', async () => {
  const q = setUp();
  q.queue.addAck('2');
  q.queue.addUnsent('directive', '1', 's');
  await q.last().lose('HTTP 500');
  assert.deepEqual([q.told, q.waits()], [[['acked', '2', null], ['problem', 'ack failed: HTTP 500']], ['directive 1']]);
  q.queue.unsent = [];
  q.done('1');
  q.queue.addUnsent('directive', '1', 's');
  await q.last().lose('HTTP 500');
  assert.equal(q.last().what, 'put');
  await q.last().land(ok);
  q.queue.heard('v2');
  q.queue.addUnsent('directive', '2', 's');
  await q.last().lose('HTTP 500');
  assert.deepEqual([q.last().what, q.last().body.id], ['put', '2']);
  assert.equal(q.told.filter(([what]) => what === 'problem').length, 1, 'neither says so');
});

test('a scope that moved to a new ID takes its edits and its waiting changes along', () => {
  const q = setUp();
  q.edit('1', 'one');
  q.queue.moveId('1', '7');
  q.queue.saveNow();
  assert.deepEqual([q.last().body.id, q.last().body.markdown, q.queue.edits], ['7', 'one', { 7: 'one' }]);
});

test('an html save counts as pending, waiting or in flight, until its answer', async () => {
  const q = setUp();
  q.queue.htmls['1'] = 'one';
  q.queue.schedule('html', '1', 's');
  assert.ok(q.queue.htmlPending('1') && q.queue.waiting('1') && q.queue.moreToSave());
  q.pass(400);
  assert.ok(q.queue.htmlPending('1') && !q.queue.waiting('1') && !q.queue.moreToSave());
  await q.last().land(ok);
  assert.ok(!q.queue.htmlPending('1'));
});

test('markdown counts as pending, waiting, in flight, or with no answer, until it is saved', async () => {
  const q = setUp();
  const pending = () => q.queue.markdownPending('1');
  q.edit('1', 'one');
  assert.ok(pending() && !q.queue.markdownPending('2'));
  q.pass(400);
  assert.ok(pending());
  await q.last().lose('Failed to fetch');
  assert.ok(pending());
  q.onAnswer = () => {
    q.queue.markdownSaved('1', 'one');
    assert.ok(!pending(), 'as its answer goes in the page');
  };
  q.queue.saveNow();
  await q.last().land(ok);
  assert.deepEqual([q.told.at(-1)[0], pending()], ['settled', false]);
});

test('markdown on its way leaves the page behind for its element, those inside it, and those around it', async () => {
  const q = setUp();
  q.around = { 1: [], 2: ['1'], 3: ['2', '1'], 4: ['1'] };
  const behind = () => ['1', '2', '3', '4'].filter((id) => q.queue.pageBehind(id));
  q.queue.htmls['2'] = 'one';
  q.queue.schedule('html', '2', 's');
  assert.deepEqual(behind(), [], 'text edited in place is on the page already');
  q.edit('2', 'one');
  assert.deepEqual(behind(), ['1', '2', '3']);
  q.pass(400);
  await q.last().land(ok);
  assert.deepEqual([q.last().body.markdown, behind()], ['one', ['1', '2', '3']], 'in flight');
  q.onAnswer = () => { q.queue.markdownSaved('2', 'one'); assert.deepEqual(behind(), []); };
  await q.last().land(ok);
  assert.deepEqual(behind(), []);
});

// ---- Markdown typed before the text's last save answered ----

const typedOver = (q) => {
  q.queue.htmls['1'] = 'one two';
  q.queue.schedule('html', '1', 's');
  q.pass(400);
  q.queue.addMarkdown('1', 'one!', { text: 'one', at: 3, spot: { text: 'one two', at: 7, markdown: false } });
  q.queue.schedule('markdown', '1', 's');
};

test('markdown typed while the text\'s save is on its way takes that edit in before it goes', async () => {
  const q = setUp();
  typedOver(q);
  q.onAnswer = () => { q.queue.textSaved('1', 'one two'); };
  q.queue.sendWaiting();
  await q.last().land(ok);
  assert.deepEqual([q.last().body.markdown, q.sent.length], ['one two!', 2]);
  q.onAnswer = () => { q.queue.markdownSaved('1', 'one two!'); };
  q.queue.addMarkdown('1', 'one two! Three', q.queue.grounds['1']);
  q.queue.schedule('markdown', '1', 's');
  await q.last().land(ok);
  q.pass(400);
  assert.equal(q.last().body.markdown, 'one two! Three');
  q.queue.textSaved('1', 'one two!');
  assert.equal(q.queue.edits['1'], 'one two! Three', 'on its way, it stays as it went');
});

test('with no ground, as after a Revert, the markdown goes as it is', async () => {
  const q = setUp();
  typedOver(q);
  q.queue.addMarkdown('1', 'committed', null);
  q.onAnswer = () => { q.queue.textSaved('1', 'one two'); };
  q.queue.sendWaiting();
  await q.last().land(ok);
  assert.equal(q.last().body.markdown, 'committed');
  q.onAnswer = () => { q.queue.markdownSaved('1', 'committed'); q.queue.textSaved('1', 'uncommitted'); };
  q.queue.addMarkdown('1', 'committed too', null);
  q.queue.schedule('markdown', '1', 's');
  await q.last().land(ok);
  assert.equal(q.last().body.markdown, 'uncommitted too', 'saved, it is the ground of what comes after');
});

// ---- The page's own fields ----

const fieldBodies = (q) => q.sent.map(({ body }) => { const { id, base, shown, ...rest } = body; return rest; });

test('a pause sends a draft, over the value sent before it; the save that ends typing is none, and outlives the page', async () => {
  const q = setUp();
  q.type('w', 'one');
  assert.ok(q.queue.typingUnsaved());
  q.pass(400);
  assert.ok(q.queue.typingUnsaved(), 'not in the file yet');
  await q.last().land(ok);
  assert.ok(!q.queue.typingUnsaved());
  q.type('w', 'one two');
  q.pass(400);
  await q.last().land(ok);
  assert.equal(q.queue.fieldChanged('w'), true);
  assert.deepEqual(fieldBodies(q), [{ field: 'one', draft: true }, { field: 'one two', draft: true, over: 'one' }, { field: 'one two', over: 'one two' }]);
  assert.deepEqual(q.sent.map(({ outlive }) => outlive), [false, false, true]);
  await q.last().land(ok);
  assert.equal(q.queue.fieldChanged('w'), false, 'sent already');
  assert.equal(q.queue.finishTyping(true), false);
  assert.equal(q.sent.length, 3);
});

test('a tick goes at once, and is no draft', () => {
  const q = setUp();
  assert.equal(q.queue.fieldChanged('tick'), true);
  assert.deepEqual([fieldBodies(q), q.last().outlive, q.queue.typingUnsaved()], [[{ field: true }], false, false]);
});

test('you leave: typing goes ahead of what else waits, one at a time', async () => {
  const q = setUp();
  q.direct('1', 'softer');
  q.type('w', 'one');
  q.type('x', 'ten');
  assert.equal(q.queue.finishTyping(false), true);
  assert.deepEqual([fieldBodies(q), q.waits()], [[{ field: 'one' }], ['field x', 'directive 1']]);
  await q.last().land(ok);
  await q.last().land(ok);
  assert.deepEqual(fieldBodies(q).slice(1).map((b) => b.field ?? b.directive), ['ten', 'softer']);
});

test('the page goes: typing goes out beside the save in flight, and stays queued in case the page lives on', async () => {
  const q = setUp();
  q.type('w', 'one');
  q.pass(400);
  q.type('w', 'one two');
  q.direct('1', 'softer');
  q.queue.finishTyping(true);
  assert.deepEqual(fieldBodies(q), [{ field: 'one', draft: true }, { field: 'one two', over: 'one' }], 'not the directive');
  assert.equal(q.last().outlive, true);
  assert.deepEqual(q.waits(), ['field w', 'directive 1']);
  await q.last().lose('the page went');
  await q.sent[0].land(ok);
  assert.deepEqual(fieldBodies(q).at(-1), { field: 'one two', over: 'one two' }, 'it lived: the save goes again, over itself');
  assert.deepEqual(q.waits(), ['directive 1']);
});

test('a typed save with no answer goes out as you leave, though nothing was typed since', async () => {
  const q = setUp();
  q.type('w', 'one');
  q.queue.fieldChanged('w');
  await q.last().lose('Failed to fetch');
  assert.ok(q.queue.typingUnsaved());
  assert.equal(q.queue.finishTyping(false), true);
  assert.deepEqual(fieldBodies(q), [{ field: 'one' }, { field: 'one', over: 'one' }]);
});

test('a refused field forgets what it sent, so the same text is worth another try', async () => {
  const q = setUp();
  q.type('w', 'one');
  q.queue.fieldChanged('w');
  await q.last().land(refusal);
  assert.equal(q.queue.fieldChanged('w'), true);
  assert.deepEqual(fieldBodies(q), [{ field: 'one' }, { field: 'one' }]);
});

test('a field\'s first save goes over the value it was served with, and after a refusal, over the last one the file had', async () => {
  const q = setUp();
  q.served.w = 'served';
  q.type('w', 'one');
  q.pass(400);
  assert.equal(q.last().body.over, 'served');
  await q.last().land(ok);
  q.type('w', 'one two');
  q.pass(400);
  await q.last().land(refusal);
  q.type('w', 'one two three');
  q.pass(400);
  assert.equal(q.last().body.over, 'one');
});

// By name: what you did in the field, the file's value as a catch-up brings it, and what becomes of yours.
const typeW = (q) => { q.type('w', 'mine'); };
const BROUGHT = {
  'nothing typed': [() => {}, 'theirs', { keep: false, overtaken: false }],
  'typed, and the file\'s value as it was': [typeW, 'served', { keep: true, overtaken: false }],
  'typed, and the same in the file': [typeW, 'mine', { keep: false, overtaken: false }],
  'typed, and another value in the file': [typeW, 'theirs', { keep: true, overtaken: true }],
  'typed and saved': [async (q) => { typeW(q); q.pass(400); await q.last().land(ok); }, 'theirs', { keep: false, overtaken: false }],
  'typed and refused': [async (q) => { typeW(q); q.pass(400); await q.last().land(refusal); }, 'theirs', { keep: true, overtaken: true }],
  'typed, the save lost': [async (q) => { typeW(q); q.pass(400); await q.last().lose('Failed to fetch'); }, 'served', { keep: true, overtaken: false }],
  'a tick that waits': [(q) => { q.fields.tick = false; q.queue.addUnsent('field', 'tick', null); }, true, { keep: true, overtaken: false }, 'tick'],
  'a tick refused': [async (q) => { q.fields.tick = false; q.queue.fieldChanged('tick'); await q.last().land(refusal); }, true, { keep: false, overtaken: false }, 'tick'],
};
for (const [name, [act, value, becomes, id = 'w']] of Object.entries(BROUGHT)) {
  test(`a catch-up brings a field: ${name}`, async () => {
    const q = setUp();
    Object.assign(q.served, { w: 'served', tick: true });
    await act(q);
    assert.deepEqual(q.queue.fieldInFile(id, value), becomes);
    if (becomes.overtaken) assert.deepEqual(q.queue.fieldInFile(id, value), becomes, 'and still, the next time');
  });
}

test('a field that left the page is refused with no request, and the queue goes on', () => {
  const q = setUp();
  q.type('w', 'one');
  q.direct('1', 'softer');
  q.gone.add('w');
  q.pass(400);
  assert.deepEqual(q.told, [['refused', 'field', 'w', 'that element is gone from the page']]);
  assert.equal(q.last().body.directive, 'softer');
});

// ---- Held bases, through the queue ----

test('a held element\'s content save goes on the base its box opened on, and after the box closes, until the catch-up', async () => {
  const q = setUp();
  q.onAnswer = () => { q.copy.takeAnswer({ bases: { 1: 'b1' } }); };
  q.copy.hold({ 1: true });
  q.direct('1', 'softer');
  q.pass(400);
  q.copy.boxClosed();
  q.queue.addRefresh(null);
  await q.last().land(ok);
  assert.equal(q.copy.bases['1'], 'a1', 'the answer landed after the box closed');
  q.onState = (state) => { q.copy.caughtUp(state); };
  await q.last().land({ version: 'v2', bases: { 1: 'b1' } });
  q.edit('1', 'one');
  q.pass(400);
  assert.equal(q.last().body.base, 'b1');
});

test('with no ports, a queue holds what it is given', () => {
  const queue = createSaveQueue(createPageCopy({ directives: {}, threads: {}, bases: {} }));
  queue.schedule('directive', '1', 's');
  queue.saveNow();
  queue.addAck('all');
  assert.deepEqual([queue.inFlight.kind, queue.unsent.map(({ kind }) => kind)], ['directive', ['ack']]);
});
