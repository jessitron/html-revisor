// Two edits of one markdown, kept both (client/domain/rebase.mjs), in plain node: the edit of the
// text before ⌘/, and what you typed in the field before the first one's save answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebase, groundOf, mergeEdits } from '../client/domain/rebase.mjs';
import { offsetIn } from '../client/domain/caret-spot.mjs';

// ^ marks a place in a text.
const at = (marked) => ({ text: marked.replace('^', ''), at: marked.indexOf('^') });

// The text edited in place with the caret in it, the markdown the field came in with, what you
// typed at the caret there, the markdown the save answered with, and what comes of them.
for (const [what, text, had, typed, now, both] of [
  ['at the end, after words the field lacks', 'First words. In text^', 'First words.', ' on', 'First words. In text', 'First words. In text on'],
  ['in the middle of words the field lacks', 'First black^ cat', 'First', ' and white', 'First black cat', 'First black and white cat'],
  ['before them', 'First ^black cat', 'First cat', 'big ', 'First black cat', 'First big black cat'],
  ['past a mark', 'a bold word^ here, more', 'a **bold** word here', 's', 'a **bold** word here, more', 'a **bold** words here, more'],
  ['a new line', 'One\ntwo^', 'One', '!', 'One\n\ntwo', 'One\n\ntwo!'],
]) {
  test(`typed where the caret was put, ${what}`, () => {
    const spot = { ...at(text), markdown: false };
    const ground = { text: had, at: offsetIn(spot, had, true), spot };
    const field = had.slice(0, ground.at) + typed + had.slice(ground.at);
    const done = rebase(ground, field, now);
    assert.equal(done.text, both);
    assert.equal(done.moved(ground.at + typed.length), both.indexOf(typed) + typed.length, 'the caret stays after what you typed');
    // The next answer brings more, and you typed more.
    const more = done.moved(ground.at + typed.length);
    const again = rebase(done.ground, done.text.slice(0, more) + '?' + done.text.slice(more), now + ' End');
    assert.ok(again.text.includes(typed + '?') && again.text.includes('End'), again.text);
  });
}

for (const [what, text, first, second, both] of [
  ['apart', 'one two three', 'one two three four', 'zero two three', 'zero two three four'],
  ['the same edit', 'one', 'one two', 'one two', 'one two'],
  ['at one place, first\'s goes first', 'one', 'one two', 'one 2', 'one two 2'],
  ['one takes out what the other keeps', 'one two three', 'one three', 'one two three!', 'one three!'],
  ['all of it typed over', 'one two', 'one two three', 'new', 'new three'],
  ['one of them blank', 'one two', 'one two three', '', ' three'],
  ['nothing before', '', 'one', 'two', 'onetwo'],
  ['past the basic plane', 'a 😀 b', 'a 😀 b c', 'a 😀😀 b', 'a 😀😀 b c'],
]) test(`two edits: ${what}`, () => assert.equal(mergeEdits(text, first, second), both));

test('an edit after a save that had every one before it lands once', () => {
  const ground = groundOf('one two');
  assert.equal(rebase(ground, 'one two, and', 'one two').text, 'one two, and');
  assert.equal(rebase(ground, 'one 2', 'one two three').text, 'one 2 three');
});

test('a paste too big to compare keeps both edits', () => {
  const big = 'word '.repeat(5000);
  const both = mergeEdits('one two three', 'one two three four', `one ${big}three`);
  assert.ok(both.includes(big.trim()) && both.includes('four'));
});
