// Two edits of one markdown, kept both: what you typed in the field, on the markdown it had then,
// and the edit before it, of the text or of an element inside or around it, which the server's
// answer brings after. Nothing either one
// put in is lost. Tier II, pure functions over strings.
import { offsetIn } from './caret-spot.mjs';

// The ground of what you type on a markdown that has every edit before it.
export function groundOf(text) {
  return { text: text, at: text.length, spot: null };
}

// ground: what the field had as you began to type: {text, at, spot}. at is where the caret was
//   put, and spot (caret-spot.mjs) the place it was put for, or null.
// typed: the field's text now. now: the markdown with the edit before it.
// Gives {text, ground, moved}: the text with both edits, the ground it stands on, for the next
// answer, and moved(offset), where a place in typed is in it.
export function rebase(ground, typed, now) {
  var at = ground.at, added = typed.length - ground.text.length;
  if (added >= 0 && typed === ground.text.slice(0, at) + typed.slice(at, at + added) + ground.text.slice(at)) {
    // You typed where the caret was put: it goes to the place that was for, which the edit
    // before may have made.
    var to = offsetIn(ground.spot, now, true);
    var text = now.slice(0, to) + typed.slice(at, at + added) + now.slice(to);
    return { text: text, ground: { text: now, at: to, spot: ground.spot }, moved: function (o) {
      return o >= at && o <= at + added ? to + o - at : sameWord(typed, o, text);
    } };
  }
  var both = mergeEdits(ground.text, now, typed);
  return { text: both, ground: groundOf(now), moved: function (o) { return sameWord(typed, o, both); } };
}

function sameWord(from, at, to) {
  return offsetIn({ text: from, at: at, markdown: true }, to, true);
}

// The text with what first and then second made of it. What either took out goes, and what
// either put in stays: at one place, first's and then second's.
export function mergeEdits(text, first, second) {
  var parts = partsOf(text), one = editsOf(parts, first), two = editsOf(parts, second), out = '';
  for (var i = 0; i <= parts.length; i++) {
    out += one.added[i];
    if (two.added[i] !== one.added[i]) out += two.added[i];
    if (i < parts.length && one.kept[i] && two.kept[i]) out += parts[i];
  }
  return out;
}

// Words, and each other character by itself.
function partsOf(text) {
  return text.match(/[\p{L}\p{N}]+|[^]/gu) || [];
}

var MOST = 4e6;   // pairs to compare; past it, the part that differs is one edit

// What became of each of the parts: kept[i], and added[i], the text put in before it (at the
// end, before nothing).
function editsOf(parts, text) {
  var b = partsOf(text), kept = parts.map(function () { return false; }), added = parts.concat('').map(function () { return ''; });
  var start = 0, end = parts.length, bEnd = b.length;
  while (start < end && start < bEnd && parts[start] === b[start]) kept[start++] = true;
  while (end > start && bEnd > start && parts[end - 1] === b[bEnd - 1]) { kept[--end] = true; bEnd--; }
  var high = end - start, wide = bEnd - start + 1;
  if (high * wide > MOST) {
    added[start] = b.slice(start, bEnd).join('');
    return { kept: kept, added: added };
  }
  var longest = new Uint16Array((high + 1) * wide);   // the parts shared from (i, j) on
  for (var i = high - 1; i >= 0; i--) {
    for (var j = wide - 2; j >= 0; j--) {
      longest[i * wide + j] = parts[start + i] === b[start + j] ? longest[(i + 1) * wide + j + 1] + 1
        : Math.max(longest[(i + 1) * wide + j], longest[i * wide + j + 1]);
    }
  }
  for (i = 0, j = 0; i < high || j < wide - 1;) {
    if (i < high && j < wide - 1 && parts[start + i] === b[start + j]) { kept[start + i++] = true; j++; }
    else if (j < wide - 1 && (i === high || longest[i * wide + j + 1] >= longest[(i + 1) * wide + j])) added[start + i] += b[start + j++];
    else i++;
  }
  return { kept: kept, added: added };
}
