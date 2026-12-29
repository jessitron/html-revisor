// The fields that ask: for a link's address under the text, for an image's attributes in a
// popover, for a label's words laid over it. Each tells what you gave it through a port. Tier III.
import { toDirectiveButton } from './editing-tag.mjs';
import { SPACE } from './page.mjs';
import { selectKept } from './selection.mjs';

var IMAGE_FIELDS = [['alt', 'Alt text', 'What the image shows'], ['src', 'Source', 'picture.png or https://…']];
var RELABEL = 'data-hrv-relabel';   // on the label a field lies over; client.css hides it

// layerOrigin: from createLayer. modeKey(): what the key that switches the mode is called here.
// ports, what the fields ask and what they tell:
//   inPlace(el)       whether the element's text is still in place
//   element()         the open box's element, or null
//   link(href, at)    the address for the selection kept, '' to take the link off
//   hostLink(el, href)   the address of a link that is a text scope of its own, set on it already
//   attributes(changed)  the image's attributes that changed, set on it already
//   label(text)       the label's words, set on it already
//   changed()         a field for an image or a label came or went
//   close(by)         a key, or a click away, closes the box
//   direct()          to directive mode
export function createAsks({ layer, layerOrigin }, modeKey, ports) {
  var linkAsk = null;       // the field asking for a link's address, while it shows
  var ask = null;           // {holder, commit}: the field an image or a label edits in, while it shows
  var measure = null;       // a canvas, to measure a label's words on

  // ---- a link's address ----

  // ⌘K links the selected text: a field under the text asks for the address. Enter wraps the
  // selection in <a href>; in a link already, the field holds its address, Enter changes it, and
  // an empty one takes the link off. Escape, or a click away, leaves the text as it was. A link
  // takes text from one parent: a selection across a mark's edge makes none.
  // el: the text in place. at: the selection kept (selectionIn). was: the address of the link it is in, or ''.
  function askLink(el, at, was) {
    dropLinkAsk();
    var holder = document.createElement('div');
    holder.className = 'hrv-link-ask';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Link to: https://… or page.html#id';
    input.setAttribute('aria-label', 'Link address');
    input.value = was;
    holder.appendChild(input);
    var back = function () {
      dropLinkAsk();
      if (!ports.inPlace(el)) return;
      el.focus({ preventScroll: true });
      selectKept(el, at);
    };
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var href = input.value.trim();
        back();
        if (ports.inPlace(el)) ports.link(href, at);
      }
    });
    input.addEventListener('blur', function () { if (linkAsk === holder) dropLinkAsk(); });
    layer.appendChild(holder);
    linkAsk = holder;
    var rect = el.getBoundingClientRect(), o = layerOrigin();
    holder.style.left = rect.left + window.scrollX - o.x + 'px';
    holder.style.top = rect.bottom + window.scrollY - o.y + 4 + 'px';
    input.focus();
  }

  function dropLinkAsk() {
    if (!linkAsk) return;
    var was = linkAsk;
    linkAsk = null;
    was.remove();
  }

  // ⌘K in a link that is a text scope of its own: the field asks for the link's own address.
  // Enter sets it (an attributes save); an empty one changes nothing, as the link is the scope.
  function askHostLink(el) {
    dropLinkAsk();
    var holder = document.createElement('div');
    holder.className = 'hrv-link-ask';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Link to: https://… or page.html#id';
    input.setAttribute('aria-label', 'Link address');
    input.value = el.getAttribute('href') || '';
    holder.appendChild(input);
    var back = function () {
      dropLinkAsk();
      if (ports.inPlace(el)) el.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var href = input.value.trim();
        back();
        if (!ports.inPlace(el) || !href || href === el.getAttribute('href')) return;
        el.setAttribute('href', href);
        ports.hostLink(el, href);
      }
    });
    input.addEventListener('blur', function () { if (linkAsk === holder) dropLinkAsk(); });
    layer.appendChild(holder);
    linkAsk = holder;
    var rect = el.getBoundingClientRect(), o = layerOrigin();
    holder.style.left = rect.left + window.scrollX - o.x + 'px';
    holder.style.top = rect.bottom + window.scrollY - o.y + 4 + 'px';
    input.focus();
  }

  // ---- an image's attributes and an svg label's text ----
  // In edit mode an image or an svg label edits in a field of its own as its box opens tucked.
  // An image: a popover under it holds its alt and src. A label: a field laid over it at its
  // drawn size, in its font, aligned as its text-anchor says, and the label hides under it, so
  // you type into the drawing. Enter saves and closes the box, a click away saves and closes it
  // too, and Escape closes it with the element as it was. ⌘\, or the ✎ ⌘\ on the label's tag or
  // in the image's popover, saves what the field holds and shows the box.
  function dropAsk() {
    if (!ask) return;
    var was = ask;
    ask = null;
    was.holder.remove();
    Array.prototype.forEach.call(document.querySelectorAll('[' + RELABEL + ']'), function (el) {
      el.removeAttribute(RELABEL);
    });
    ports.changed();
  }

  // A field's keys stay away from the page. Focus leaving the holder for the page is a click away.
  function askKeys(holder, input) {
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        dropAsk();
        ports.close('key');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        ports.close('key');
      }
    });
    ['keyup', 'keypress'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    input.addEventListener('blur', function () {
      setTimeout(function () {
        if (ask && ask.holder === holder && !holder.contains(document.activeElement)) ports.close('click away');
      }, 0);
    });
  }

  // el: the image.
  function askImage(el) {
    dropAsk();
    var holder = document.createElement('div');
    holder.className = 'hrv-ask hrv-image-ask';
    var inputs = {};
    IMAGE_FIELDS.forEach(function (f) {
      var row = document.createElement('label');
      var name = document.createElement('span');
      name.textContent = f[1];
      var input = document.createElement('input');
      input.type = 'text';
      input.name = f[0];
      input.placeholder = f[2];
      input.value = el.getAttribute(f[0]) || '';
      row.appendChild(name);
      row.appendChild(input);
      holder.appendChild(row);
      askKeys(holder, input);
      inputs[f[0]] = input;
    });
    var foot = document.createElement('div');
    foot.className = 'hrv-ask-foot';
    foot.appendChild(toDirectiveButton(modeKey, ports.direct));
    holder.appendChild(foot);
    ask = { holder: holder, commit: function () {
      var img = ports.element(), changed = {}, any = false;
      dropAsk();
      if (!img) return;
      IMAGE_FIELDS.forEach(function (f) {
        var n = f[0], v = n === 'src' ? inputs[n].value.trim() : inputs[n].value;
        if ((n === 'src' && !v) || v === (img.getAttribute(n) || '')) return;
        changed[n] = v;
        any = true;
      });
      if (!any) return;
      for (var n in changed) img.setAttribute(n, changed[n]);
      ports.attributes(changed);
    } };
    layer.appendChild(holder);
    var rect = el.getBoundingClientRect(), o = layerOrigin();
    holder.style.left = rect.left + window.scrollX - o.x + 'px';
    holder.style.top = rect.bottom + window.scrollY - o.y + 4 + 'px';
    inputs.alt.focus();
    ports.changed();
  }

  // el: the label.
  function askLabel(el) {
    dropAsk();
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'hrv-ask hrv-label-ask';
    input.setAttribute('aria-label', 'Label');
    var was = el.textContent;
    input.value = was;
    ask = { holder: input, commit: function () {
      var label = ports.element(), text = input.value;
      dropAsk();
      if (!label || text === was || text.replace(SPACE, '') === '') return;
      label.textContent = text;
      ports.label(text);
    } };
    askKeys(input, input);
    input.addEventListener('input', function () { layOver(input, el); });
    layer.appendChild(input);
    layOver(input, el);
    el.setAttribute(RELABEL, '');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    ports.changed();
  }

  // The field takes the label's drawn type: its font at the size the drawing scales it to, and
  // its fill. It grows from the label's anchor: start at the left, middle from the center, end
  // at the right.
  function layOver(input, el) {
    var cs = getComputedStyle(el), r = el.getBoundingClientRect(), o = layerOrigin();
    var ctm = el.getScreenCTM ? el.getScreenCTM() : null;
    var scale = ctm ? Math.sqrt(ctm.a * ctm.a + ctm.b * ctm.b) : 1;
    var size = (parseFloat(cs.getPropertyValue('font-size')) || 16) * scale;
    var font = [cs.getPropertyValue('font-style'), cs.getPropertyValue('font-weight'), size + 'px', cs.getPropertyValue('font-family') || 'sans-serif'].filter(Boolean).join(' ');
    input.style.setProperty('font', font);
    var fill = cs.getPropertyValue('fill');
    if (/^(rgb|#)/.test(fill)) input.style.setProperty('color', fill);
    if (!measure) measure = document.createElement('canvas');
    var ctx = measure.getContext ? measure.getContext('2d') : null;
    if (ctx) ctx.font = font;
    var wide = ctx ? ctx.measureText(input.value).width : input.value.length * size * 0.6;
    var width = Math.max(wide, size * 2) + size / 2;
    var anchor = cs.getPropertyValue('text-anchor') || el.getAttribute('text-anchor') || 'start';
    var x = anchor === 'middle' ? r.left + r.width / 2 - width / 2 : anchor === 'end' ? r.right - width : r.left;
    input.style.setProperty('text-align', anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left');
    input.style.setProperty('width', width + 'px');
    input.style.setProperty('height', Math.max(r.height, size) + 'px');
    input.style.setProperty('left', x + window.scrollX - o.x + 'px');
    input.style.setProperty('top', r.top + window.scrollY - o.y + 'px');
  }

  // What the image's or the label's field holds saves, and the field goes.
  function commit() {
    if (ask) ask.commit();
  }

  return {
    get asking() { return !!ask; },
    askLink, askHostLink, dropLinkAsk, askImage, askLabel, commit, dropAsk,
  };
}
