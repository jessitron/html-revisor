// The page the tool sits on: what the server put in it, its elements by ID, which of them a click
// picks, its fields, and moving around in it. Reads and small moves that need nothing kept.
// Tier III.

// What the server put in the page for this tab, in its JSON scripts. ids: theirs, by name. What
// can't be read stays empty.
export function readServed(ids) {
  var script = '#' + ids.directives;
  var served = {
    directives: {}, version: null, threads: {}, bases: {}, markdowns: {}, committed: {}, notices: [],
    replying: !!document.querySelector(script + '[data-replies]'),
    tracing: !!document.querySelector(script + '[data-telemetry]')
  };
  try {
    var data = document.getElementById(ids.directives);
    served.directives = JSON.parse(data.textContent) || {};
    served.version = data.getAttribute('data-version');
    served.threads = JSON.parse(document.getElementById(ids.threads).textContent) || {};
    served.bases = JSON.parse(document.getElementById(ids.bases).textContent) || {};
    served.markdowns = JSON.parse(document.getElementById(ids.markdown).textContent) || {};
    served.committed = JSON.parse(document.getElementById(ids.committed).textContent) || {};
    served.notices = JSON.parse(document.getElementById(ids.notices).textContent) || [];
  } catch (e) { /* a script gone or garbled: the page works as far as it was read */ }
  return served;
}

export function elementFor(id) {
  return document.querySelector('[data-hrv="' + id + '"]');
}

// An agent marks an element data-no-revise: it and all inside it stay the page's. The tool
// leaves their hover and their clicks alone.
export function noRevise(node) {
  return node instanceof Element && !!node.closest('[data-no-revise]');
}

// The scope a click picks: the nearest element with an ID, never html or body, and none in a
// data-no-revise element. A table row has an ID, for its notice, and is no scope: a click on it
// picks the table. A field is no scope either: a click in it types.
export function targetElement(node) {
  if (!(node instanceof Element) || noRevise(node) || isField(node)) return null;
  var el = node.closest('[data-hrv]:not(tr)');
  if (!el || el === document.documentElement || el === document.body) return null;
  return el;
}

export const SPACE = /[ \t\n\r\f]+/g;   // the whitespace HTML collapses; not U+00A0

// What the box and its bar call the element: its tag, then the start of its text.
// An element with no text falls back to its alt, aria-label, or title.
export function describe(el) {
  var text = (el.textContent || '').replace(SPACE, ' ').trim() ||
    el.getAttribute('alt') || el.getAttribute('aria-label') || el.getAttribute('title') || '';
  if (text.length > 80) text = text.slice(0, 80);
  return el.localName + (text ? ' · ' + text : '');
}

export function isHidden(rect) {
  return rect.width === 0 && rect.height === 0;
}

export function isCell(el) {
  return el.localName === 'td' || el.localName === 'th';
}

export function follows(a, b) {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

// Whether a comes before b among the changes: in document order, except an element comes after
// every element inside it. You read the changed parts, then the change around them.
export function innerFirst(a, b) {
  if (a.contains(b)) return false;
  if (b.contains(a)) return true;
  return follows(a, b);
}

// The scopes from el outward: el, then each element with an ID that holds it, short of body.
export function scopesOut(el) {
  var out = [];
  for (var a = el; a && a.nodeType === 1 && a !== document.body && a !== document.documentElement; a = a.parentNode) {
    if (a.hasAttribute('data-hrv') && a.localName !== 'tr') out.push(a);
  }
  return out;
}

// The IDs of the element's ancestors, nearest first; not a table row, which is no scope.
export function ancestorIds(id) {
  var ids = [], el = elementFor(id);
  for (var a = el && el.parentNode; a && a.nodeType === 1; a = a.parentNode) {
    if (a.hasAttribute('data-hrv') && a.localName !== 'tr') ids.push(a.getAttribute('data-hrv'));
  }
  return ids;
}

// ---- fields ----

// A field (an input, textarea, or select; domain/fields.mjs says which) and its label are the
// page's to click.
var FIELD = 'input:not([type="button" i], [type="submit" i], [type="reset" i], [type="image" i], [type="hidden" i], [type="file" i], [type="password" i]), textarea, select';

export function isField(node) {
  if (!(node instanceof Element)) return false;
  var label = node.closest('label');
  return !!node.closest(FIELD) || !!(label && label.querySelector(FIELD));
}

// A field of the page's that saves. inLayer(node): whether a node is in the tool's own layer.
export function isPageField(t, inLayer) {
  return t instanceof Element && !inLayer(t) && t.matches(FIELD) && t.hasAttribute('data-hrv');
}

// A field you type in, whose edits the change event is late for: not a tick, not a pick.
export function isTyped(el) {
  return !!el && el.localName !== 'select' && !/^(checkbox|radio)$/i.test(el.getAttribute('type') || '');
}

// The field's value, in the shape the server takes.
export function fieldValue(el) {
  var type = (el.getAttribute('type') || '').toLowerCase();
  if (el.localName === 'input' && (type === 'checkbox' || type === 'radio')) return !!el.checked;
  if (el.localName === 'select' && el.multiple) {
    return Array.prototype.filter.call(el.options, function (o) { return o.selected; }).map(function (o) { return o.value; });
  }
  return el.value;
}

// ---- links, scrolling, focus ----

// Where a ⌘-click (Ctrl-click elsewhere) goes when it lands on a link to a place in this page,
// or null. A new tab of the same page is no use. Links to other pages keep the browser's new
// tab, and Shift or Option keep their meanings.
export function placeInPage(e) {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return null;
  var link = e.target instanceof Element && e.target.closest('a[href]');
  if (!link) return null;
  var url = URL.parse(link.getAttribute('href'), document.baseURI);
  return url && url.hash && url.href.split('#')[0] === location.href.split('#')[0] ? url.href : null;
}

// An element that fits the window scrolls to its middle. A taller one scrolls to its top, with
// room above for its crop marks, so you see where it starts and not its middle.
var SCROLL_ROOM = 48;

export function scrollToShow(el) {
  var rect = el.getBoundingClientRect();
  if (rect.height <= window.innerHeight - 2 * SCROLL_ROOM) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  window.scrollTo({ top: rect.top + window.scrollY - SCROLL_ROOM, behavior: 'smooth' });
}

// Focus goes back to the element the box was for, as a dialog gives it back to what opened it,
// so Tab goes on from there. An element that can't take focus (a p, a section) holds
// tabindex=-1 until focus leaves it, so the page keeps no mark.
export function returnFocus(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (document.activeElement === el) return;
  el.setAttribute('tabindex', '-1');
  el.addEventListener('blur', function drop() {
    el.removeAttribute('tabindex');
    el.removeEventListener('blur', drop);
  });
  el.focus({ preventScroll: true });
}
