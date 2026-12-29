// Where each scope edits: its text in place, its markdown in the page, a field of its own, or not
// at all. A copy of the rules in domain/scopes.mjs, read off the page. Tier III.
import { elementFor, noRevise, scopesOut } from './page.mjs';

// A text scope: an editable scope whose text edits where it sits on the page. One of these
// blocks, holding phrasing content only: text, inline markup, br, img. The rule is textScope in
// domain/scopes.mjs, which refuses an html save anywhere else; these lists are its.
var TEXT_SCOPE = /^(p|h[1-6]|li|dt|dd|td|th|pre|figcaption|caption)$/;
var BLOCK_TAGS = ('address article aside blockquote body details dialog div dl dd dt fieldset figcaption figure ' +
  'footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary ' +
  'table caption colgroup thead tbody tfoot tr th td ul').split(' ');
var NONPROSE_TAGS = 'svg picture video audio canvas iframe embed object math input button select textarea meter progress hr'.split(' ');

// markdownOf(id): the markdown of an editable scope; of anything else, no string.
export function createScopeRules(markdownOf) {
  // Whether the element is an editable scope, one that edits as markdown; the server sent the
  // markdown of each one. Every element targetElement finds is a scope and takes a directive.
  function isScope(id) {
    return typeof markdownOf(id) === 'string';
  }

  // A link is one too when no text scope holds it: a link in a paragraph edits with the paragraph.
  function isTextScope(id) {
    var el = elementFor(id);
    var link = !!el && el.localName === 'a';
    if (!el || !isScope(id) || !(link || TEXT_SCOPE.test(el.localName)) || el.closest('svg') || noRevise(el)) return false;
    var phrasing = Array.prototype.every.call(el.querySelectorAll('*'), function (d) {
      return BLOCK_TAGS.indexOf(d.localName) < 0 && NONPROSE_TAGS.indexOf(d.localName) < 0;
    });
    if (!phrasing || !link) return phrasing;
    for (var a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      if (a.hasAttribute('data-hrv') && isTextScope(a.getAttribute('data-hrv'))) return false;
    }
    return true;
  }

  // An svg label: a <text> holding text alone, an editable scope. In edit mode its text edits in
  // a field laid over it (askLabel in asks.mjs). The rule is svgLabel in domain/scopes.mjs.
  function isLabel(id) {
    var el = elementFor(id);
    return !!el && isScope(id) && el.localName === 'text' && !!el.closest('svg') && el.children.length === 0 && !noRevise(el);
  }

  // An image: in edit mode, its alt and src edit in a popover under it (askImage in asks.mjs).
  function isImage(id) {
    var el = elementFor(id);
    return !!el && isScope(id) && el.localName === 'img' && !noRevise(el);
  }

  // Whether the element has an editing state for edit mode to put it in.
  function hasEditingState(id) {
    return isTextScope(id) || isImage(id) || isLabel(id) || canGoInPage(id);
  }

  // The editable scope's markdown can go in the page, and whether it switches there and back
  // with its text in place. The rules are markdownInPage and switchesPlace in domain/scopes.mjs.
  function canGoInPage(id) {
    var el = elementFor(id);
    return !!el && isScope(id) && !el.closest('svg') && !noRevise(el);
  }

  function canSwitch(id) {
    return isTextScope(id) && canGoInPage(id);
  }

  // What a click on el edits in edit mode: the nearest text scope that holds it, so a link or a
  // span in a paragraph puts the caret in the paragraph; else el, when it is an editable scope
  // whose markdown can stand in the page. An image or an svg label is its own, in a paragraph or
  // not: it edits in a field of its own (askImage, askLabel). Else nothing, and the click opens the box.
  function editScope(el) {
    var hit = el.getAttribute('data-hrv');
    if (isImage(hit) || isLabel(hit)) return hit;
    var out = scopesOut(el);
    for (var i = 0; i < out.length; i++) {
      var id = out[i].getAttribute('data-hrv');
      if (isTextScope(id)) return id;
    }
    var own = el.getAttribute('data-hrv');
    return canGoInPage(own) ? own : null;
  }

  return { isScope, isTextScope, isLabel, isImage, canGoInPage, canSwitch, hasEditingState, editScope };
}
