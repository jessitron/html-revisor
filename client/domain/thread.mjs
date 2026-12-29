// The turns of a thread, {prefix, text} each: your open turn, the one the file will hold, and
// what of it was settled by a reply. Tier II, pure functions over strings and lists.

// Your open turn as the file will hold it: the turn the box opened on, then what the field adds.
export function joinTurn(sent, added) {
  return sent.trim() && added.trim() ? sent + '\n' + added : sent.trim() ? sent : added;
}

// Whether the thread now is the one before with turns added after it.
export function extendsThread(now, before) {
  return now.length > before.length && JSON.stringify(now.slice(0, before.length)) === JSON.stringify(before);
}

// What you typed past the turn the file held, sent: that turn is settled now, under a reply. A
// save can catch a word half typed: then what's left starts with that word, whole.
export function pastSent(typed, sent) {
  var s = sent.replace(/\s+$/, '');
  if (!s) return typed;
  if (typed.trim() === s.trim()) return '';
  if (typed.indexOf(s) === 0) return typed.slice(wordStart(typed, s.length)).replace(/^\s+/, '');
  return typed;
}

// The start of the word that at is inside of, or at itself between words.
function wordStart(text, at) {
  var part = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text).containing(at);
  return part && part.isWordLike ? part.index : at;
}
