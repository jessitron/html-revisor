// One opening of the box (client/domain/box-session.mjs), in plain node: what it opened with,
// what stays once it is gone, whose turn it is, what you wrote in it, and the docket's words.
// box-session.test.mjs is the server's side of a session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPageCopy } from '../client/domain/page-copy.mjs';
import { createBoxSession } from '../client/domain/box-session.mjs';

const TAGS = { 1: 'p', 7: 'section' };
function sessionOn(directives = {}, { replying = true } = {}) {
  const copy = createPageCopy({ directives, threads: {}, markdowns: {}, committed: {}, bases: {}, version: 'v1' });
  return createBoxSession(copy, { replying, tagOf: (id) => TAGS[id] ?? null });
}

const REFUSED_CONTENT = 'this changed while your box was open, so your content edit didn\'t save: copy it, then close the box to see the change';
const REFUSED_DIRECTIVE = 'this element is gone, and every one around it: your directive didn\'t save. Copy it, then reload';
const MOVED = 'this element is gone; your directive is on the section around it';
const HELD = 'this element changed; close the box to see it';
const BEHIND = 'this directive changed on disk; close the box to see it';

test('a box opens with its directive: sent already when an agent replies, in the field when not', () => {
  const session = sessionOn({ 1: 'softer' });
  assert.equal(session.id, null);
  session.open('1', '3', 'key');
  assert.deepEqual([session.id, session.hit, session.sent, session.opened], ['1', '3', 'softer', { session: 'key', directive: 'softer' }]);
  session.open('2', '2', 'next');
  assert.deepEqual([session.sent, session.opened], ['', { session: 'next', directive: '' }], 'no directive: blank, not missing');
  const turns = sessionOn({ 1: 'softer' }, { replying: false });
  turns.open('1', '1', 'key');
  assert.deepEqual([turns.sent, turns.opened.directive], ['', 'softer']);
});

test('a box that goes leaves what it opened with to its Done, and what happened under it to be told', () => {
  const session = sessionOn({ 1: 'softer' });
  session.open('1', '1', 'key');
  const { opened } = session;
  Object.assign(session, { tucked: true, behind: true, held: true, movedTo: '7' });
  session.refuse({ kind: 'markdown' });
  session.drop();
  assert.deepEqual([session.id, session.tucked, session.opened, session.sent], [null, false, null, '']);
  assert.deepEqual(opened, { session: 'key', directive: 'softer' }, 'a Done waiting to go holds the same object');
  assert.deepEqual([session.behind, session.held, session.movedTo, session.notice()], [true, true, '7', REFUSED_CONTENT]);
});

test('the agent works on your turn once its box is closed, and only when an agent replies', () => {
  const session = sessionOn({ 1: 'softer', 2: 'louder' });
  assert.deepEqual([session.isWorking('1'), session.isWorking('3')], [true, false]);
  session.open('1', '1', 'key');
  assert.deepEqual([session.isWorking('1'), session.isWorking('2')], [false, true]);
  session.drop();
  assert.equal(session.isWorking('1'), true);
  assert.equal(sessionOn({ 1: 'softer' }, { replying: false }).isWorking('1'), false);
});

test('what you wrote in the box is what the field holds past what it opened with', () => {
  const session = sessionOn();
  for (const [start, now, draft] of [
    ['', '', ''], ['', 'new', 'new'], ['', ' \n', ''],
    ['softer', 'softer', ''], ['softer', 'soft', ''], ['softer', 'louder, please', ''],
    ['softer', 'softer still', ' still'], ['softer', 'softer\nand shorter', 'and shorter'],
    ['softer', 'softer \t\n  indented', '  indented'], ['softer', 'softer\n \n', ''],
  ]) {
    session.start = start;
    assert.equal(session.draftOf(now), draft, JSON.stringify([start, now]));
  }
});

test('a change is the open box\'s when it carries its session', () => {
  const session = sessionOn();
  assert.equal(session.owns({ session: 'key' }), false, 'no box');
  assert.equal(session.owns({}), false);
  session.open('1', '1', 'key');
  assert.deepEqual([{ session: 'key' }, { session: 'before' }, {}].map(session.owns), [true, false, false]);
});

test('a refusal says why by kind: content edits share one, the directive has its own', () => {
  for (const kind of ['markdown', 'html', 'attributes']) {
    const session = sessionOn();
    session.refuse({ kind });
    assert.deepEqual(session.refused, { markdown: REFUSED_CONTENT }, kind);
  }
  const session = sessionOn();
  session.refuse({ kind: 'directive' });
  assert.deepEqual([session.refused, session.notice()], [{ directive: REFUSED_DIRECTIVE }, REFUSED_DIRECTIVE]);
  session.refuse({ kind: 'html' });
  assert.deepEqual(session.refused, { directive: REFUSED_DIRECTIVE, markdown: REFUSED_CONTENT });
  assert.equal(session.notice(), REFUSED_CONTENT, 'the content first');
});

test('the docket\'s words, each until what comes before it is cleared: refused, moved, held, behind', () => {
  const session = sessionOn();
  assert.equal(session.notice(), null);
  Object.assign(session, { behind: true, held: true, movedTo: '7' });
  session.refuse({ kind: 'directive' });
  assert.equal(session.notice(), REFUSED_DIRECTIVE);
  session.refused = null;
  assert.equal(session.notice(), MOVED);
  session.movedTo = '9';
  assert.equal(session.notice(), HELD, 'the element it landed on is gone from the page too');
  session.movedTo = null;
  assert.equal(session.notice(), HELD);
  session.held = false;
  assert.equal(session.notice(), BEHIND);
  session.behind = false;
  assert.equal(session.notice(), null);
});
