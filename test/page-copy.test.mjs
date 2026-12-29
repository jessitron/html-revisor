// The tab's copy of the page (client/domain/page-copy.mjs), in plain node: whose turn it is, and
// which bases stay old while a box holds a swap back, and after it closes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPLY } from '../domain/protocol.mjs';
import { createPageCopy } from '../client/domain/page-copy.mjs';

const you = (text) => ({ prefix: '@AI', text });
const agent = (text) => ({ prefix: REPLY, text });
const page = (over = {}) => createPageCopy({
  directives: { 1: 'softer' }, threads: {}, markdowns: { 1: 'one', 2: 'two' }, committed: {},
  bases: { 1: 'a1', 2: 'a2', 3: 'a3' }, version: 'v1', ...over,
});

test('what was said last, by whom, and whether a thread is open', () => {
  const copy = page({ directives: { 1: 'softer', 2: ' \n', 4: 'and this' }, threads: { 3: [you('why'), agent('because')], 4: [you('why'), agent('because')] } });
  const facts = (id) => [copy.hasText(id), copy.hasThread(id), copy.lastSaid(id), copy.isNewReply(id), copy.repliesSeen(id)];
  assert.deepEqual(facts('1'), [true, true, { text: 'softer', reply: false }, false, 0]);
  assert.deepEqual(facts('2'), [false, false, null, false, 0], 'blank is no directive');
  assert.deepEqual(facts('3'), [false, true, { text: 'because', reply: true }, true, 1]);
  assert.deepEqual(facts('4'), [true, true, { text: 'and this', reply: false }, false, 1], 'your turn after it');
  assert.deepEqual(facts('9'), [false, false, null, false, 0]);
});

test('typing a directive leaves what the file holds as it was; the file\'s turns replace both', () => {
  const copy = page();
  copy.setDirective('1', 'softer still');
  copy.setDirective('2', 'louder');
  assert.deepEqual([copy.directives, copy.savedDirectives], [{ 1: 'softer still', 2: 'louder' }, { 1: 'softer' }]);
  copy.setDirective('2', '  ');
  assert.ok(!('2' in copy.directives));
  copy.takeTurns('1', undefined, [you('softer'), agent('done')]);
  assert.deepEqual([copy.directives, copy.savedDirectives['1'], copy.isNewReply('1')], [{}, '', true]);
  copy.takeTurns('1', 'thanks', undefined);
  assert.deepEqual([copy.directives, copy.savedDirectives['1'], copy.threads], [{ 1: 'thanks' }, 'thanks', {}]);
});

test('a thread moves to the element that holds its scope now, unless one is there', () => {
  const copy = page({ threads: { 1: [you('why'), agent('because')] } });
  copy.moveId('1', '7');
  assert.deepEqual([copy.directives, Object.keys(copy.threads)], [{ 7: 'softer' }, ['7']]);
  const both = page({ directives: { 1: 'softer', 2: 'louder' } });
  both.moveId('1', '2');
  assert.deepEqual(both.directives, { 2: 'louder' });
});

test('a held element keeps its base through a save\'s answer and a catch-up while the box is open', () => {
  const copy = page();
  copy.hold({ 1: true, 3: true });
  copy.takeAnswer({ bases: { 1: 'b1', 2: 'b2', 3: 'b3' } });
  assert.deepEqual(copy.bases, { 1: 'a1', 2: 'b2', 3: 'a3' });
  copy.caughtUp({ bases: { 1: 'c1', 2: 'c2', 3: 'c3' }, markdowns: { 1: 'un', 2: 'deux' } });
  assert.deepEqual([copy.bases, copy.markdowns], [{ 1: 'a1', 2: 'c2', 3: 'a3' }, { 1: 'one', 2: 'deux' }]);
});

test('the box closes: a save\'s answer still leaves the held bases old, until the page catches up', () => {
  const copy = page();
  copy.hold({ 1: true });
  copy.boxClosed();
  copy.takeAnswer({ bases: { 1: 'b1', 2: 'b2' } });
  assert.deepEqual([copy.bases['1'], copy.bases['2']], ['a1', 'b2'], 'or the swap would look done');
  copy.caughtUp({ bases: { 1: 'c1' }, markdowns: { 1: 'un' } });
  assert.deepEqual([copy.bases['1'], copy.markdowns['1']], ['c1', 'un']);
  copy.takeAnswer({ bases: { 1: 'd1' } });
  assert.equal(copy.bases['1'], 'd1', 'nothing is held');
});

test('a second box\'s hold outlasts the catch-up behind the first', () => {
  const copy = page();
  copy.hold({ 1: true });
  copy.boxClosed();
  copy.hold({ 2: true });
  copy.caughtUp({ bases: { 1: 'c1', 2: 'c2' } });
  assert.deepEqual([copy.bases['1'], copy.bases['2']], ['c1', 'a2']);
});

test('a save\'s answer after the file changed elsewhere: a base that wasn\'t the tab\'s before the save stays old, and its markdown too', () => {
  const copy = page();
  copy.takeAnswer({
    bases: { 1: 'b1', 2: 'b2', 9: 'b9' }, were: { 1: 'a1', 2: 'x2' }, markdowns: { 1: 'un', 2: 'deux', 9: 'neuf' },
  });
  assert.deepEqual(copy.bases, { 1: 'b1', 2: 'a2', 3: 'a3', 9: 'b9' }, '9 is new, made by the save');
  assert.deepEqual(copy.markdowns, { 1: 'un', 2: 'two', 9: 'neuf' });
});

test('an overtaken field keeps its base through answers and catch-ups, until it shows the file\'s value', () => {
  const copy = page();
  copy.overtake('3', true);
  copy.takeAnswer({ bases: { 3: 'b3' } });
  copy.caughtUp({ bases: { 1: 'c1', 3: 'c3' } });
  copy.caughtUp({ bases: { 1: 'd1', 3: 'c3' } });
  assert.deepEqual([copy.bases['1'], copy.bases['3']], ['d1', 'a3']);
  copy.overtake('3', false);
  copy.caughtUp({ bases: { 3: 'd3' } });
  assert.equal(copy.bases['3'], 'd3');
});

test('an answer tells which markdowns are other ones now', () => {
  const copy = page();
  copy.hold({ 3: true });
  const changed = copy.takeAnswer({ bases: { 1: 'b1', 2: 'b2', 3: 'b3' }, markdowns: { 1: 'one', 2: 'two more', 3: 'three' } });
  assert.deepEqual([changed, copy.markdowns], [['2'], { 1: 'one', 2: 'two more' }]);
});
