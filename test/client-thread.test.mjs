// The turns of a thread, when the file's thread moves on under what you typed: which of your
// words were sent, and are settled now, and which are your next turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer, openTab, until, reply } from './client-lib.mjs';

// What the file held of your turn, what your field holds when a reply comes, and what is left in
// the field: past the turn sent, or all of it when it isn't that turn any more.
const PAST_SENT = [
  ['nothing added', 'add a diagram', 'add a diagram', ''],
  ['space at the end', 'add a diagram', 'add a diagram \n', ''],
  ['more on the line', 'add a diagram', 'add a diagram with arrows', 'with arrows'],
  ['a new line', 'add a diagram', 'add a diagram\n\n  and a caption', 'and a caption'],
  ['space at the end of what was sent', 'add a diagram ', 'add a diagram, big', ', big'],
  ['a word sent half typed', 'add a diag', 'add a diagram', 'ram'],
  ['other words', 'add a diagram', 'draw a diagram', 'draw a diagram'],
  ['cut short', 'add a diagram', 'add a', 'add a'],
  ['emptied', 'add a diagram', '', ''],
];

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
