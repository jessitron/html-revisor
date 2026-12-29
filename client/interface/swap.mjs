// Putting the server's HTML in the page in place of what is there: parsing it where it goes, and
// moving in the elements the tab already has. Tier III.
//
// kept: {id: element}, the tab's own. keep: the pattern of the comment that stands for one of
// them, its ID in the first group. textEl: the element whose text is in place, or null.
// isTool(node): whether a node of the body is the tool's own.
import { sameField } from './page.mjs';

// A template parses as HTML, where an SVG <text> is an unknown element that doesn't draw.
// Inside an SVG, parse in the parent's context so new elements land in its namespace.
var SVG_NS = 'http://www.w3.org/2000/svg';
export function fragmentFor(el, html) {
  var parent = el.parentNode;
  if (parent && parent.namespaceURI === SVG_NS) {
    var range = document.createRange();
    range.selectNode(el);
    return range.createContextualFragment(html);
  }
  var tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
}

// The fragment goes where the first of the elements was; they and everything between them go.
export function replaceRun(els, fragment) {
  var first = els[0], last = els[0];
  els.forEach(function (e) {
    if (e.parentNode !== first.parentNode) return;
    if (first.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING) first = e;
    if (last.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) last = e;
  });
  while (first !== last && first.nextSibling && first.nextSibling !== last) first.parentNode.removeChild(first.nextSibling);
  if (first !== last) last.remove();
  first.replaceWith(fragment);
}

export function firstElement(fragment) {
  for (var n = fragment.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) return n;
  return null;
}

// A browser's template drops a <body> tag and keeps what's in it; a parser that keeps it
// gives the body element.
export function bodyContent(fragment) {
  var only = firstElement(fragment);
  return only && only.localName === 'body' ? only : fragment;
}

// A comment stands for each of the outermost elements the tab has as the fragment does, own(id).
export function keepOwn(fragment, own, keepName) {
  Array.prototype.forEach.call(fragment.querySelectorAll('[data-hrv]'), function (el) {
    var id = el.getAttribute('data-hrv');
    if (own(id) && fragment.contains(el)) el.parentNode.replaceChild(document.createComment(keepName + ' ' + id), el);
  });
}

// The page's fields in the fragment that the tab has too: a comment stands for each, as for an
// element the tab has unchanged, and what the file says of it comes back: [{own, file}], for
// becomeField (page.mjs). So a field you are in is never replaced.
export function fieldsToTake(fragment, kept, keepName) {
  var fields = [];
  Array.prototype.forEach.call(fragment.querySelectorAll('[data-hrv]'), function (el) {
    var id = el.getAttribute('data-hrv');
    if (!kept[id] || !sameField(kept[id], el)) return;
    fields.push({ own: kept[id], file: el });
    el.parentNode.replaceChild(document.createComment(keepName + ' ' + id), el);
  });
  return fields;
}

function keepOf(node, keep) {
  var m = node.nodeType === 8 && keep.exec(node.data);
  return m ? m[1] : null;
}

function keepsIn(root, keep) {
  var found = [];
  (function walk(n) {
    for (var c = n.firstChild; c; c = c.nextSibling) {
      if (keepOf(c, keep)) found.push(c);
      else if (c.nodeType === 1) walk(c);
    }
  })(root);
  return found;
}

// The swap would change the box's element, or something in it, or leave it out of the page.
export function destroys(el, root, boxEl, kept, keep) {
  if (el === boxEl || boxEl.contains(el)) return true;
  if (!el.contains(boxEl)) return false;
  return !keepsIn(root, keep).some(function (c) {
    var k = kept[keepOf(c, keep)];
    return k && k.contains(boxEl);
  });
}

// The swap's content goes in. Keeps become the tab's own elements. An element whose tag and
// attributes are the same keeps its node and takes new children, and children already in
// place don't move, so the page doesn't jump; body always does this.
export function swapOne(el, root, kept, keep, textEl, isTool) {
  var children = root.nodeType === 1 && el !== document.body && !sameElement(el, root, textEl) ? null : Array.prototype.slice.call(root.childNodes);
  keepsIn(root, keep).forEach(function (c) {
    if (children && c.parentNode === root) return;
    var k = kept[keepOf(c, keep)];
    if (k) c.parentNode.replaceChild(k, c);
    else c.parentNode.removeChild(c);
  });
  if (!children) return el.parentNode.replaceChild(root, el);
  setChildren(el, children.map(function (c) { return keepOf(c, keep) ? kept[keepOf(c, keep)] : c; }).filter(Boolean), isTool);
}

// The tab's element a against the file's b. A tabindex the tab lent for focus (returnFocus)
// isn't the file's, nor is the contenteditable of text in place.
function sameElement(a, b, textEl) {
  var lent = a === document.activeElement && a.getAttribute('tabindex') === '-1' && !b.hasAttribute('tabindex') ? 1 : 0;
  if (a === textEl && !b.hasAttribute('contenteditable')) lent++;
  if (a.localName !== b.localName || a.attributes.length - lent !== b.attributes.length) return false;
  for (var i = 0; i < b.attributes.length; i++) {
    if (a.getAttribute(b.attributes[i].name) !== b.attributes[i].value) return false;
  }
  return true;
}

function setChildren(parent, nodes, isTool) {
  var wanted = new Set(nodes);
  Array.prototype.slice.call(parent.childNodes).forEach(function (n) {
    if (!wanted.has(n) && !isTool(n)) parent.removeChild(n);
  });
  var at = parent.firstChild;
  nodes.forEach(function (n) {
    if (at === n) { at = n.nextSibling; return; }
    parent.insertBefore(n, at);
  });
}

// The IDs whose base and markdown stay as the tab had them: in a held swap, and around it.
export function keepBasesOf(held) {
  var stale = {};
  held.forEach(function (el) {
    Array.prototype.forEach.call(el.querySelectorAll('[data-hrv]'), function (e) { stale[e.getAttribute('data-hrv')] = true; });
    for (var a = el; a && a.nodeType === 1; a = a.parentNode) if (a.hasAttribute('data-hrv')) stale[a.getAttribute('data-hrv')] = true;
  });
  return stale;
}
