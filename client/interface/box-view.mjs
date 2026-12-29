// The directive box as you see it: its parts, what they say, the size you drag it to, and its
// place beside its element. Tier III.
import { readBoxSize, saveBoxSize } from './box-size.mjs';
import { isPlaceKey, stepKey } from './keys.mjs';
import { describe, isHidden } from './page.mjs';
import { BOX_MARGIN, BOX_WIDTH, boxSpot, boxWidth, clamp } from './placement.mjs';
import { icon, button, label, fieldAction, fit, typeOver } from './widgets.mjs';

// The box is 320px wide and its fields grow to 240px, until you drag the grip in its corner:
// across for width, down for field height. The directive then holds that height even when short.
// The dragged size holds for every box, across reloads; a double-click on the grip goes back.
var FIELD_MAX = 240;

// One view for every box the tab opens: box is the open one's element, and directive its field;
// null with none open. keys: what keysFor gave.
// ports, what the box asks and what it tells:
//   beside()           what the box sits beside, the element as the page shows it; null while the
//                      box is out of sight
//   schedulePosition() something moved: everything takes its place on the next frame
//   typed()            you typed in the directive, or Clear emptied it
//   close(by)          Done, or a key that closes
//   resolve(), edit()  the buttons
//   switchPlace(), step(dir), moveTo(id)   ⌘/, ⌘> and ⌘<, and a click on the bar
export function createBoxView(layer, keys, ports) {
  const { HINT, CLEAR_KEY, UP_KEY, DOWN_KEY, modeKey } = keys;
  const { schedulePosition } = ports;
  var box = null;           // the open directive box, if any
  var ta = null;            // its directive field
  var headIcon = null, bar = null, clearButton = null, fieldLabel = null, thread = null, row = null, resolve = null, done = null;
  var side = null;          // the side of its element it is on
  var statusTimer = null;
  var boxSize = readBoxSize();   // {width, field}, or null for the usual size

  // ---- its size and its place ----

  function applyBoxSize() {
    if (!box) return;
    box.classList.toggle('hrv-sized', !!boxSize);
    box.style.setProperty('--hrv-field-max', (boxSize ? boxSize.field : FIELD_MAX) + 'px');
    box.querySelectorAll('textarea').forEach(fit);
    positionBox();
  }

  function grip() {
    var g = document.createElement('span');
    g.className = 'hrv-grip';
    g.title = 'Drag to resize the box. Double-click for the usual size.';
    var start = null;
    g.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      var field = boxSize ? boxSize.field : FIELD_MAX;
      start = { x: e.clientX, y: e.clientY, width: box.offsetWidth, field: field };
    });
    g.addEventListener('pointermove', function (e) {
      if (!start) return;
      var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      boxSize = {
        width: Math.round(clamp(start.width + e.clientX - start.x, 240, vw - 2 * BOX_MARGIN)),
        field: Math.round(clamp(start.field + e.clientY - start.y, 56, vh * 0.8))
      };
      applyBoxSize();
    });
    function end() {
      if (!start) return;
      start = null;
      saveBoxSize(boxSize);
    }
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('dblclick', function () {
      boxSize = null;
      saveBoxSize(boxSize);
      applyBoxSize();
    });
    return g;
  }

  function positionBox() {
    var el = box && ports.beside();
    if (!el) return;
    var r = el.getBoundingClientRect();
    if (isHidden(r)) return;
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var w = boxWidth(boxSize ? boxSize.width : BOX_WIDTH, vw);
    box.style.width = w + 'px';
    var spot = boxSpot(r, { width: vw, height: vh }, { width: w, height: box.offsetHeight }, side);
    if (spot.side) side = spot.side;
    box.style.setProperty('--hrv-notch', spot.notch + 'px');
    box.setAttribute('data-side', spot.pointing);

    var origin = layer.getBoundingClientRect();
    box.style.left = spot.left - origin.left + 'px';
    box.style.top = spot.top - origin.top + 'px';
  }

  // ---- what it says ----

  // The box footer's words: the hint, or the save status while one is current.
  function boxStatus(text) {
    if (!box) return;
    var hint = box.querySelector('.hrv-hint');
    clearTimeout(statusTimer);
    hint.textContent = text || HINT;
    hint.className = 'hrv-hint' + (text ? ' hrv-status' : '');
    if (text === 'saved') statusTimer = setTimeout(function () { boxStatus(''); }, 2000);
  }

  // The bar: a step for each of the scopes, hidden when nothing holds the box's element. boxId: the
  // ID of the box's own.
  function showBar(scopes, boxId) {
    bar.textContent = '';
    bar.hidden = scopes.length < 2;
    scopes.forEach(function (el, i) {
      if (i) {
        var sep = document.createElement('span');
        sep.className = 'hrv-up-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '›';
        bar.appendChild(sep);
      }
      var id = el.getAttribute('data-hrv');
      var b = button();
      b.className = 'hrv-up-step';
      b.setAttribute('data-for', id);
      b.setAttribute('tabindex', '-1');   // the keys step; Tab stays on the fields
      b.textContent = el.localName;
      b.title = describe(el);
      if (id === boxId) b.setAttribute('aria-current', 'true');
      // The step takes the old box, and this button, out of the layer: a click handler that
      // hears it after would take it for a click on the page.
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        ports.moveTo(id);
      });
      bar.appendChild(b);
    });
  }

  // The turns, one block each: who said it, then what. A turn {working: true} is the agent's
  // while it works: three green squares and the word.
  function threadView(turns) {
    var view = document.createElement('div');
    view.className = 'hrv-thread';
    turns.forEach(function (turn) {
      var agent = turn.working || turn.agent;
      var div = document.createElement('div');
      div.className = 'hrv-turn' + (agent ? ' hrv-agent' : '');
      var who = document.createElement('span');
      who.className = 'hrv-who';
      who.textContent = agent ? 'agent' : 'you';
      var says = document.createElement('span');
      says.className = 'hrv-says';
      if (turn.working) {
        var dots = document.createElement('span');
        dots.className = 'hrv-dots';
        says.appendChild(dots);
        says.appendChild(document.createTextNode('working'));
      } else says.textContent = turn.text;
      div.appendChild(who);
      div.appendChild(says);
      view.appendChild(div);
    });
    return view;
  }

  // The thread's turns above your field, [{agent, text}] with {working: true} last while the agent
  // works on yours; the field's words, and Resolve beside Done. Scrolled to the end, where the
  // newest turn is. While the agent works, the box's icon is its three squares.
  function showThread(turns, working) {
    var view = turns.length ? threadView(turns) : null;
    headIcon.classList.toggle('hrv-icon-working', working);
    if (thread) thread.remove();
    thread = view;
    if (view) box.insertBefore(view, fieldLabel);
    fieldLabel.firstChild.textContent = view ? 'You' : 'Directive';
    ta.setAttribute('aria-label', view ? 'Your turn' : 'Directive');
    ta.placeholder = view ? 'Add to the thread' : 'Directive for this element';
    clearButton.title = (view ? "Empty the turn you haven't sent" : 'Clear the directive') + ' (' + CLEAR_KEY + ')';
    if (view && !resolve.parentNode) row.insertBefore(resolve, done);
    if (!view && resolve.parentNode) resolve.remove();
    if (view) view.scrollTop = view.scrollHeight;
    schedulePosition();
  }

  // Clear shows only when there is a directive.
  function syncClear() {
    clearButton.hidden = ta.value.trim() === '';
  }

  // ---- its parts ----

  // Edit, then ⌘\, at the top right of the box: a click is ⌘\, edit mode, the box tucked.
  function toEditButton() {
    var b = button();
    b.className = 'hrv-btn hrv-quiet hrv-switch hrv-to-edit';
    b.title = 'Edit this element (' + modeKey() + ')';
    b.textContent = 'Edit ' + modeKey();
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      ports.edit();
    });
    return b;
  }

  // Empty the directive and leave the box open, so the edit goes on.
  function clearDirective() {
    typeOver(ta, '');
  }

  // Tab and Shift-Tab go round the box's fields and buttons in order, Clear, Directive (You, in
  // a thread), Resolve in a thread, Done, and wrap at the ends. Esc is the way out. A hidden
  // action takes no stop.
  function wrapTab(e) {
    if (e.key !== 'Tab' || e.altKey || e.metaKey || e.ctrlKey) return;
    var stops = Array.prototype.filter.call(box.querySelectorAll('textarea, button:not([tabindex="-1"])'), function (s) {
      return !s.hidden;
    });
    var first = stops[0], last = stops[stops.length - 1];
    var at = document.activeElement;
    if (e.shiftKey ? at === first || !box.contains(at) : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }

  // Make the box for the element, out of the page still: show puts it there. edits: the element
  // has an editing state. text: what the directive field holds. The bar and the thread are
  // empty until showBar and showThread.
  function make(el, edits, text) {
    side = null;
    thread = null;
    box = document.createElement('div');
    box.className = 'hrv-box';
    // A screen reader announces the box as a dialog named for its element, and each field by its label.
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', describe(el));

    // The head: the icon, and at the right Edit ⌘\, which puts the element in its editing
    // state: edit mode. An element with no editing state shows no Edit.
    var head = document.createElement('div');
    head.className = 'hrv-head';
    headIcon = icon();
    head.appendChild(headIcon);
    if (edits) head.appendChild(toEditButton());
    box.appendChild(head);
    bar = document.createElement('div');
    bar.className = 'hrv-up';
    bar.title = 'Move the box out to what holds this (' + UP_KEY + ', ' + DOWN_KEY + ' back)';
    box.appendChild(bar);

    ta = document.createElement('textarea');
    ta.className = 'hrv-directive';
    ta.value = text;
    ta.addEventListener('input', function () {
      fit(ta);
      schedulePosition();
      ports.typed();
    });
    // Clear sits on the directive's label line.
    clearButton = fieldAction('Clear', '', clearDirective);
    fieldLabel = label('Directive', clearButton);
    box.appendChild(fieldLabel);
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        ports.close('key');
      } else if (e.key === 'Backspace' && e.altKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        clearDirective();
      } else if (isPlaceKey(e)) {
        e.preventDefault();
        ports.switchPlace();
      } else if (stepKey(e)) {
        e.preventDefault();
        ports.step(stepKey(e));
      } else {
        wrapTab(e);
      }
    });

    var hint = document.createElement('div');
    hint.className = 'hrv-hint';
    hint.textContent = HINT;

    done = button();
    done.className = 'hrv-btn hrv-done';
    done.textContent = 'Done';
    done.title = 'Close the box. Typing saves.';
    done.addEventListener('click', function () { ports.close('done'); });

    row = document.createElement('div');
    row.className = 'hrv-row';
    row.appendChild(hint);
    resolve = button();
    resolve.className = 'hrv-btn';
    resolve.textContent = 'Resolve';
    resolve.title = 'End the thread: remove the directive and its replies';
    resolve.addEventListener('click', function () { ports.resolve(); });
    row.appendChild(done);

    box.appendChild(ta);
    box.appendChild(row);
    box.appendChild(grip());
    // Keep keystrokes in the box away from the page's own shortcuts.
    ['keydown', 'keyup', 'keypress'].forEach(function (type) {
      box.addEventListener(type, function (e) { e.stopPropagation(); });
    });
  }

  // Out of sight, or back in it: you edit the element in edit mode.
  function tuck(on) {
    box.classList.toggle('hrv-tucked', on);
  }

  // The box goes in the layer, at its size and in its place.
  function show() {
    layer.appendChild(box);
    applyBoxSize();
    if (thread) thread.scrollTop = thread.scrollHeight;
    // The box's height changes as its fields grow; placement measures it each time.
    if (window.ResizeObserver) new ResizeObserver(schedulePosition).observe(box);
  }

  function focusDirective() {
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function remove() {
    clearTimeout(statusTimer);
    box.remove();
    box = null;
    ta = null;
  }

  return {
    get box() { return box; },
    get directive() { return ta; },
    make, show, tuck, focusDirective, remove, positionBox, showBar, showThread, syncClear, status: boxStatus,
  };
}
