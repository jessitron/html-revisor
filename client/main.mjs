// html-revisor's client: the wiring. The server joins this module, and those it imports, into the
// one script of each page it serves. It reads what the server put in the page, makes each part,
// connects them through their ports, adds the page's listeners, and starts. Tier I.
//
// Directives live in the file on disk. The tab changes them and the content with PUTs, tells the
// server when a box closes (Done) with a POST, and hears on an event stream that the file
// changed, and catches up.
import { PAGE_DATA, SPANS_PATH, CHANGE_EVENT, NOTICES_EVENT } from '../domain/protocol.mjs';
import { createAnswers } from './answers.mjs';
import { createBox } from './box.mjs';
import { createEditing } from './editing.mjs';
import { createStepping } from './stepping.mjs';
import { createBoxSession } from './domain/box-session.mjs';
import { createNotices } from './domain/notices.mjs';
import { createPageCopy } from './domain/page-copy.mjs';
import { createSaveQueue } from './domain/save-queue.mjs';
import { createBoxView } from './interface/box-view.mjs';
import { createDetails } from './interface/details.mjs';
import { createDocket } from './interface/docket.mjs';
import { getState, hearEvents, postAck, postDone, putChange } from './interface/gateway.mjs';
import { keysFor, isModeKey, typingSomewhere } from './interface/keys.mjs';
import { createLayer } from './interface/layer.mjs';
import { createMarks } from './interface/marks.mjs';
import {
  readServed, elementFor, noRevise, targetElement, ancestorIds, isField, isPageField, isTyped, fieldValue, servedValue, placeInPage,
} from './interface/page.mjs';
import { createScopeRules } from './interface/scope-rules.mjs';
import { spotUnder } from './interface/selection.mjs';
import { clock, createSpans } from './interface/spans.mjs';

const keys = keysFor(navigator.platform);

var served = readServed(PAGE_DATA);
var copy = createPageCopy(served);

// The open box's session: which element it is for, and what happened there while it was open.
// One object, whichever box is open.
var session = createBoxSession(copy, { replying: served.replying, tagOf: function (id) {
  var el = elementFor(id);
  return el && el.localName;
} });

// What changed since you last saw it.
var notices = createNotices(served.notices, { holds: function (outer, inner) {
  var el = elementFor(inner), around = elementFor(outer);
  return !!el && !!around && around !== el && around.contains(el);
} });

const { startSpan, addEvent, setText, endSpan, flushSpans } = createSpans(SPANS_PATH, served.tracing);

// What the tab has to say to the server, in turn.
var queue = createSaveQueue(copy, {
  server: { put: putChange, done: postDone, ack: postAck, state: getState },
  clock: {
    now: clock,
    later: function (f, ms) { return setTimeout(f, ms); },
    cancel: function (timer) { clearTimeout(timer); }
  },
  trace: { start: startSpan, text: setText, end: endSpan },
  page: {
    has: function (id) { return !!elementFor(id); },
    ancestorsOf: ancestorIds,
    fieldValue: function (id) { return fieldValue(elementFor(id)); },
    servedValue: function (id) { return servedValue(elementFor(id)); },
    isTyped: function (id) { return isTyped(elementFor(id)); },
    tagOf: function (id) { return elementFor(id).localName; },
    htmlOf: function (id) { return elementFor(id).outerHTML; },
    boxOpen: function () { return !!view.box; }
  },
  told: {
    answered: function (change, data, body) { answers.answered(change, data, body); },
    settled: function (change) { answers.settled(change); },
    caughtUp: function (state, retry) { return answers.applyState(state, retry); },
    refused: refused, acked: acked,
    problem: function (text) { docket.showProblem(text); }, status: function (text) { view.status(text); }
  }
});

// The layer's children stand in the order they are made: the hover crop, the selected crop, the
// tip, the docket, then markers, check tiles, and notices' crops as they come, and last the open
// box's editing tag and the box. With the same z-index (client.css), the later one is on top. So
// the marks are made before the docket.
const { layer, inLayer, isTool, layerOrigin, makeCrop, positionCrop } = createLayer();

