// The protocol: what a body may hold, what one of the wrong shape gets, word for word, and what
// each answer holds. The tables and the answers' shapes are in protocol-lib.mjs. What a body
// means, and whether it lands, is in acceptance.test.mjs and the domain's tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { here, withServer, idOf, agentEdit, announcements } from './acceptance-lib.mjs';
import {
  BODIES, REFUSALS, wrongSave, wrongConflict, wrongReplied, wrongAgentChanged, wrongAgentRefused, wrongScope, wrongScopeGone,
  wrongState, wrongCaughtUp, wrongAcked, wrongDoneAnswer, wrongEvent,
} from './protocol-lib.mjs';
import { changeKind, wrongChange, wrongReply, wrongAgentChange, wrongAck, wrongDone, changeBody, ackBody, doneBody } from '../domain/protocol.mjs';

// ---- The checks ----

const CHECKS = { change: wrongChange, reply: wrongReply, agentChange: wrongAgentChange, ack: wrongAck, done: wrongDone };

test('each check passes the well-shaped bodies, and gives the words of the 400 for the others', () => {
  for (const [shape, wrong] of Object.entries(CHECKS)) {
    for (const body of BODIES[shape].good) assert.equal(wrong(body), null, JSON.stringify(body));
    for (const body of BODIES[shape].bad) assert.equal(wrong(body), REFUSALS[shape], JSON.stringify(body));
  }
});

test('a body holds one kind of change, or none that counts', () => {
  for (const [body, kind] of [
    [{ directive: '' }, 'directive'], [{ markdown: 'a' }, 'markdown'], [{ html: 'a' }, 'html'], [{ attributes: {} }, 'attributes'],
    [{ resolve: true }, 'resolve'], [{ field: false }, 'field'], [{ field: null }, 'field'], [{ directive: 'a', html: null }, 'directive'],
    [{}, null], [null, null], [{ resolve: false }, null], [{ directive: 'a', markdown: 'b' }, null],
  ]) assert.equal(changeKind(body), kind, JSON.stringify(body));
});

// As text, so the names come in the order the tab sends them today.
test('the builders make the bodies the tab sends', () => {
  const all = { replies: 0, ancestors: ['5'], session: 's', spill: ['8'], paragraphs: true, draft: true, over: '', shown: 'v' };
  for (const [kind, value, text] of [
    ['directive', 'a', '"directive":"a","replies":0,"ancestors":["5"],"session":"s","shown":"v"'],
    ['markdown', 'a', '"markdown":"a","session":"s","spill":["8"],"shown":"v"'],
    ['html', 'a', '"html":"a","paragraphs":true,"session":"s","shown":"v"'],
    ['attributes', { alt: 'a' }, '"attributes":{"alt":"a"},"session":"s","shown":"v"'],
    ['field', false, '"field":false,"draft":true,"over":"","shown":"v"'],
    ['resolve', undefined, '"resolve":true,"shown":"v"'],
  ]) {
    const body = changeBody(kind, '7', 'x', value, all);
    assert.equal(JSON.stringify(body), `{"id":"7","base":"x",${text}}`);
    assert.equal(wrongChange(body), null);
    const bare = changeBody(kind, '7', '', value, { session: null, spill: undefined });
    assert.deepEqual(Object.keys(bare), ['id', 'base', kind]);
    assert.equal(wrongChange(bare), null);
  }
  assert.equal(JSON.stringify(ackBody('all')), '{"ack":"all"}');
  const done = doneBody('7', { session: 's', directive: '', saw: 'x', ancestors: [] });
  assert.equal(JSON.stringify(done), '{"id":"7","session":"s","directive":"","saw":"x","ancestors":[]}');
  assert.equal(wrongDone(done), null);
});

