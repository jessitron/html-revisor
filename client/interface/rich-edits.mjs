// Rich edits to an element whose text is in place: marks on the selected text, and links. Tier III.
import { cut, markOf, mergeMarks, nodeAt, textsBetween, unmark, unwrap, wrapIn } from './rich-text.mjs';
import { putContent, selectionIn, selectText, textBefore } from './selection.mjs';

// ⌘B and ⌘I mark the selected text strong or em; with it all marked so already, they take the
// mark off it. In a plaintext-only host Chrome formats nothing and sends no formatBold
// beforeinput, so the keys come here. The marks are made on a copy of the element; its new
// content goes in through execCommand('insertHTML'), so ⌘Z takes it back. insertHTML in a
// plaintext-only host inserts the text alone, so the host is contenteditable="true" for the
// call. With no execCommand (the test tab), the content is set and an input fires. The
// selection comes back on the same words, and a caret where it was.
export function markText(el, tag) {
  editSelection(el, function (copy, start, end, texts, collapsed) {
    var marked = function (t) { return !!markOf(t, tag, copy); };
    if (collapsed) {
      // A caret in a mark takes the mark off its whole run.
      var around = markOf(start.before || start.parent, tag, copy);
      if (!around) return false;
      unwrap(around);
      return true;
    }
    if (!texts.length) return false;
    var words = texts.filter(function (t) { return /\S/.test(t.data); });
    if (words.length && words.every(marked)) unmark(texts, tag, copy);
    else texts.forEach(function (t) { if (!marked(t)) wrapIn(t, tag); });
    mergeMarks(copy, tag);
    return true;
  });
}

// An edit to the selected text, made on a copy of the element: edit(copy, start, end, texts,
// collapsed) gets the selection's ends, cut to the places before nodes, and the text nodes
// between, and says whether it changed anything. It moves no words. The copy's content goes in
// (putContent), and the selection comes back by its place in the text: an edit can leave text
// in several nodes side by side, which are one once the content is in the page. at: a selection kept (selectionIn).
function editSelection(el, edit, at) {
  at = at || selectionIn(el);
  if (!at) return;
  var copy = el.cloneNode(true);
  var startNode = nodeAt(copy, at.start), endNode = nodeAt(copy, at.end);
  if (!startNode || !endNode) return;
  var from = textBefore(copy, startNode, at.startOffset), to = textBefore(copy, endNode, at.endOffset);
  var end = cut(endNode, at.endOffset);   // the end first: cutting it leaves the start's place as it was
  var start = cut(startNode, at.startOffset);
  var texts = textsBetween(copy, start, end);
  if (!edit(copy, start, end, texts, at.collapsed)) return;
  putContent(el, copy.innerHTML);
  selectText(el, from, to);
}

// The link the kept selection sits in, both ends, in the text as it is.
export function linkAround(el, at) {
  var a = markOf(nodeAt(el, at.start), 'a', el);
  return a && a === markOf(nodeAt(el, at.end), 'a', el) ? a : null;
}

// The address for the text kept: a link around it, or the link it sits in changed, or with '' taken off.
export function linkText(el, href, at) {
  editSelection(el, function (copy, start, end, texts) {
    var around = markOf(start.before || start.parent, 'a', copy);
    if (around && around === markOf(end.before || end.parent, 'a', copy)) {
      if (href) around.setAttribute('href', href);
      else unwrap(around);
      return true;
    }
    if (!href || !texts.length || start.parent !== end.parent) return false;
    var a = copy.ownerDocument.createElement('a');
    a.setAttribute('href', href);
    start.parent.insertBefore(a, start.before);
    while (a.nextSibling && a.nextSibling !== end.before) a.appendChild(a.nextSibling);
    Array.prototype.slice.call(a.querySelectorAll('a')).forEach(unwrap);   // no link in a link
    return true;
  }, at);
}