// What the tool shows beside and around the page's elements.
var marks = createMarks({ layer, layerOrigin, makeCrop, positionCrop }, {
  boxElement: function () { return elementFor(session.id); },
  shownAs: function (id) { return editing.shownAs(id); }, lastSaid: copy.lastSaid, because: notices.becauseOf,
  opened: function (id) {
    stepping.startFrom(id);
    if (!editing.directing) editing.setDirecting(true);
    box.openBox(id);
  },
  seen: ackNotice
});

var stepping = createStepping(copy, marks, {
  boxOpen: function () { return !!view.box; }, closeBox: function (by) { box.closeBox(by); }, ackNotice: ackNotice
});

var docket = createDocket(layer, keys.modeKey, {
  update: updateDocket,
  switchMode: function () { editing.setDirecting(!editing.directing); },
  step: stepping.stepRow, firstReply: stepping.firstReply, firstChange: stepping.firstChange,
  seenAll: function () { ackNotice('all'); }
});

var rules = createScopeRules(function (id) { return copy.markdowns[id]; });

// The open box as you see it.
var view = createBoxView(layer, keys, {
  beside: function () { return session.tucked ? null : editing.shownAs(session.id); },
  schedulePosition: schedulePosition,
  typed: function () { box.typed(); },
  close: function (by) { box.closeBox(by); },
  resolve: function () { box.resolveThread(); },
  edit: function () { editing.setDirecting(false); },
  switchPlace: function () { editing.switchPlace(); },
  step: function (dir) { box.stepScope(dir); },
  moveTo: function (id) { box.moveBox(id); }
});

// What you edit in the page.
var editing = createEditing(copy, queue, {
  layer: { layer, layerOrigin }, keys: keys, session: session, view: view, rules: rules,
  box: {
    closeBox: function (by) { box.closeBox(by); },
    stepScope: function (dir) { box.stepScope(dir); },
    syncActions: function () { box.syncActions(); }
  },
  takeHeld: function () { answers.takeHeld(); },
  syncMarker: syncMarker, updateDocket: updateDocket, scheduleSave: scheduleSave, schedulePosition: schedulePosition
});

var box = createBox(copy, queue, {
  session: session, view: view, editing: editing, marks: marks, trace: { startSpan, addEvent },
  hasEditingState: rules.hasEditingState, setDirective: setDirective, syncMarker: syncMarker, scheduleSave: scheduleSave,
  showProblem: docket.showProblem
});

// The page's <details>, open and shut as you left them.
var details = createDetails(location.pathname);

// What the server says goes into the page.
var answers = createAnswers(copy, queue, {
  session: session, view: view, box: box, editing: editing,
  marks: {
    syncMarker: syncMarker, syncNotices: syncNotices,
    marked: marks.marked,
    moved: stepping.moved,
    dropGone: marks.dropGone
  },
  docket: {
    updateDocket: updateDocket, showProblem: docket.showProblem, notice: session.notice, replyArrived: docket.replyArrived,
    showNotice: function () { docket.showNotice(session.notice()); }
  },
  setDirective: setDirective, scheduleSave: scheduleSave, schedulePosition: schedulePosition,
  setText: setText, inLayer: inLayer, isTool: isTool, asLeft: details.dress
});

// ---- the page's listeners ----
// From here on, the order they are added in is behavior: two that hear one event at the same
// place run in that order. In the test tab, which has no capture phase, it is the whole order.
// Editing and stepping make handlers and add none themselves, so the order is all in this file.

// ---- hover ----

// Over a marker, a check tile, or a scope on the box's bar, its element shows crop marks too.
document.addEventListener('mouseover', function (e) {
  if (!inLayer(e.target)) { marks.setHover(targetElement(e.target)); return; }
  var marker = e.target.closest('.hrv-marker, .hrv-seen, .hrv-up-step');
  marks.setHover(marker ? elementFor(marker.getAttribute('data-for')) : null);
}, true);

document.addEventListener('mouseout', function (e) {
  if (!e.relatedTarget) marks.setHover(null);
}, true);

// A tip from stepping stays until the next click.
document.addEventListener('mousedown', marks.hideTip, true);

// ---- notices ----

