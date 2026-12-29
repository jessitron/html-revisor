// Stepping through the page: the docket's rows and the page keys go to the next directive, new
// reply, or change, and show it. Tier I.
import { typingSomewhere } from './interface/keys.mjs';
import { elementFor, follows, innerFirst, scrollToShow } from './interface/page.mjs';

// copy: the page copy. marks: what interface/marks.mjs gave. ports, from main.mjs:
//   boxOpen()     whether a box is open
//   closeBox(by)  close it, if one is
//   ackNotice(id) you've seen the change
// main.mjs adds arrowKey, clicked, and pageKey to the page, each in its place among its listeners.
export function createStepping(copy, marks, ports) {
  const { noticeElements } = marks;
  var current = null;       // id of the element last stepped to or clicked
  var flashTimer = null;

  // The next step goes from this element.
  function startFrom(id) {
    current = id;
  }

  // An element's new ID.
  function moved(from, to) {
    if (current === from) current = to;
  }

  // A docket row's arrow. On the changes row it starts flipping.
  function stepRow(dir, row) {
    flipping = row === 'changes';
    step(dir, row === 'replies' ? copy.isNewReply : null, flipping ? noticeElements : null);
  }

  // A click on the replies row.
  function firstReply() {
    current = null;
    step(1, copy.isNewReply);
  }

  function newReplyCount() {
    return marks.marked().filter(copy.isNewReply).length;
  }

  // The docket counts open threads: a directive, or turns the agent answered.
  function directiveCount() {
    return marks.marked().filter(copy.hasThread).length;
  }

  // Elements with open threads, in document order; only those that pass only(id), if given.
  function directiveElements(only) {
    var els = [];
    marks.marked().forEach(function (id) {
      var el = elementFor(id);
      if (el && copy.hasThread(id) && (!only || only(id))) els.push(el);
    });
    return els.sort(function (a, b) { return follows(a, b) ? -1 : 1; });
  }

  // Scroll the next (dir 1) or previous (dir -1) directive's element to the middle of the window
  // and show its crop marks for a moment. Its marker's tip shows what it says, until the next click,
  // so you can read through the directives without opening each one. Wraps around at the ends.
  // only narrows the steps, to new replies for the docket's second row. source() gives other
  // elements to step through, the notices' for the third row, whose tip is beside the check
  // tile and says what the agent said the change is for, when it said.
  function step(dir, only, source) {
    var els = source ? source() : directiveElements(only);
    if (!els.length) return;
    var before = source === noticeElements ? innerFirst : follows;
    var from = current !== null && elementFor(current);
    var target = null;
    if (dir > 0) {
      for (var i = 0; i < els.length && !target; i++) if (!from || before(from, els[i])) target = els[i];
      target = target || els[0];
    } else {
      for (var j = els.length - 1; j >= 0 && !target; j--) if (!from || before(els[j], from)) target = els[j];
      target = target || els[els.length - 1];
    }
    ports.closeBox('step');
    current = target.getAttribute('data-hrv');
    scrollToShow(target);
    marks.flash(target);
    marks.showTip(current, !!source);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { marks.flash(null); }, 2000);
  }

  // ⌥↓ and ⌥↑ step, unless the reader is typing somewhere.
  function arrowKey(e) {
    if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (typingSomewhere(e.target)) return;
    e.preventDefault();
    step(e.key === 'ArrowDown' ? 1 : -1);
  }

  // Flipping through changes: a click on the changes row or its arrows, or c, starts it. Then ↓ and n
  // go to the next change, ↑ and p to the previous, space takes the mark off, and Enter takes it
  // off and goes to the next. Escape, a click anywhere else, or no changes left ends it, and the
  // page has its keys back. With no box open, c starts at the first change and d steps to the
  // next directive. None of these with a modifier held, while you type in the page, or when the
  // page took the key.
  var flipping = false;
  function clicked(e) {
    if (!(e.target instanceof Element && e.target.closest('.hrv-row3'))) flipping = false;
  }

  // c, or a click on the changes row: the first change, and flipping starts.
  function firstChange() {
    flipping = true;
    current = null;
    step(1, null, noticeElements);
  }

  function pageKey(e) {
    if (e.defaultPrevented || ports.boxOpen() || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (typingSomewhere(e.target)) return;
    var changes = noticeElements().length > 0;
    if (!changes) flipping = false;
    var key = e.key;
    if (key === 'c' && changes) {
      firstChange();
    } else if (key === 'd' && directiveCount() > 0) {
      flipping = false;
      step(1);
    } else if (!flipping) {
      return;
    } else if (key === 'Escape') {
      flipping = false;
      return;
    } else if (key === 'ArrowDown' || key === 'n') {
      step(1, null, noticeElements);
    } else if (key === 'ArrowUp' || key === 'p') {
      step(-1, null, noticeElements);
    } else if (key === ' ') {
      ackCurrent();
    } else if (key === 'Enter') {
      ackCurrent();
      step(1, null, noticeElements);
    } else {
      return;
    }
    e.preventDefault();
  }

  function ackCurrent() {
    if (current !== null && marks.hasNotice(current)) ports.ackNotice(current);
  }

  return {
    startFrom, moved, stepRow, firstReply, firstChange, directiveCount, newReplyCount, arrowKey, clicked, pageKey,
  };
}
