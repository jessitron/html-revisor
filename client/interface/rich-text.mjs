// Work on the tree of a text scope: finding a place in it, the marks around its text, and the
// shape its whitespace takes. Each works on the tree it is given, most often a copy. Tier III.
import { SPACE } from './page.mjs';

// The nodes of root in document order, each before what it holds.
export function inOrder(root) {
  var out = [];
  (function walk(n) {
    for (var c = n.firstChild; c; c = c.nextSibling) { out.push(c); walk(c); }
  })(root);
  return out;
}

export function pathTo(node, root) {
  var path = [];
  for (var n = node; n && n !== root; n = n.parentNode) path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
  return path;
}

export function nodeAt(root, path) {
  var n = root;
  for (var i = 0; i < path.length && n; i++) n = n.childNodes[path[i]];
  return n || null;
}

// A boundary as the place before a node: {parent, before}, before null at the parent's end.
// A text node cut in two at offset gives its second half the place.
export function cut(node, offset) {
  if (node.nodeType !== 3) return { parent: node, before: node.childNodes[offset] || null };
  if (offset === 0) return { parent: node.parentNode, before: node };
  if (offset >= node.data.length) return { parent: node.parentNode, before: node.nextSibling };
  var tail = node.ownerDocument.createTextNode(node.data.slice(offset));
  node.data = node.data.slice(0, offset);
  node.parentNode.insertBefore(tail, node.nextSibling);
  return { parent: node.parentNode, before: tail };
}

// The text nodes from one boundary to the other.
export function textsBetween(root, start, end) {
  var nodes = inOrder(root);
  var at = function (b) {
    if (b.before) return nodes.indexOf(b.before);
    var last = b.parent.lastChild ? inOrder(b.parent).pop() : b.parent;
    return b.parent === root ? nodes.length : nodes.indexOf(last) + 1;
  };
  return nodes.slice(at(start), at(end)).filter(function (n) { return n.nodeType === 3 && n.data !== ''; });
}

// The mark around node, inside root: strong for b too, em for i.
export function markOf(node, tag, root) {
  for (var n = node; n && n !== root; n = n.parentNode) {
    if (n.nodeType === 1 && (n.localName === tag || n.localName === (tag === 'strong' ? 'b' : 'i'))) return n;
  }
  return null;
}

export function wrapIn(node, tag) {
  var w = node.ownerDocument.createElement(tag);
  node.parentNode.insertBefore(w, node);
  w.appendChild(node);
}

export function unwrap(el) {
  while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
  el.remove();
}

// Take the mark off texts. A mark whose texts sit right inside it splits around them, and
// keeps its ID on the part before; any other gives up its tag.
export function unmark(texts, tag, root) {
  var marks = [];
  texts.forEach(function (t) { var m = markOf(t, tag, root); if (m && marks.indexOf(m) < 0) marks.push(m); });
  marks.forEach(function (m) {
    var mine = texts.filter(function (t) { return t.parentNode === m; });
    var all = texts.filter(function (t) { return m.contains(t); });
    if (mine.length !== all.length) return unwrap(m);
    var firstIn = mine[0], lastIn = mine[mine.length - 1];
    var after = m.cloneNode(false);
    after.removeAttribute('data-hrv');
    while (lastIn.nextSibling) after.appendChild(lastIn.nextSibling);
    var middle = [];
    for (var n = firstIn; n; n = n.nextSibling) middle.push(n);
    var next = m.nextSibling;
    middle.forEach(function (n) { m.parentNode.insertBefore(n, next); });
    if (after.firstChild) m.parentNode.insertBefore(after, next);
    if (!m.firstChild) m.remove();
  });
}

// Marks side by side, with nothing between, become one, keeping the first's attributes.
export function mergeMarks(root, tag) {
  Array.prototype.slice.call(root.querySelectorAll(tag)).forEach(function (m) {
    var prev = m.previousSibling;
    if (!m.parentNode || !prev || prev.nodeType !== 1 || prev.localName !== tag) return;
    while (m.firstChild) prev.appendChild(m.firstChild);
    m.remove();
  });
}

// Enter in a p types a newline into its text. The file's own whitespace went as the text came
// in place (collapseSpace), so a newline there is one you typed, and a <br> is the file's.
// While you edit, each save sends the newlines as <br>s, and the p stays one element under the
// caret. When the edit is complete (the box closes, ⌘/, or ⌘\), finishText in editing.mjs sends
// them as newlines with paragraphs: true, and the server makes a div with a p for each line, with
// this p's ID. Until its answer the text stays out of place: it's no p in the file any more.
export function draftHtml(el) {
  if (el.localName !== 'p' || el.textContent.indexOf('\n') < 0) return el.innerHTML;
  var copy = el.cloneNode(true);
  inOrder(copy).forEach(function (n) {
    if (n.nodeType !== 3 || n.data.indexOf('\n') < 0) return;
    n.data.split('\n').forEach(function (line, i) {
      if (i) n.parentNode.insertBefore(document.createElement('br'), n);
      if (line) n.parentNode.insertBefore(document.createTextNode(line), n);
    });
    n.remove();
  });
  return copy.innerHTML;
}

// Chrome edits a plaintext-only element with white-space: pre-wrap, whatever the page says, so
// the line breaks and indents the formatter puts in a long paragraph would show. Its text
// takes the shape the page showed: each run of whitespace one space, none at its ends. The
// element looks the same, and the server trims a save's edges as it is.
export function collapseSpace(el) {
  var walker = document.createTreeWalker(el, 5);   // NodeFilter.SHOW_ELEMENT | SHOW_TEXT
  var nodes = [];
  for (var n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  // A line's start, or a space just shown, swallows the next space; text, an image, or any
  // other element with a box of its own doesn't. An element that wraps text is neither.
  var edge = function (node) {
    return node.nodeType === 1 && node.localName === 'br' ? true : node.nodeType === 1 && !node.firstChild ? false : null;
  };
  var swallow = true;
  nodes.forEach(function (node) {
    var e = edge(node);
    if (e !== null) { swallow = e; return; }
    if (node.nodeType !== 3) return;
    var data = node.data.replace(SPACE, ' ');
    if (swallow && data.charAt(0) === ' ') data = data.slice(1);
    if (data) swallow = data.charAt(data.length - 1) === ' ';
    if (data !== node.data) node.data = data;
  });
  for (var i = nodes.length - 1; i >= 0; i--) {
    var node = nodes[i], e2 = edge(node);
    if (e2 === false) break;   // a space before an image at the end shows
    if (e2 === true || node.nodeType !== 3 || !node.data) continue;
    if (node.data.charAt(node.data.length - 1) === ' ') node.data = node.data.slice(0, -1);
    break;
  }
}

export function takesLines(el) {
  return el.localName === 'p' || el.localName === 'pre';
}
