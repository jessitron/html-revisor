// The turns of a thread, when the file's thread moves on under what you typed: which of your
// words were sent, and are settled now, and which are your next turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinTurn, extendsThread, pastSent } from '../client/domain/thread.mjs';
import { withServer, openTab, until, reply } from './client-lib.mjs';

// What the file held of your turn, what your field holds when a reply comes, and what is left in
// the field: past the turn sent, or all of it when it isn't that turn any more.
const PAST_SENT = [
  ['nothing added', 'add a diagram', 'add a diagram', ''],
  ['space at the end', 'add a diagram', 'add a diagram \n', ''],
  ['more on the line', 'add a diagram', 'add a diagram with arrows', 'with arrows'],
  ['a new line', 'add a diagram', 'add a diagram\n\n  and a caption', 'and a caption'],
  ['space at the end of what was sent', 'add a diagram ', 'add a diagram, big', ', big'],
  ['a word sent half typed', 'add a diag', 'add a diagram', 'diagram'],
  ['a word sent half typed, and more', 'add a diag', 'add a diagram\nwith arrows', 'diagram\nwith arrows'],
  ['a first word sent half typed', 'sof', 'softer', 'softer'],
  ['half of a contraction', 'why don', 'why don\'t you', 'don\'t you'],
  ['words with no space between', '図を', '図を追加して', '追加して'],
  ['other words', 'add a diagram', 'draw a diagram', 'draw a diagram'],
  ['cut short', 'add a diagram', 'add a', 'add a'],
  ['emptied', 'add a diagram', '', ''],
];

test('what you typed past the turn you sent', () => {
  for (const [what, sent, typed, left] of PAST_SENT) assert.equal(pastSent(typed, sent), left, what);
  assert.equal(pastSent(' all of it\n', ''), ' all of it\n', 'nothing sent: all of it, as typed');
  assert.equal(pastSent('all of it', ' \n'), 'all of it', 'a blank turn is nothing sent');
});

test('your open turn: what was sent, then what you add on a line after it', () => {
  for (const [sent, added, turn] of [['a', 'b', 'a\nb'], ['a', '', 'a'], ['a', ' \n', 'a'], ['', 'b', 'b'], [' ', 'b', 'b'], ['', '', '']]) {
    assert.equal(joinTurn(sent, added), turn, JSON.stringify([sent, added]));
  }
});

test('a thread grew when its turns are the ones before with more after them', () => {
  const [draw, drawn, more] = [{ prefix: '@AI', text: 'draw' }, { prefix: '@Human', text: 'Drawn.' }, { prefix: '@AI', text: 'more' }];
  for (const [what, before, now, grew] of [
    ['the first reply', [], [draw, drawn], true],
    ['a turn more', [draw, drawn], [draw, drawn, more], true],
    ['the same turns', [draw, drawn], [draw, drawn], false],
    ['a turn less', [draw, drawn], [draw], false],
    ['a turn more, and one that changed', [draw, drawn], [draw, { ...drawn, text: 'Drawn, twice.' }, more], false],
    ['a turn put in before the last', [draw, drawn], [draw, more, drawn], false],
    ['the words the same, the speaker not', [draw], [{ ...draw, prefix: '@Human' }, drawn], false],
  ]) assert.equal(extendsThread(now, before), grew, what);
});

test('a reply to the open box leaves in the field what you typed past the turn you sent', () =>
  withServer(async (s) => {
    for (const [what, sent, typed, left] of PAST_SENT) {
      s.write('turn.html', '<html><head><title>t</title></head><body><p>Words.</p></body></html>');
      const tab = await openTab(s, 'turn.html');
      tab.open('p');
      tab.type(sent);
      await until(() => tab.hint() === 'saved');
      tab.field().value = typed;   // typed, and not heard yet: no save of it is on its way
      await reply(s, 'turn.html', tab.idOf('p'), 'Added one.');
      await until(() => tab.turns().length === 2);
      assert.equal(tab.field().value, left, what);
      tab.close();
    }
  }));

test('turns that changed, and not only grew, leave your field as it is', () =>
  withServer(async (s) => {
    s.write('turn.html', '<html><head><title>t</title></head><body><p><!-- @AI: draw --><!-- @Human: Drawn. -->Words.</p></body></html>');
    const tab = await openTab(s, 'turn.html');
    tab.open('p');
    tab.type('bigger');
    await until(() => tab.hint() === 'saved');
    s.write('turn.html', s.read('turn.html').replace('Drawn.', 'Drawn, twice.').replace('<!-- @AI: bigger -->', '<!-- @AI: bigger --><!-- @Human: Bigger. -->'));
    await until(() => tab.turns().length === 4);
    assert.deepEqual(tab.turns().map(([, says]) => says), ['draw', 'Drawn, twice.', 'bigger', 'Bigger.']);
    assert.equal(tab.field().value, 'bigger', 'a thread that only grew would take it as sent');
    tab.close();
  }));
