// The markdown field, which edits in the page where its element sits: the open box's, when its
// scope is an editable one. Tier III.
import { isPlaceKey, stepKey } from './keys.mjs';
import { isCell } from './page.mjs';
import { fit } from './widgets.mjs';

var HIDDEN = 'data-hrv-in-markdown';   // on the element the field stands in for; client.css hides it
var WORN = ['font-family', 'font-size', 'font-style', 'font-weight', 'line-height', 'letter-spacing',
  'color', 'text-align'];
var SPACED = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left'];

// One object for every box: field is the open one's, or null; inPage, whether it is in the page.
// ports, what the field tells:
//   typed(text)      you typed in it
//   composed()       an input method is done composing in it
//   switchPlace(), close(by), step(dir)   ⌘/, Escape or ⌘↵, and ⌘> or ⌘<
export function createMarkdownField(ports) {
  var field = null;
  var inPage = false;       // the open box's markdown field is in the page
  var composing = false;    // an input method is composing in the field: a new value would end that
  var standIn = null;       // the cell that holds the field in a row, while it stands in for a cell

  // A box opens: its scope's field is made, out of the page still.
  // text: the scope's markdown, or null when it is no editable scope, and there is no field.
  function open(text) {
    composing = false;
    field = text === null ? null : makeField(text);
  }

  function makeField(text) {
    var textArea = document.createElement('textarea');
    textArea.className = 'hrv-text';
    textArea.setAttribute('aria-label', 'Markdown');
    textArea.value = text;
    textArea.addEventListener('input', function () {
      fit(textArea);
      ports.typed(textArea.value);
    });
    textArea.addEventListener('compositionstart', function () { composing = true; });
    textArea.addEventListener('compositionend', function () {
      composing = false;
      if (field === textArea) ports.composed();
    });
    // The field is outside the box, so it takes the keys the box would: ⌘/ switches to the
    // text in place, Escape and ⌘↵ end the edit. Its keys stay away from the page's shortcuts.
    ['keydown', 'keyup', 'keypress'].forEach(function (type) {
      textArea.addEventListener(type, function (e) {
        if (!inPage) return;
        e.stopPropagation();
        if (type !== 'keydown') return;
        if (isPlaceKey(e)) {
          e.preventDefault();
          ports.switchPlace();
        } else if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          ports.close('key');
        } else if (stepKey(e)) {
          e.preventDefault();
          ports.step(stepKey(e));
        }
      });
    });
    return textArea;
  }

  // The box is gone, and its field with it.
  function close() {
    if (inPage) leave();
    field = null;
  }

  // The field goes in the page for the element; seat puts it in its place.
  function enter(el) {
    wearElement(field, el);
    if (isCell(el)) {
      standIn = document.createElement(el.localName);
      ['class', 'style', 'colspan', 'rowspan'].forEach(function (a) {
        if (el.hasAttribute(a)) standIn.setAttribute(a, el.getAttribute(a));
      });
      standIn.id = 'hrv-stand-in';   // the tool's own: a swap leaves it be (isTool)
      // The table lays out its columns from its cells' content, and a field's isn't the
      // cell's: the stand-in holds the cell's width, so the columns stay put.
      standIn.style.setProperty('width', el.getBoundingClientRect().width + 'px');
      standIn.style.setProperty('box-sizing', 'border-box');
      standIn.appendChild(field);
    }
    field.id = 'hrv-in-page';
    inPage = true;
  }

  // The field takes the element's box and type: its width, its height as the least, its margins
  // and padding, and its font, so the markdown sits where the text did. In a cell, the stand-in
  // cell has no padding (client.css), and the field takes the cell's padding and fills it, so the
  // text, the column, and the outline stay where they were with the text in place.
  function wearElement(field, el) {
    var cs = getComputedStyle(el);
    var cell = isCell(el);
    WORN.concat(cell ? SPACED.slice(4) : SPACED).forEach(function (p) {
      var v = cs.getPropertyValue(p);
      if (v) field.style.setProperty(p, v);
    });
    var r = el.getBoundingClientRect();
    var width = cell ? el.clientWidth : r.width, height = cell ? el.clientHeight : r.height;
    var inline = /^inline/.test(cs.getPropertyValue('display') || '');
    field.style.setProperty('display', inline ? 'inline-block' : 'block');
    if (width) field.style.setProperty('width', (inline ? Math.max(width, 240) : width) + 'px');
    if (height) field.style.setProperty('min-height', height + 'px');
  }

  // The field sits just before its element, in its stand-in cell for a cell, and the element
  // hides. A save's answer and a swap put in a new element, or move nodes around the field; this
  // puts it back. el: the box's element. spill: the elements its last save made beside it, or null for one gone.
  function seat(el, spill) {
    var seated = standIn || field;
    var typing = document.activeElement === field;
    // The field holds the markdown of its spill too, so the spill hides with the element. A
    // spill can start before it, and the field goes before them all.
    var stoodFor = [el].concat(spill.filter(function (e) {
      return e && e.parentNode === el.parentNode;
    }));
    var first = stoodFor.reduce(function (a, b) {
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? b : a;
    });
    if (seated.nextSibling !== first) first.parentNode.insertBefore(seated, first);
    stoodFor.forEach(function (e) { e.setAttribute(HIDDEN, ''); });
    if (typing && document.activeElement !== field) field.focus({ preventScroll: true });
  }

  // The field leaves the document, and the element shows again.
  function leave() {
    inPage = false;
    field.removeAttribute('id');
    field.removeAttribute('style');
    field.remove();
    if (standIn) standIn.remove();
    standIn = null;
    Array.prototype.forEach.call(document.querySelectorAll('[' + HIDDEN + ']'), function (el) {
      el.removeAttribute(HIDDEN);
    });
  }

  return {
    get field() { return field; },
    get inPage() { return inPage; },
    get composing() { return composing; },
    open, close, enter, seat, leave,
  };
}