// Take the server's notices, and mark what they name.
function syncNotices(list) {
  notices.hear(list);
  marks.syncNotices(notices.list);
  updateDocket();
}

// Ack: you've seen it. id 'all' acks every notice. It takes its turn with the saves.
function ackNotice(id) {
  notices.ack(id);
  syncNotices(notices.heard);
  queue.addAck(id);
}

// An ack is over. now: the server's notices, or null when it hasn't seen the ack, and the mark
// comes back.
function acked(id, now) {
  notices.settle(id);
  syncNotices(now || notices.heard);
}

// ---- places ----

function positionAll() {
  marks.positionMarkers();
  marks.positionNotices();
  view.positionBox();
  editing.positionTag();
  marks.positionSelected(view.box ? editing.shownAs(session.id) : null);
  marks.positionHover();
}

var frame = 0;
function schedulePosition() {
  if (frame) return;
  frame = requestAnimationFrame(function () {
    frame = 0;
    positionAll();
  });
}

// Make the element's marker match its thread, or its lack of one.
function syncMarker(id) {
  marks.syncMarker(id, copy.hasThread(id) ? { fresh: copy.isNewReply(id), working: session.isWorking(id) } : null);
}

window.addEventListener('scroll', schedulePosition, { passive: true });
window.addEventListener('resize', schedulePosition);
if (window.ResizeObserver) new ResizeObserver(schedulePosition).observe(document.body);

// ---- the docket ----

function updateDocket() {
  docket.render({
    directives: stepping.directiveCount(), newReplies: stepping.newReplyCount(), changes: marks.noticeElements().length,
    directing: editing.directing, typingUnsaved: queue.typingUnsaved()
  });
}

// A details opens or shuts: the event doesn't bubble, so it is heard in capture.
document.addEventListener('toggle', function (e) { details.turned(e.target); }, true);

// ---- keys and clicks on the page ----

// ⌘\ in capture, so it reaches here from the box, the markdown field, and an image's or a
// label's field, which keep their keys from the page.
document.addEventListener('keydown', function (e) {
  if (!isModeKey(e) || e.isComposing) return;
  e.preventDefault();
  e.stopPropagation();
  editing.setDirecting(!editing.directing);
}, true);

// m switches the mode, unless you're typing somewhere or hold a modifier: a page key, as c and
// d are. A page can have hotkeys of its own, and those win: the page keys listen on the window,
// where a key arrives after the page's scripts have heard it, and leave one the page took
// (preventDefault).
window.addEventListener('keydown', function (e) {
  if (e.defaultPrevented || e.key !== 'm' || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing) return;
  if (typingSomewhere(e.target)) return;
  e.preventDefault();
  editing.setDirecting(!editing.directing);
});

document.addEventListener('keydown', stepping.arrowKey);   // ⌥↓ and ⌥↑

document.addEventListener('click', stepping.clicked, true);
window.addEventListener('keydown', stepping.pageKey);   // c and d, and the keys that flip through changes

// ---- saving ----

// A save the server refused can't land on a retry while the box stays open: the content it
// started from is held until the box closes. So the box's saves of that kind stop, the docket
// says why once, and what you typed stays in the field to copy. Your directive still saves.
// A save from no box (a field) says so and suggests a reload.
function refused(change, error) {
  if (!view.box || !session.owns(change)) {
    view.status('not saved');
    docket.showProblem('not saved: ' + error + '. Reload to see the page as it is now');
    return;
  }
  session.refuse(change);
  queue.dropLike(change);
  view.status('not saved');
  docket.showProblem(session.notice(), true);
}

// ---- live notice ----

// The server tells the tab of every change to the file: the tab's saves and other tabs',
// the agent's replies, and edits that go around the server. Each notice names the file's
// version after it, and the queue catches up to one it doesn't hold.
function listen() {
  var handlers = {};
  handlers[CHANGE_EVENT] = function (heard) {
    queue.heard(heard.version);
  };
  // An ack, from this tab or another: the notices now.
  handlers[NOTICES_EVENT] = function (heard) {
    syncNotices(heard.notices || []);
  };
  hearEvents(handlers);
}

function scheduleSave(kind, id) {
  queue.schedule(kind, id, session.opened && session.opened.session);
  view.status('saving…');
}

