// Where a caret goes in another text: a spot, {text, at, markdown}, is a place in an element's text
// as the page has it, or in a scope's markdown. The two share their words, so the caret goes to
// the same word in the other one, as far into it. Tier II, pure functions over strings.

// What markdown holds that the page doesn't show, for hideSyntax: an image, a tag, a link's
// address, a stand-in, an entity. An escape or code comes first, and shows as it is.
var SYNTAX = /\\[^\n]|(`+|~{3,})[^]*?\1|(!\[(?:\\.|[^\]\\])*\]\((?:<[^>]*>|[^\s()]*)(?:\s+"(?:\\.|[^"\\])*")?\)|<[^>]*>|\]\((?:<[^>]*>|[^\s()]*)(?:\s+"(?:\\.|[^"\\])*")?\)|⟦[^⟧]*⟧|&#?[a-zA-Z0-9]+;)/g;

// The markdown with its syntax blank, each character in its place.
function hideSyntax(md) {
  return md.replace(SYNTAX, function (all, ticks, syntax) { return syntax ? ' '.repeat(all.length) : all; });
}

// The words of a spot's text. An underscore parts them, since markdown escapes it.
function wordsOf(text, markdown) {
  return Array.from((markdown ? hideSyntax(text) : text).matchAll(/[\p{L}\p{N}]+/gu), function (m) {
    return { word: m[0], start: m.index, end: m.index + m[0].length };
  });
}

// The words two texts share, in order, paired: their longest common subsequence.
function pairWords(a, b) {
  var wide = b.length + 1;
  var longest = new Uint16Array((a.length + 1) * wide);
  for (var i = a.length - 1; i >= 0; i--) {
    for (var j = b.length - 1; j >= 0; j--) {
      longest[i * wide + j] = a[i].word === b[j].word ? longest[(i + 1) * wide + j + 1] + 1
        : Math.max(longest[(i + 1) * wide + j], longest[i * wide + j + 1]);
    }
  }
  var pairs = [];
  for (i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i].word === b[j].word) pairs.push([a[i++], b[j++]]);
    else if (longest[(i + 1) * wide + j] >= longest[i * wide + j + 1]) i++;
    else j++;
  }
  return pairs;
}

// The spot's offset in another text: by the nearest word both hold, past the characters
// beside it that are the same in both. The end stays the end; with no word shared, it's the end.
export function offsetIn(spot, text, markdown) {
  if (!spot || !/\S/.test(spot.text.slice(spot.at))) return text.length;
  if (spot.text === text) return spot.at;
  var at = spot.at, near = null, least = Infinity;
  pairWords(wordsOf(spot.text, spot.markdown), wordsOf(text, markdown)).forEach(function (pair) {
    var away = Math.max(pair[0].start - at, at - pair[0].end, 0);
    if (away < least) { least = away; near = pair; }
  });
  if (!near) return text.length;
  var from = near[0], to = near[1];
  if (!least) return to.start + at - from.start;
  var same = function (i, j) {
    var c = spot.text.charAt(i), d = text.charAt(j);
    return c === d || (/\s/.test(c) && /\s/.test(d));
  };
  var n = 0;
  if (at > from.end) {
    while (n < least && same(from.end + n, to.end + n)) n++;
    return to.end + n;
  }
  while (n < least && same(from.start - 1 - n, to.start - 1 - n)) n++;
  return to.start - n;
}