// So the client's script can take this file in: a joiner that reads the text knows these forms
// alone.
test('protocol.mjs keeps to what the page can take: no imports, and named exports that start their lines', () => {
  const text = fs.readFileSync(path.join(here, '..', 'domain', 'protocol.mjs'), 'utf8');
  assert.doesNotMatch(text, /^\s*import\b|\bimport[(.]|<\/script/m);
  const odd = text.split('\n').filter((line) => /^\s*export\b/.test(line) && !/^export (function|const) \w+/.test(line));
  assert.deepEqual(odd, []);
});

// ---- The server, over HTTP ----

const VERB = { change: 'PUT', reply: 'PUT', agentChange: 'PUT', ack: 'POST', done: 'POST' };
const said = async (s, shape, body) => {
  const res = await fetch(`${s.base}page.html`, { method: VERB[shape], headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, text: await res.text() };
};

for (const shape of Object.keys(BODIES)) {
  test(`the server refuses each ill-shaped ${shape} body in its own words, and reads each well-shaped one`, () =>
    withServer(async (s) => {
      await s.page('page.html');
      const before = s.read('page.html');
      for (const body of BODIES[shape].bad) {
        assert.deepEqual(await said(s, shape, body), { status: 400, text: REFUSALS[shape] }, JSON.stringify(body));
      }
      for (const body of BODIES[shape].good) {
        // Read, and the element is gone. An ack and a Done have nothing to refuse.
        const { status, text } = await said(s, shape, body);
        assert.equal(status, VERB[shape] === 'PUT' ? 412 : 200, `${JSON.stringify(body)}: ${text}`);
      }
      assert.equal(s.read('page.html'), before);
    }));
}

test('a PUT body that is a JSON string, number, or true is a 500, not a 400', () =>
  withServer(async (s) => {
    for (const body of ['change', 'text', 3, true]) assert.equal((await said(s, 'change', body)).status, 500, JSON.stringify(body));
  }));

test('with replies off, a reply of any shape is a 409', () =>
  withServer(async (s) => {
    for (const body of [...BODIES.reply.bad, ...BODIES.reply.good]) {
      assert.deepEqual(await said(s, 'reply', body), { status: 409, text: 'replies are off: start the server with --replies' });
    }
  }, []));

// ---- Answers ----

const FORM = '<html><head><title>t</title></head><body><h1>Q</h1><p>One <img src="a.png" alt="a"></p><p>Two</p><p>Three</p><input name="store" value="x"></body></html>';

test('each answer has its shape', () =>
  withServer(async (s) => {
    s.write('form.html', FORM);
    const { document, bases } = await s.page('form.html');
    const id = (selector) => idOf(document, selector);
    const [p, two, three, img, input, h1] = [id('p'), id('p:nth-of-type(2)'), id('p:nth-of-type(3)'), id('img'), id('input'), id('h1')];
    const now = { ...bases };
    const put = async (body, status = 200) => {
      const res = await s.put('form.html', body);
      const text = await res.text();
      assert.equal(res.status, status, text);
      const answer = JSON.parse(text);
      Object.assign(now, answer.bases);
      return answer;
    };
    const save = async (kind, body) => assert.equal(wrongSave(kind, await put({ base: now[body.id], ...body })), null, kind);
    const state = async (query = '') => (await fetch(`${s.base}form.html${query}`, { headers: { Accept: 'application/json' } })).json();
    const { version } = await state();

    await save('directive', { id: two, directive: 'say more' });
    await save('directive', { id: h1, directive: '' });
    await save('directive', { id: '9999', base: 'x', directive: 'moved', ancestors: [three] });
    await save('markdown', { id: two, markdown: 'Two *and*\n\nmore' });
    await save('html', { id: three, html: 'Three <em>x</em>' });
    await save('attributes', { id: img, attributes: { alt: 'b' } });
    await save('field', { id: input, field: 'y' });
    await save('field', { id: input, field: 'yz', draft: true });
    const { version: shown } = await state();
    assert.equal((await put({ id: input, base: now[input], field: 'y', shown })).were, undefined, 'the page shows what the file held');
    await save('field', { id: input, field: 'yz', shown });

    assert.equal(wrongConflict(await put({ id: p, base: 'old', markdown: 'x' }, 412)), null);
    const stale = await put({ id: two, thread: 'old', reply: 'r' }, 412);
    assert.equal(wrongConflict(stale), null);
    assert.equal(wrongReplied(await put({ id: two, thread: stale.thread, reply: 'r' })), null);
    const late = await put({ id: two, base: 'x', directive: 'late', replies: 0 }, 412);
    assert.equal(late.replies, 1);
    assert.equal(wrongConflict(late), null);

    assert.equal(wrongAgentChanged(await agentEdit(`${s.base}form.html`, h1, 'Q', 'Questions', 'why')), null);
    assert.equal(wrongAgentChanged(await put({ change: 'add', where: 'after', id: h1, html: '<p>new</p>' })), null);
    assert.equal(wrongConflict(await put({ change: 'remove', id: h1, version: 'old' }, 412)), null);
    assert.equal(wrongConflict(await put({ change: 'remove', id: '9999', version: 'old' }, 412)), null);
    assert.equal(wrongAgentRefused(await put({ change: 'add', where: 'after', id: h1, html: ' ' }, 400)), null);
    assert.equal(wrongScope(await state(`?scope=${h1}`)), null);
    assert.equal(wrongScopeGone(await state('?scope=9999')), null);

    const whole = await state();
    assert.equal(wrongState(whole), null);
    assert.ok(whole.notices.some((n) => n.because === 'why') && Object.keys(whole.threads).length === 1, 'a state with something in it');
    for (const since of [version, 'unknown']) {
      const caught = await state(`?since=${since}`);
      assert.ok(caught.swaps.length > 0);
      assert.equal(wrongCaughtUp(caught), null);
    }
    await save('resolve', { id: two, resolve: true });
    assert.equal(wrongAcked(await (await s.done('form.html', { ack: h1 })).json()), null);
    const done = await (await s.done('form.html', { id: two, directive: '' })).json();
    assert.deepEqual([done, wrongDoneAnswer(done)], [{ announced: true }, null]);
    assert.ok(announcements(s.stdout).length > 0);
  }));

test('the checkers catch an answer with a field missing, one too many, or one of the wrong type', () => {
  assert.match(wrongAcked({}), /has no "notices"/);
  assert.match(wrongAcked({ notices: [], ok: true }), /has "ok"/);
  assert.match(wrongAcked({ notices: [{ id: 7, kind: 'new' }] }), /notices can't be/);
  assert.match(wrongSave('resolve', { ok: true, count: 0, bases: { x: 'y' }, before: 'a', after: 'b' }), /bases can't be/);
  assert.match(wrongConflict({ ok: true, error: 'x' }), /ok can't be true/);
  assert.match(wrongEvent('change', { version: 'x', cause: 'whim' }), /cause can't be "whim"/);
  assert.match(wrongEvent('gossip', {}), /no event is named/);
  assert.equal(wrongEvent('change', { version: 'x', cause: 'connect' }), null);
});