function setDirective(id, text) {
  copy.setDirective(id, text);
  syncMarker(id);
  updateDocket();
}

// Text in place: an edit saves, formatting is ours, and its keys stay away from the page.
document.addEventListener('input', editing.textInput);
document.addEventListener('beforeinput', editing.beforeInput);
document.addEventListener('keydown', editing.textKey, true);

// ---- fields, leaving, and clicks ----

// A change to a field, which the browser fires when a checkbox ticks or a text field loses
// focus, saves its value into the file, a change like any other: it queues, one PUT at a time,
// and the server announces it. A text field saves as you type, too (below).
document.addEventListener('change', function (e) {
  var t = e.target;
  if (!isPageField(t, inLayer)) return;
  if (queue.fieldChanged(t.getAttribute('data-hrv'))) updateDocket();
});

document.addEventListener('input', function (e) {
  if (!isPageField(e.target, inLayer) || !isTyped(e.target)) return;
  queue.fieldTyped(e.target.getAttribute('data-hrv'));
  updateDocket();
});

// You leave with the focus still in a text field: its typing ends here.
function finishTyping(going) {
  if (queue.finishTyping(going)) updateDocket();
}

// The page goes out of sight, or away: the save, then the spans. A save that outlives the page
// and the spans' beacon share 64 KB, and the browser refuses what comes after it's full, so one
// function calls both. (Two listeners won't do: pagehide fires on the window itself, where
// capture puts neither first.)
function leave(going) {
  finishTyping(going);
  flushSpans();
}

window.addEventListener('blur', function () { finishTyping(false); });   // the window's own: an element's blur doesn't bubble
// A tab going away may not fire pagehide; hidden is the last moment it reliably sees.
window.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden') leave(false);
}, true);
window.addEventListener('pagehide', function () { leave(true); }, true);

// A form's values go to the file, and nowhere else: Enter in a text field saves it, and the
// page stays.
document.addEventListener('submit', function (e) {
  if (!inLayer(e.target)) e.preventDefault();
});

// Capture phase on document, so page handlers and link navigation lose.
document.addEventListener('click', function (e) {
  if (inLayer(e.target) || noRevise(e.target) || isField(e.target)) return;
  // A click in text in place puts the caret there: no box moves, and no link goes anywhere.
  // An image there, in edit mode, opens its popover.
  var image = !editing.directing && e.target instanceof Element && e.target.localName === 'img' && rules.isImage(e.target.getAttribute('data-hrv'));
  if (editing.inText(e.target) && !image) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  var place = placeInPage(e);
  if (place) {
    e.preventDefault();
    e.stopPropagation();
    location.href = place;   // same document: it scrolls, and saves on their way go on
    return;
  }
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var el = targetElement(e.target);
  if (!el) {
    box.closeBox('click away');
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  var hit = el.getAttribute('data-hrv');
  // Directive mode, on the element the box is open on, where no smaller scope is: ⌘\ there,
  // the caret where the click landed. An element with no editing state keeps its box.
  if (editing.directing && view.box && hit === session.id && rules.hasEditingState(hit)) {
    editing.setDirecting(false, spotUnder(el, e.clientX, e.clientY));
    return;
  }
  var edit = editing.directing ? null : rules.editScope(el);
  var id = edit || hit;
  stepping.startFrom(id);
  box.openBox(id, hit, spotUnder(elementFor(id), e.clientX, e.clientY), !!edit);
}, true);

// The scope rules this script holds a copy of, for the tab test that holds them to the
// domain's (client-scope-rules.test.mjs), until the server tells the tab.
layer.hrvRules = {
  editable: rules.isScope, textScope: rules.isTextScope, markdownInPage: rules.canGoInPage, switchesPlace: rules.canSwitch
};

// ---- start ----
// What the page came with is marked before the tab listens for more, on a page laid out as you left it.

details.dress(document);
for (var id in copy.directives) syncMarker(id);
for (var t in copy.threads) syncMarker(t);
syncNotices(notices.list);
document.documentElement.setAttribute('data-hrv-mode', 'directive');
updateDocket();
listen();
