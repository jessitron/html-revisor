// html-revisor client. Directives live in the file on disk; this script edits them through PUT,
// and tells the server when a box closes (Done) through POST. An event stream from the server
// tells it when the file changes, and it catches up (Live notice).
import { PAGE_DATA, REPLY, SPANS_PATH, CHANGE_EVENT, NOTICES_EVENT } from '../domain/protocol.mjs';
import { createAnswers } from './answers.mjs';
import { createBox } from './box.mjs';
import { createStepping } from './stepping.mjs';
import { createBoxSession } from './domain/box-session.mjs';
import { offsetIn } from './domain/caret-spot.mjs';
import { createNotices } from './domain/notices.mjs';
import { createPageCopy } from './domain/page-copy.mjs';
import { createSaveQueue } from './domain/save-queue.mjs';
import { createBoxView } from './interface/box-view.mjs';
import { createDocket } from './interface/docket.mjs';
import { createEditingTag, toDirectiveButton } from './interface/editing-tag.mjs';
import { getState, hearEvents, postAck, postDone, putChange } from './interface/gateway.mjs';
import { keysFor, isModeKey, isPlaceKey, stepKey, markKey, typingSomewhere } from './interface/keys.mjs';
import { createLayer } from './interface/layer.mjs';
import { createMarks } from './interface/marks.mjs';
import {
  readServed, elementFor, noRevise, targetElement, SPACE, describe, isHidden, isCell, scopesOut, ancestorIds,
  isField, isPageField, isTyped, fieldValue, placeInPage, scrollToShow, returnFocus,
} from './interface/page.mjs';
import {
  inOrder, pathTo, nodeAt, cut, textsBetween, markOf, wrapIn, unwrap, unmark, mergeMarks, draftHtml, collapseSpace, takesLines,
} from './interface/rich-text.mjs';
import { createScopeRules } from './interface/scope-rules.mjs';
import { clock, createSpans } from './interface/spans.mjs';
import { fit, setField, typeOver } from './interface/widgets.mjs';

