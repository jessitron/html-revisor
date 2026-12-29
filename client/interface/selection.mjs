// The selection and the caret in an element whose text is in place, and the spots a caret can go
// to. A spot is a place in a text: {text, at, markdown}, where text is an element's text as the
// page has it or a scope's markdown, and at is an offset in it. Tier III.
import { inOrder, nodeAt, pathTo } from './rich-text.mjs';

// The selection in the text, where a field outside it can keep it: paths from the element.
export function selectionIn(el) {
  var sel = window.getSelection && window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  var r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  return { start: pathTo(r.startContainer, el), startOffset: r.startOffset,
    end: pathTo(r.endContainer, el), endOffset: r.endOffset, collapsed: r.collapsed };
}

// The selection kept (selectionIn) comes back to the element, if its text still has those places.
export function selectKept(el, at) {
  var start = nodeAt(el, at.start), end = nodeAt(el, at.end);
  if (!start || !end || !document.createRange) return;
  var range = document.createRange();
  range.setStart(start, at.startOffset);
  range.setEnd(end, at.endOffset);
  var sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// The new content in place of the old, as one edit the browser's undo takes back.
export function putContent(el, html) {
  var sel = window.getSelection && window.getSelection();
  var done = false;
  if (sel && document.createRange) {
    var all = document.createRange();
    all.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(all);
    el.setAttribute('contenteditable', 'true');
    try { done = document.execCommand('insertHTML', false, html); } catch (err) { done = false; }
    el.setAttribute('contenteditable', 'plaintext-only');
  }
  if (done) return;
  el.innerHTML = html;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

// How much of the element's text comes before a DOM position. An edit that moves no words, such as
// a mark made or taken off, leaves this as it was, whatever nodes the text is in after.
export function textBefore(el, node, offset) {
  var next = node.nodeType === 3 ? node : node.childNodes[offset], at = node.nodeType === 3 ? offset : 0;
  var nodes = inOrder(el), end = next ? nodes.indexOf(next) : nodes.length;
  // At the end of an element, the next node is the first one after it.
  if (!next && node !== el) for (end = nodes.indexOf(node) + 1; end < nodes.length && node.contains(nodes[end]);) end++;
  nodes.slice(0, end).forEach(function (n) { if (n.nodeType === 3) at += n.data.length; });
  return at;
}

// Select the element's text from one place in it to another (textBefore). Where a place falls
// between two nodes, the selection takes in the least: it starts in the second, and ends in the first.
export function selectText(el, from, to) {
  var sel = window.getSelection && window.getSelection();
  if (!sel || !document.createRange) return;
  var start = null, end = null, at = 0;
  inOrder(el).forEach(function (n) {
    if (n.nodeType !== 3 || !n.data) return;
    var after = at + n.data.length;
    if (!end && to <= after) end = { node: n, offset: to - at };
    if (!start && from < after) start = { node: n, offset: from - at };
    at = after;
  });
  if (!end) return;
  if (from === to || !start) start = end;
  var range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

// The element's text nodes, each with its place in the element's text. A newline parts them,
// so words in two blocks, or on two sides of a mark, stay two.
export function textRuns(el) {
  var runs = [], at = 0;
  inOrder(el).forEach(function (n) {
    if (n.nodeType !== 3 || n.parentNode.closest('style, script, svg')) return;
    runs.push({ node: n, start: at, end: at + n.data.length });
    at += n.data.length + 1;
  });
  return runs;
}

export function textOf(runs) {
  return runs.map(function (r) { return r.node.data; }).join('\n');
}

// The spot of a DOM position (a node and an offset in it) in the element's text, or null.
export function spotOf(el, node, offset) {
  if (!node || !el.contains(node)) return null;
  var runs = textRuns(el), text = textOf(runs), at = text.length;
  if (node.nodeType === 3) {
    var run = runs.filter(function (r) { return r.node === node; })[0];
    if (!run) return null;
    at = run.start + offset;
  } else {
    // Between an element's children: the start of the first text from there on.
    var child = node.childNodes[offset];
    var next = runs.filter(function (r) {
      if (child) return r.node === child || child.compareDocumentPosition(r.node) & Node.DOCUMENT_POSITION_FOLLOWING;
      return !node.contains(r.node) && node.compareDocumentPosition(r.node) & Node.DOCUMENT_POSITION_FOLLOWING;
    })[0];
    if (next) at = child ? next.start : Math.max(0, next.start - 1);
  }
  return { text: text, at: at, markdown: false };
}

// The spot under a click in the element. Take it before the page changes: a box that closes
// can move what was under the point.
export function spotUnder(el, x, y) {
  if (document.caretPositionFromPoint) {
    var pos = document.caretPositionFromPoint(x, y);
    return pos && spotOf(el, pos.offsetNode, pos.offset);
  }
  var range = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
  return range ? spotOf(el, range.startContainer, range.startOffset) : null;
}

// The caret at the end of the element's text, where focus lands when the text comes back.
export function caretAtEnd(el) {
  el.focus({ preventScroll: true });
  var sel = window.getSelection && window.getSelection();
  if (!sel || !document.createRange) return;
  var range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}