(function () {
  'use strict';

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

  const { layer, inLayer, isTool, layerOrigin, makeCrop, positionCrop } = createLayer();

  // What the tool shows beside and around the page's elements.
  var marks = createMarks({ layer, layerOrigin, makeCrop, positionCrop }, {
    boxElement: function () { return elementFor(session.id); },
    shownAs: shownAs, lastSaid: copy.lastSaid, because: notices.becauseOf,
    opened: function (id) {
      stepping.startFrom(id);
      if (!directing) setDirecting(true);
      box.openBox(id);
    },
    seen: ackNotice
  });

  var stepping = createStepping(copy, marks, {
    boxOpen: function () { return !!view.box; }, closeBox: function (by) { box.closeBox(by); }, ackNotice: ackNotice
  });

  var docket = createDocket(layer, keys.modeKey, {
    update: updateDocket,
    switchMode: function () { setDirecting(!directing); },
    step: stepping.stepRow, firstReply: stepping.firstReply, firstChange: stepping.firstChange,
    seenAll: function () { ackNotice('all'); }
  });

  const {
    isScope, isTextScope, isLabel, isImage, canGoInPage, canSwitch, hasEditingState, editScope,
  } = createScopeRules(function (id) { return copy.markdowns[id]; });

  // The open box as you see it, and the tag on its element.
  var view = createBoxView(layer, keys, {
    beside: function () { return session.tucked ? null : shownAs(session.id); },
    schedulePosition: schedulePosition,
    typed: function () { box.typed(); },
    close: function (by) { box.closeBox(by); },
    resolve: function () { box.resolveThread(); },
    edit: function () { setDirecting(false); },
    switchPlace: function () { switchPlace(); },
    step: function (dir) { box.stepScope(dir); },
    moveTo: function (id) { box.moveBox(id); }
  });
  var tag = createEditingTag({ layer, layerOrigin }, keys, {
    switchPlace: function () { switchPlace(); }, revert: revertScope, direct: direct
  });

  // What you edit in the page, for the box and the answers.
  var editing = {
    get textEl() { return textEl; }, get inPage() { return inPage; }, get fieldTyped() { return fieldTyped; },
    get field() { return markdownField; },
    open: openEditing, finish: finishEditing, close: closeEditing, enter: enterEditing, syncEditing: syncEditing, switchPlace: switchPlace,
    seatText: seatText, seatInPage: seatInPage, caretSpot: caretSpot, caretInText: caretInText, caretInField: caretInField
  };

  var box = createBox(copy, queue, {
    session: session, view: view, editing: editing, marks: marks, trace: { startSpan, addEvent },
    hasEditingState: hasEditingState, setDirective: setDirective, syncMarker: syncMarker, scheduleSave: scheduleSave,
    showProblem: docket.showProblem
  });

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
    setText: setText, inLayer: inLayer, isTool: isTool
  });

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

  function positionAll() {
    marks.positionMarkers();
    marks.positionNotices();
    view.positionBox();
    tag.position(view.box ? shownAs(session.id) : null);
    marks.positionSelected(view.box ? shownAs(session.id) : null);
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
      directing: directing, typingUnsaved: queue.typingUnsaved()
    });
  }

  // ---- the mode ----

  // The mode: directive mode, where a page opens, or edit mode. In directive mode a click
  // opens the box on any scope, and the box's Edit ⌘\ switches to edit mode; in edit mode a click
  // on an editable scope edits it, and its tag's ✎ ⌘\ switches back (setDirecting).
  var directing = true;
  var heldSpot = null;      // where the caret goes as edit mode comes back: the click that opened the box, or where it was

  // Switch between edit mode and directive mode. The open box stays open on its element, the
  // same box session, so the directive in it and the edits made stay one Done. To directive
  // mode: the element leaves its editing state, its last edit saved, and the box shows beside
  // it, focus in the directive. To edit mode: the element goes into its editing state, as a
  // click would put it, and the box tucks out of sight; an element with no editing state
  // keeps its box in sight. The cursor rule is the one place the mode reaches the page: an
  // attribute on the html element.
  // spot: where a click landed (spotUnder), for the caret; with none, the caret goes to the spot
  // held (heldSpot): the click that opened it, or where the caret was as you left edit
  // mode. With neither, it goes at the end.
  function setDirecting(on, spot) {
    directing = on;
    document.documentElement.setAttribute('data-hrv-mode', on ? 'directive' : 'edit');
    if (view.box) {
      if (on) toDirecting();
      else toEditing(spot);
    }
    updateDocket();
  }

  function toDirecting() {
    heldSpot = caretSpot() || heldSpot;
    if (ask) ask.commit();   // an image's or a label's field saves and goes
    if (inPage) leavePage();
    finishText();
    queue.sendWaiting();   // the last edit goes out as the element leaves its editing state
    seatText();
    if (session.tucked) {
      session.tucked = false;
      view.tuck(false);
      syncMarker(session.id);
    }
    var el = elementFor(session.id), r = el && el.getBoundingClientRect();
    if (r && (r.bottom < 0 || r.top > window.innerHeight)) scrollToShow(el);
    view.positionBox();
    view.focusDirective();
    schedulePosition();
  }

  function direct() {
    setDirecting(true);
  }

  function toEditing(spot) {
    var id = session.id;
    if (!hasEditingState(id)) return;
    spot = spot || heldSpot;
    session.tucked = true;
    view.tuck(true);
    syncMarker(id);
    seatText();
    enterEditing(id, spot);
    schedulePosition();
  }

  // ⌘\ in capture, so it reaches here from the box, the markdown field, and an image's or a
  // label's field, which keep their keys from the page.
  document.addEventListener('keydown', function (e) {
    if (!isModeKey(e) || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    setDirecting(!directing);
  }, true);

  // m switches the mode, unless you're typing somewhere or hold a modifier: a page key, as c and
  // d are. A page can have hotkeys of its own, and those win: the page keys listen on the window,
  // where a key arrives after the page's scripts have heard it, and leave one the page took
  // (preventDefault).
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.key !== 'm' || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing) return;
    if (typingSomewhere(e.target)) return;
    e.preventDefault();
    setDirecting(!directing);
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

  // ---- markdown in the page ----
  // A scope's markdown edits in the page, where its element sits: ⌘/, or the key on the editing
  // tag, puts the open box's markdown field there. The element hides, and the field takes its
  // place, its size, and its font, and grows with the text. The box holds no field for it: out
  // of the page, the field is out of the document, and follows the text edited in place. ⌘/
  // again brings a text scope's text back in place, and the edit goes on; a scope that holds
  // blocks edits as markdown alone, so ⌘/ leaves it. Escape, ⌘↵, or a click away ends the
  // edit, and the element shows again, as the last save's answer made it. One editable scope
  // at a time: the rest of the page doesn't change. A row holds cells alone, so a cell's field
  // sits in a stand-in cell of the same tag and class, and the row keeps its count of cells. An
  // svg <text> can't hold the field: a label's text edits in a field over it (askLabel).
  var markdownField = null; // the open box's markdown field, when its scope is editable
  var inPage = false;       // the open box's markdown field is in the page
  var standIn = null;       // the cell that holds the field in a row, while it stands in for a cell
  var HIDDEN = 'data-hrv-in-markdown';   // on the element the field stands in for; client.css hides it

  // Where the box's element shows: the field, while it stands in for the element.
  function shownAs(id) {
    return inPage && id === session.id ? markdownField : elementFor(id);
  }

  // spot: where the caret goes, for a click; with none, it stays at the words it was at.
  function switchPlace(spot) {
    if (!view.box || !markdownField || directing) return;   // directive mode edits nothing
    var field = markdownField;
    spot = spot || caretSpot();
    if (inPage) {
      if (!isTextScope(session.id)) return;   // its blocks have no text to edit in place
      leavePage();
    } else {
      var el = elementFor(session.id);
      if (!canGoInPage(session.id)) return;
      finishText();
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
      seatInPage();
    }
    // The last edit goes out now, so the element, or the field that follows the text, shows it soon.
    queue.sendWaiting();
    seatText();
    fit(field);
    box.syncActions();
    if (textEl) caretInText(spot);
    else {
      field.focus({ preventScroll: true });
      caretInField(spot);
    }
    schedulePosition();
  }

  // The field takes the element's box and type: its width, its height as the least, its margins
  // and padding, and its font, so the markdown sits where the text did. In a cell, the stand-in
  // cell has no padding (client.css), and the field takes the cell's padding and fills it, so the
  // text, the column, and the outline stay where they were with the text in place.
  var WORN = ['font-family', 'font-size', 'font-style', 'font-weight', 'line-height', 'letter-spacing',
    'color', 'text-align'];
  var SPACED = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left'];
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
  // puts it back.
  function seatInPage() {
    if (!inPage) return;
    var field = markdownField, el = elementFor(session.id);
    if (!el) return;
    var seat = standIn || field;
    var typing = document.activeElement === field;
    // The field holds the markdown of its spill too, so the spill hides with the element. A
    // spill can start before it, and the field goes before them all.
    var stoodFor = [el].concat(((queue.spills[session.id] || {}).ids || []).map(elementFor).filter(function (e) {
      return e && e.parentNode === el.parentNode;
    }));
    var first = stoodFor.reduce(function (a, b) {
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? b : a;
    });
    if (seat.nextSibling !== first) first.parentNode.insertBefore(seat, first);
    stoodFor.forEach(function (e) { e.setAttribute(HIDDEN, ''); });
    if (typing && document.activeElement !== field) field.focus({ preventScroll: true });
  }

  // The field leaves the document, and the element shows again.
  function leavePage() {
    var field = markdownField;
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

  // ---- the editing tag ----

  function syncEditing() {
    if (!view.box) return;
    tag.sync({
      id: session.id, directing: directing, inPage: inPage,
      text: !!textEl || (!!ask && isLabel(session.id)),
      switches: !!markdownField && (inPage ? isTextScope(session.id) : !ask && canGoInPage(session.id)),
      changed: !!markdownField && typeof copy.committed[session.id] === 'string' && markdownField.value !== copy.committed[session.id]
    });
    schedulePosition();
  }

  // Put back the scope's markdown at its last commit. In the page, it types over the field, so
  // ⌘Z takes it back; with the text in place, the field out of the document saves it, and the
  // text shows it when the save answers.
  function revertScope() {
    if (!view.box || !markdownField) return;
    var field = markdownField;
    if (inPage) revert(field, session.id);
    else {
      setField(field, copy.committed[session.id]);
      queue.markReverted(session.id);
    }
  }

  // ---- text in place ----
  // With the box open on a text scope, its text edits where it sits: the element is
  // contenteditable="plaintext-only", so the browser keeps the caret, selection, undo,
  // spellcheck, and IME, pastes plain text, and leaves the inline markup alone. In edit mode the
  // click opens the box tucked away and puts the caret where it landed (openBox's spot); the
  // tag's ✎ ⌘\ shows the box in directive mode. Directive mode edits nothing: the
  // box shows, the directive takes focus, and the text stays as it was; a second click on it
  // switches to edit mode, the caret where it landed. A click in text in place moves the
  // caret, and the box stays. Each edit saves the element's inner HTML (an html PUT),
  // which the server cleans (domain/html-edits.mjs). Enter adds a line in a p, which becomes a
  // paragraph when the edit is complete (finishText), and in a pre; nowhere else. ⌘/ puts
  // the markdown in the page in its place, as for any scope, and ⌘/ again brings the text back.
  // Escape and ⌘↵ close the box. One element at a time: the rest of the page doesn't change.
  var textEl = null;        // the element whose text is in place
  var fieldTyped = false;   // you typed in the markdown field since the text was edited in place

  // The box's element is in place when it is a text scope and its markdown isn't in the page.
  // An element that leaves place takes the answer its last save held.
  function seatText() {
    var want = view.box && !directing && !inPage && !queue.splitting[session.id] && isTextScope(session.id) ? elementFor(session.id) : null;
    if (textEl && textEl !== want) {
      textEl.removeAttribute('contenteditable');
      dropLinkAsk();
    }
    textEl = want;
    if (want && want.getAttribute('contenteditable') !== 'plaintext-only') {
      if (want.localName !== 'pre') collapseSpace(want);
      want.setAttribute('contenteditable', 'plaintext-only');
    }
    answers.takeHeld();
    syncEditing();
  }

  function inText(node) {
    return !!textEl && node instanceof Node && textEl.contains(node);
  }

  document.addEventListener('input', function (e) {
    if (!inText(e.target)) return;
    schedulePosition();
    // Blank text is no save: to empty a scope, edit its markdown.
    if (textEl.textContent.replace(SPACE, '').replace(/ /g, '') === '' && !textEl.querySelector('img')) return;
    queue.htmls[session.id] = draftHtml(textEl);
    fieldTyped = false;
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('html', session.id);
  });

  function finishText() {
    if (!textEl || !view.box || textEl !== elementFor(session.id) || textEl.localName !== 'p') return;
    if (textEl.textContent.indexOf('\n') < 0 || (session.refused && session.refused.markdown)) return;
    if (!/\S/.test(textEl.textContent) && !textEl.querySelector('img')) return;
    queue.htmls[session.id] = textEl.innerHTML;
    queue.splitting[session.id] = true;
    scheduleSave('html', session.id);
  }

  // plaintext-only gives Enter as insertLineBreak. A heading, an item, or a cell takes no new
  // line for now. Formatting is ours (markText): formatBold and
  // formatItalic, should a browser send them, mark the text, and every other format* is refused.
  document.addEventListener('beforeinput', function (e) {
    if (!inText(e.target)) return;
    if (/^format/.test(e.inputType)) {
      e.preventDefault();
      if (MARK_INPUTS[e.inputType]) markText(MARK_INPUTS[e.inputType]);
      return;
    }
    if (takesLines(textEl)) return;
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') e.preventDefault();
  });

  // ---- rich edits in place ----
  // ⌘B and ⌘I mark the selected text strong or em; with it all marked so already, they take the
  // mark off it. In a plaintext-only host Chrome formats nothing and sends no formatBold
  // beforeinput, so the keys come here. The marks are made on a copy of the element; its new
  // content goes in through execCommand('insertHTML'), so ⌘Z takes it back. insertHTML in a
  // plaintext-only host inserts the text alone, so the host is contenteditable="true" for the
  // call. With no execCommand (the test tab), the content is set and an input fires. The
  // selection comes back on the text it marked.
  var MARK_INPUTS = { formatBold: 'strong', formatItalic: 'em' };

  function markText(tag) {
    editSelection(function (copy, start, end, texts, collapsed) {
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

  // The selection in the text, where a field outside it can keep it: paths from the element.
  function selectionIn() {
    var sel = window.getSelection && window.getSelection();
    if (!textEl || !sel || !sel.rangeCount) return null;
    var r = sel.getRangeAt(0);
    if (!inText(r.startContainer) || !inText(r.endContainer)) return null;
    return { start: pathTo(r.startContainer, textEl), startOffset: r.startOffset,
      end: pathTo(r.endContainer, textEl), endOffset: r.endOffset, collapsed: r.collapsed };
  }

  // An edit to the selected text, made on a copy of the element: edit(copy, start, end, texts,
  // collapsed) gets the selection's ends, cut to the places before nodes, and the text nodes
  // between, and says whether it changed anything. The copy's content goes in (putContent),
  // and the selection comes back on the same texts. at: a selection kept (selectionIn).
  function editSelection(edit, at) {
    at = at || selectionIn();
    if (!at) return;
    var copy = textEl.cloneNode(true);
    var startNode = nodeAt(copy, at.start), endNode = nodeAt(copy, at.end);
    if (!startNode || !endNode) return;
    var end = cut(endNode, at.endOffset);   // the end first: cutting it leaves the start's place as it was
    var start = cut(startNode, at.startOffset);
    var texts = textsBetween(copy, start, end);
    if (!edit(copy, start, end, texts, at.collapsed)) return;
    var first = texts[0] && pathTo(texts[0], copy), last = texts.length && pathTo(texts[texts.length - 1], copy);
    putContent(copy.innerHTML);
    if (first) selectTexts(nodeAt(textEl, first), nodeAt(textEl, last));
  }

  // ⌘K links the selected text: a field under the text asks for the address. Enter wraps the
  // selection in <a href>; in a link already, the field holds its address, Enter changes it, and
  // an empty one takes the link off. Escape, or a click away, leaves the text as it was. A link
  // takes text from one parent: a selection across a mark's edge makes none.
  var linkAsk = null;       // the field asking for a link's address, while it shows

  function askLink() {
    var at = selectionIn();
    if (!at || at.collapsed) return;
    var link = linkAround(at);
    dropLinkAsk();
    var holder = document.createElement('div');
    holder.className = 'hrv-link-ask';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Link to: https://… or page.html#id';
    input.setAttribute('aria-label', 'Link address');
    input.value = link ? link.getAttribute('href') || '' : '';
    holder.appendChild(input);
    var el = textEl;
    var back = function () {
      dropLinkAsk();
      if (textEl !== el) return;
      el.focus({ preventScroll: true });
      var start = nodeAt(el, at.start), end = nodeAt(el, at.end);
      if (!start || !end || !document.createRange) return;
      var range = document.createRange();
      range.setStart(start, at.startOffset);
      range.setEnd(end, at.endOffset);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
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
        if (textEl === el) linkText(href, at);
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

  // The link the kept selection sits in, both ends, in the text as it is.
  function linkAround(at) {
    var a = markOf(nodeAt(textEl, at.start), 'a', textEl);
    return a && a === markOf(nodeAt(textEl, at.end), 'a', textEl) ? a : null;
  }

  function linkText(href, at) {
    editSelection(function (copy, start, end, texts) {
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

  // ⌘K in a link that is a text scope of its own: the field asks for the link's own address.
  // Enter sets it (an attributes save); an empty one changes nothing, as the link is the scope.
  function askHostLink() {
    var el = textEl;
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
      if (textEl === el) el.focus({ preventScroll: true });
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
        if (textEl !== el || !href || href === el.getAttribute('href')) return;
        el.setAttribute('href', href);
        setAttributes(el.getAttribute('data-hrv'), { href: href });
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

  // An attributes save: an image's alt and src, or a link's href.
  function setAttributes(id, changed) {
    queue.addAttributes(id, changed);
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('attributes', id);
  }

  // ---- an image's attributes and an svg label's text ----
  // In edit mode an image or an svg label edits in a field of its own as its box opens tucked.
  // An image: a popover under it holds its alt and src. A label: a field laid over it at its
  // drawn size, in its font, aligned as its text-anchor says, and the label hides under it, so
  // you type into the drawing. Enter saves and closes the box, a click away saves and closes it
  // too, and Escape closes it with the element as it was. ⌘\, or the ✎ ⌘\ on the label's tag or
  // in the image's popover, saves what the field holds and shows the box. An image saves through the attributes PUT; a label through the html PUT,
  // its text escaped, as text edited in place does.
  var ask = null;           // {holder, commit}: the field an image or a label edits in, while it shows
  var RELABEL = 'data-hrv-relabel';   // on the label a field lies over; client.css hides it

  function dropAsk() {
    if (!ask) return;
    var was = ask;
    ask = null;
    was.holder.remove();
    Array.prototype.forEach.call(document.querySelectorAll('[' + RELABEL + ']'), function (el) {
      el.removeAttribute(RELABEL);
    });
    syncEditing();
  }

  // A field's keys stay away from the page. Focus leaving the holder for the page is a click away.
  function askKeys(holder, input) {
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        dropAsk();
        box.closeBox('key');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        box.closeBox('key');
      }
    });
    ['keyup', 'keypress'].forEach(function (type) {
      input.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    input.addEventListener('blur', function () {
      setTimeout(function () {
        if (ask && ask.holder === holder && !holder.contains(document.activeElement)) box.closeBox('click away');
      }, 0);
    });
  }

  var IMAGE_FIELDS = [['alt', 'Alt text', 'What the image shows'], ['src', 'Source', 'picture.png or https://…']];

  function askImage() {
    var el = elementFor(session.id);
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
    foot.appendChild(toDirectiveButton(keys.modeKey, direct));
    holder.appendChild(foot);
    ask = { holder: holder, commit: function () {
      var id = session.id, img = elementFor(id), changed = {}, any = false;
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
      setAttributes(id, changed);
    } };
    layer.appendChild(holder);
    var rect = el.getBoundingClientRect(), o = layerOrigin();
    holder.style.left = rect.left + window.scrollX - o.x + 'px';
    holder.style.top = rect.bottom + window.scrollY - o.y + 4 + 'px';
    inputs.alt.focus();
    syncEditing();
  }

  function askLabel() {
    var el = elementFor(session.id);
    dropAsk();
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'hrv-ask hrv-label-ask';
    input.setAttribute('aria-label', 'Label');
    var was = el.textContent;
    input.value = was;
    ask = { holder: input, commit: function () {
      var id = session.id, label = elementFor(id), text = input.value;
      dropAsk();
      if (!label || text === was || text.replace(SPACE, '') === '') return;
      label.textContent = text;
      queue.htmls[id] = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (session.refused && session.refused.markdown) return view.status('not saved');
      scheduleSave('html', id);
    } };
    askKeys(input, input);
    input.addEventListener('input', function () { layOver(input, el); });
    layer.appendChild(input);
    layOver(input, el);
    el.setAttribute(RELABEL, '');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    syncEditing();
  }

  // The field takes the label's drawn type: its font at the size the drawing scales it to, and
  // its fill. It grows from the label's anchor: start at the left, middle from the center, end
  // at the right.
  var measure = null;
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

  // The new content in place of the old, as one edit the browser's undo takes back.
  function putContent(html) {
    var sel = window.getSelection && window.getSelection();
    var done = false;
    if (sel && document.createRange) {
      var all = document.createRange();
      all.selectNodeContents(textEl);
      sel.removeAllRanges();
      sel.addRange(all);
      textEl.setAttribute('contenteditable', 'true');
      try { done = document.execCommand('insertHTML', false, html); } catch (err) { done = false; }
      textEl.setAttribute('contenteditable', 'plaintext-only');
    }
    if (done) return;
    textEl.innerHTML = html;
    textEl.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function selectTexts(first, last) {
    var sel = window.getSelection && window.getSelection();
    if (!sel || !first || !last || first.nodeType !== 3 || last.nodeType !== 3) return;
    var range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.data.length);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // Capture, so the page's own shortcuts don't hear keys typed in the text, as they don't hear
  // the box's.
  document.addEventListener('keydown', function (e) {
    if (!inText(e.target)) return;
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      box.closeBox('key');
    } else if (isPlaceKey(e)) {
      e.preventDefault();
      switchPlace();
    } else if (stepKey(e)) {
      e.preventDefault();
      box.stepScope(stepKey(e));
    } else if (markKey(e)) {
      e.preventDefault();
      markText(markKey(e));
    } else if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      if (textEl.localName === 'a') askHostLink();
      else askLink();
    } else if (e.key === 'Enter' && !takesLines(textEl)) {
      e.preventDefault();
    }
  }, true);

  // ---- the caret's spot ----
  // A spot is a place in a text: {text, at, markdown}, where text is an element's text as the
  // page has it or a scope's markdown, and at is an offset in it. The caret keeps its spot when
  // the text under it changes: a click opens markdown in the page, ⌘/ switches, a save's answer
  // comes. The two texts share their words, so the caret goes to the same word in the other one,
  // as far into it.
  var placed = null;        // {spot, text, at}: the spot the caret was last put for, and where it went

  // The element's text nodes, each with its place in the element's text. A newline parts them,
  // so words in two blocks, or on two sides of a mark, stay two.
  function textRuns(el) {
    var runs = [], at = 0;
    inOrder(el).forEach(function (n) {
      if (n.nodeType !== 3 || n.parentNode.closest('style, script, svg')) return;
      runs.push({ node: n, start: at, end: at + n.data.length });
      at += n.data.length + 1;
    });
    return runs;
  }

  function textOf(runs) {
    return runs.map(function (r) { return r.node.data; }).join('\n');
  }

  // The spot of a DOM position (a node and an offset in it) in the element's text, or null.
  function spotOf(el, node, offset) {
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
  function spotUnder(el, x, y) {
    if (document.caretPositionFromPoint) {
      var pos = document.caretPositionFromPoint(x, y);
      return pos && spotOf(el, pos.offsetNode, pos.offset);
    }
    var range = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    return range ? spotOf(el, range.startContainer, range.startOffset) : null;
  }

  // The caret's spot in what you edit: the field in the page, or the text in place. A caret
  // that hasn't moved since it was put keeps the spot it was put for: a text that waits for a
  // save's answer may lack the word you were at, and the answer brings it.
  function caretSpot() {
    var spot = null;
    if (inPage) {
      var field = markdownField;
      spot = { text: field.value, at: field.selectionEnd, markdown: true };
    } else if (textEl) {
      var sel = window.getSelection && window.getSelection();
      spot = sel && sel.focusNode ? spotOf(textEl, sel.focusNode, sel.focusOffset) : null;
    }
    return spot && placed && placed.text === spot.text && placed.at === spot.at ? placed.spot : spot;
  }

  function caretInField(spot) {
    var field = markdownField;
    var at = offsetIn(spot, field.value, true);
    field.setSelectionRange(at, at);
    placed = spot && { spot: spot, text: field.value, at: at };
  }

  function caretInText(spot) {
    var runs = textRuns(textEl), text = textOf(runs);
    var at = offsetIn(spot, text, false);
    placed = spot && { spot: spot, text: text, at: at };
    var run = runs.filter(function (r) { return at >= r.start && at <= r.end; })[0];
    var sel = window.getSelection && window.getSelection();
    if (at === text.length || !run || !sel) return caretAtEnd(textEl);
    textEl.focus({ preventScroll: true });
    sel.collapse(run.node, at - run.start);
  }

  // The caret at the end of the element's text, where focus lands when the text comes back.
  function caretAtEnd(el) {
    el.focus({ preventScroll: true });
    var sel = window.getSelection && window.getSelection();
    if (!sel || !document.createRange) return;
    var range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // Put back the scope's markdown at the last commit. Typing over it saves; mark that save.
  function revert(textArea, id) {
    typeOver(textArea, copy.committed[id]);
    queue.markReverted(id);
  }

  // ---- a box opens and closes ----

  // A box opens on the scope: the markdown field of an editable one is made, out of the page
  // still, and the tag goes in the layer. spot: the click that opened it.
  function openEditing(id, spot) {
    fieldTyped = false;
    heldSpot = spot || null;
    markdownField = isScope(id) ? makeMarkdownField(copy.markdowns[id]) : null;
    tag.open();
  }

  // The box closes: what you type goes out.
  function finishEditing() {
    if (ask) ask.commit();   // what the image's or label's field holds saves before Done
    finishText();
  }

  // The box is gone, and all that edits its element with it.
  function closeEditing() {
    if (inPage) leavePage();
    dropAsk();
    tag.remove();
    markdownField = null;
    heldSpot = null;
  }

  // The box's element goes into its editing state, the caret at the spot.
  function enterEditing(id, spot) {
    if (textEl) caretInText(spot);
    else if (isImage(id)) askImage();
    else if (isLabel(id)) askLabel();
    else switchPlace(spot);
  }

  // An editable scope's markdown field, which edits in the page (switchPlace); the box holds
  // none. The page shows each edit when the server answers the save; blank markdown is not
  // applied. A save can give the scope a new ID, so the handlers read session.id.
  function makeMarkdownField(text) {
    var textArea = document.createElement('textarea');
    textArea.className = 'hrv-text';
    textArea.setAttribute('aria-label', 'Markdown');
    textArea.value = text;
    textArea.addEventListener('input', function () {
      fit(textArea);
      schedulePosition();
      box.syncActions();
      if (textArea.value.replace(SPACE, '') === '') return;
      queue.edits[session.id] = textArea.value;
      fieldTyped = true;
      if (session.refused && session.refused.markdown) return view.status('not saved');
      scheduleSave('markdown', session.id);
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
          switchPlace();
        } else if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          box.closeBox('key');
        } else if (stepKey(e)) {
          e.preventDefault();
          box.stepScope(stepKey(e));
        }
      });
    });
    return textArea;
  }

  // ---- click handling ----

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
    var image = !directing && e.target instanceof Element && e.target.localName === 'img' && isImage(e.target.getAttribute('data-hrv'));
    if (inText(e.target) && !image) {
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
    if (directing && view.box && hit === session.id && hasEditingState(hit)) {
      setDirecting(false, spotUnder(el, e.clientX, e.clientY));
      return;
    }
    var edit = directing ? null : editScope(el);
    var id = edit || hit;
    stepping.startFrom(id);
    box.openBox(id, hit, spotUnder(elementFor(id), e.clientX, e.clientY), !!edit);
  }, true);

  // The scope rules this script holds a copy of, for the tab test that holds them to the
  // domain's (client-scope-rules.test.mjs), until the server tells the tab.
  layer.hrvRules = { editable: isScope, textScope: isTextScope, markdownInPage: canGoInPage, switchesPlace: canSwitch };

  // ---- start ----

  for (var id in copy.directives) syncMarker(id);
  for (var t in copy.threads) syncMarker(t);
  syncNotices(notices.list);
  document.documentElement.setAttribute('data-hrv-mode', 'directive');
  updateDocket();
  listen();
})();
