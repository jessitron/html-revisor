// What the server says, put in the page: a save's answer, and the file's state when the tab
// catches up. Each changes the page's elements, the open box, the marks, and the docket, and
// what the tab knows (copy, the page copy) and has still to say (queue, the save queue). Tier I.
import { KEEP } from '../domain/protocol.mjs';
import { joinTurn, extendsThread, pastSent } from './domain/thread.mjs';
import { elementFor, describe, returnFocus, fieldValue, becomeField } from './interface/page.mjs';
import {
  fragmentFor, replaceRun, firstElement, bodyContent, keepOwn, fieldsToTake, destroys, swapOne, keepBasesOf,
} from './interface/swap.mjs';
import { fit } from './interface/widgets.mjs';

// The comment that stands for an element the tab has, its ID in the group.
var KEPT = new RegExp('^' + KEEP + ' (\\d+)$');

// ports, from main.mjs:
//   session   the open box's session (domain/box-session.mjs), one object whichever box is open
//   view      the open box as you see it (interface/box-view.mjs): box, its element or null
//   box       dropBox(), syncBar(), syncActions(), showThread()
//   editing   what you edit in the page: textEl, read as it is now;
//             seatText(), seatInPage(), shownAs(id), caretSpot(), caretInText(spot),
//             fieldSaved(markdown), fieldTakes(markdown), textBack()
//   marks     syncMarker(id), syncNotices(list), marked(), the IDs with a marker, moved(from, to),
//             an element's new ID, and dropGone(), some elements left the page
//   docket    updateDocket(), showProblem(text, isNotice), showNotice(), notice(), replyArrived()
//   setDirective(id, text), scheduleSave(kind, id), schedulePosition(), setText(span, name, words),
//   inLayer(node), isTool(node)
//   asLeft(fragment)   the fragment, each details in it open or shut as you left it
export function createAnswers(copy, queue, ports) {
  const { session, view, box, editing, marks, docket } = ports;
  var deleted = {};         // id -> {session, directive, thread}: the turns of elements a box's save deleted, for its next to give back
  var heldHtml = {};       // id -> the answer to an html save, for the page once its text leaves place

  // A PUT landed: the page, the box, and the docket take its answer. body is what it sent.
  // The order matters. First the element: its bases and markdown, its directive and where that landed, its new
  // HTML, and the marks. Then the versions: copy.version and copy.shown are compared with the
  // file before the save, and only then move on. Last, the docket and the box say how it went.
  function answered(change, data, body) {
    copy.takeAnswer(data).forEach(function (id) { if (id !== change.id) markdownNow(id); });
    if (change.kind === 'directive') copy.savedDirectives[change.id] = body.directive;
    if (change.kind === 'directive' && data.from) landedOn(change.id, data);
    if (change.kind === 'resolve') copy.savedDirectives[change.id] = '';
    if (change.kind === 'markdown') {
      queue.markdownSaved(change.id, body.markdown);
      if (view.box && session.id === change.id) editing.fieldSaved(body.markdown);
      applyScope(change.id, data, change.session, body.spill);
    }
    if (body.paragraphs) delete queue.splitting[change.id];
    if (change.kind === 'html' || change.kind === 'attributes') tookHtml(change.id, data);
    if (data.notices) marks.syncNotices(data.notices);
    if (change.span && typeof data.html === 'string') ports.setText(change.span, 'hrv.html.after', data.html);
    // The file changed since this tab last saw it: catch up on what else changed. The page
    // shows the save's file only when the save was the one change since what it showed.
    if (data.before !== copy.version || (data.before !== copy.shown && !session.held)) queue.addRefresh(null);
    if (data.before === copy.shown && !session.held) copy.shown = data.after;
    copy.version = data.after;
    docket.showProblem(docket.notice(), true);
    // A newer edit, waiting or queued, keeps the box at "saving…". Another box's save says nothing
    // in this one; a field's, from no box, does.
    if (change.fromBox && view.box && (!change.session || session.owns(change)) && !queue.moreToSave()) view.status('saved');
  }

  // A PUT is over, landed or not.
  function settled(change) {
    if (change.kind === 'field') docket.updateDocket();   // "saving…" goes
    editing.seatText();   // its text waited for this answer; and so did an answer that came after its text left place (takeHeld)
    editing.textBack();
  }

  // A markdown save answers with the HTML that replaced the scope. The page takes it. Elements the edit deleted take their directives with them, until the box's next save brings them back (giveBack).
  // If the scope's own element went (a list typed into a paragraph), its ID moves to the one
  // that holds it now, and so do its directive, the box, and changes not yet sent.
  // A save can make elements beside the scope's own (a <p> typed in a paragraph splits it): the
  // box's next save replaces them too, so the page takes its HTML in place of all of them.
  function applyScope(id, data, sessionId, sent) {
    var el = elementFor(id);
    var field = view.box && editing.shownAs(session.id);
    var typing = !!field && field === document.activeElement && field !== elementFor(session.id);   // in the markdown field
    var focused = el && !typing && el.contains(document.activeElement);
    var spot = focused && el === editing.textEl ? editing.caretSpot() : null;   // the caret goes to the new element
    delete heldHtml[id];   // what this answer holds is newer
    if (el) replaceRun([el].concat((sent || []).map(elementFor).filter(Boolean)), ports.asLeft(fragmentFor(el, data.html)));
    if (data.id && data.id !== id) moveId(id, data.id);
    if (focused) returnFocus(elementFor(data.id || id));   // focus came back here on close
    delete queue.spills[id];
    if (data.id && data.spill && data.spill.length) queue.spills[data.id] = { session: sessionId, ids: data.spill };
    marks.marked().forEach(function (d) {
      if (!elementFor(d)) {
        if (sessionId) deleted[d] = { session: sessionId, directive: copy.directives[d], thread: copy.threads[d] };
        delete copy.directives[d];
        delete copy.threads[d];
        marks.syncMarker(d);
      }
    });
    if (sessionId) giveBack(sessionId);
    if (view.box && !elementFor(session.id)) box.dropBox();
    else if (view.box) {
      editing.seatInPage();   // the field in the page stands in for the new element too
      if (typing) field.focus({ preventScroll: true });   // it left the page with what held its element
      editing.seatText();     // and the text in place is the new element's
      if (spot && editing.textEl) editing.caretInText(spot);
      view.box.setAttribute('aria-label', describe(elementFor(session.id)));
      box.syncActions();   // a scope that moved to a new ID has no commit to revert to
      box.syncBar();
    }
    docket.updateDocket();
    ports.schedulePosition();
  }

  // A link half typed at one save is text, and whole again at the next: the server gave it back its
  // ID and its thread (domain/deleted.mjs), and the page shows them again.
  function giveBack(sessionId) {
    for (var id in deleted) {
      var turns = deleted[id];
      if (turns.session === sessionId && !elementFor(id)) continue;
      delete deleted[id];
      if (turns.session !== sessionId || copy.hasThread(id)) continue;
      copy.takeTurns(id, turns.directive, turns.thread);
      marks.syncMarker(id);
    }
  }

  // An html save answers as a markdown save does, but the page you type in can't change under
  // the caret: while its text is in place, the answer waits (heldHtml), and the page takes it
  // when the text leaves place (seatText). The markdown came with the bases, and the markdown field
  // takes it, with what you typed in the field since.
  function tookHtml(id, data) {
    heldHtml[id] = data;
    markdownNow(id);
    takeHeld();
  }

  // An answer brought the scope's markdown: its own text's save, or a save of an element inside
  // it or around it. What you typed on the markdown before that takes it in, waiting to go out
  // and in the field.
  function markdownNow(id) {
    if (typeof copy.markdowns[id] !== 'string') return;
    queue.textSaved(id, copy.markdowns[id]);
    if (view.box && session.id === id) editing.fieldTakes(copy.markdowns[id]);
  }

  function moveId(from, to) {
    copy.moveId(from, to);
    if (session.id === from) session.id = to;
    marks.syncMarker(from);
    marks.syncMarker(to);
    queue.moveId(from, to);
    marks.moved(from, to);
  }

  // The answers held, for elements whose text has left place and that have no html save to come.
  function takeHeld() {
    for (var id in heldHtml) {
      if ((editing.textEl && editing.textEl === elementFor(id)) || queue.htmlPending(id)) continue;
      var data = heldHtml[id];
      delete heldHtml[id];
      applyScope(id, data);
    }
  }

  // The open box's element is gone from the file, and its directive landed on the nearest element
  // around it: its marker shows there, and the docket says where.
  function landedOn(from, data) {
    copy.directives[data.id] = data.directive;
    copy.savedDirectives[data.id] = data.directive;
    marks.syncMarker(data.id);
    if (view.box && session.id === from) session.movedTo = data.id;
    docket.updateDocket();
  }

  // Take the file's content and threads, so the page, markers, and the docket match it. Content
  // first: the swaps (swapIn) put in what changed, so a new element's directive finds it. A
  // reply turns its marker to the bubble, a directive the agent removed takes its marker away. A
  // thread that changed under the open box shows in the box, and the field keeps what you typed
  // past what the file had (turnInBox). The box's directive changed on disk waits until the box
  // closes, so nothing changes under the user's typing, and so does an element with a change of
  // the tab's waiting to go out. retry is a turn the server refused because a reply came in
  // first: {id, text}.
  function applyState(state, retry) {
    var swapped = swapIn(state);
    var ids = {}, updated = 0, later = false, came = false;
    [copy.directives, copy.threads, state.directives, state.threads].forEach(function (m) {
      for (var k in m) ids[k] = true;
    });
    for (var id in ids) {
      var there = !!elementFor(id);   // not when the swap that brings it is held
      var directive = there ? state.directives[id] : undefined;
      var thread = there ? state.threads[id] : undefined;
      var threadNow = JSON.stringify(thread || null) !== JSON.stringify(copy.threads[id] || null);
      if (thread && extendsThread(thread, copy.threads[id] || []) && (id === session.id || !queue.waiting(id))) came = true;
      if (id === session.id) {
        if (threadNow) {
          turnInBox(thread, directive || '');
          updated++;
        } else if (!session.movedTo && (directive || '') !== (copy.savedDirectives[id] || '')) session.behind = true;
        continue;
      }
      var retried = retry && retry.id === id;
      if (!retried && !threadNow && (directive || '') === (copy.directives[id] || '')) continue;
      if (queue.waiting(id)) { later = true; continue; }
      var left = retried ? pastSent(retry.text, copy.savedDirectives[id] || '') : '';
      copy.takeTurns(id, directive, thread);
      if (retried) queue.sendLeft(id, left, directive || '');
      marks.syncMarker(id);
      updated++;
    }
    copy.version = state.version;
    if (state.notices) marks.syncNotices(state.notices);
    if (later) queue.addRefresh(null);
    if (came) docket.replyArrived();
    docket.updateDocket();
    docket.showNotice();
    ports.schedulePosition();
    return { swapped: swapped.count, held: swapped.held, updated: updated };
  }

  // ---- swapping in content the tab didn't save ----

  // The state's swaps: [{id, html}], the outermost elements whose content changed since the
  // version the page shows. In each, <!--hrv-keep N--> stands for an element the tab already has
  // unchanged, wherever it sits now: the tab puts that element itself there, so it stays the same
  // node, with the open box on it. A swap that would change the open box's element, or take it
  // out of the page, is held until the box closes; the docket says so. An element the page already
  // shows as the state has it (its base is the tab's), as when the tab saved it, is no change: its
  // swap is dropped, and inside another swap the tab's own element stays. A field stays the tab's
  // own too, and becomes as the file has it (takeField). Bases and markdowns come from the state, except
  // for held elements and those around them, which keep the old: a content save there is
  // refused, as it was. Gives {count, held}.
  function swapIn(state) {
    var swaps = state.swaps || [];
    var shows = function (id) { return id in copy.bases && copy.bases[id] === state.bases[id]; };
    var kept = {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-hrv]'), function (el) {
      if (!ports.inLayer(el)) kept[el.getAttribute('data-hrv')] = el;
    });
    var boxEl = view.box ? elementFor(session.id) : null;
    var plans = [], held = [], lost = false;
    swaps.forEach(function (s) {
      var el = kept[s.id];
      if (!el) { lost = true; return; }
      if (shows(s.id)) return;
      var made = ports.asLeft(fragmentFor(el, s.html));
      keepOwn(made, function (id) { return id !== s.id && !!kept[id] && shows(id); }, KEEP);
      var fields = fieldsToTake(made, kept, KEEP);
      var self = fields.length === 1 && fields[0].own === el;
      var root = self ? fields[0].file : el === document.body ? bodyContent(made) : firstElement(made);
      if (!root) { lost = true; return; }
      if (boxEl && destroys(el, root, boxEl, kept, KEPT)) { held.push(el); return; }
      plans.push({ el: el, root: root, fields: fields, self: self });
    });
    plans.forEach(function (p) {
      p.fields.forEach(function (f) { takeField(f.own, f.file); });
      if (!p.self) swapOne(p.el, p.root, kept, KEPT, editing.textEl, ports.isTool);
    });
    if (plans.length) {
      editing.seatInPage();
      editing.seatText();
      box.syncBar();
    }
    // A page that lost track keeps its bases, so no save lands on content it doesn't show.
    copy.hold(keepBasesOf(held));
    if (!lost) copy.caughtUp(state);
    if (held.length) session.held = true;
    else if (lost) copy.shown = null;   // the page isn't the version it named: the next catch-up takes the whole body
    else if (state.swaps) copy.shown = state.version;
    if (lost) queue.addRefresh(null);
    if (plans.length) {
      marks.dropGone();
      if (view.box && boxEl) view.box.setAttribute('aria-label', describe(boxEl));
    }
    return { count: plans.length, held: held.length };
  }

  // A field of the page's as the file has it now. What you typed in it and the file doesn't have
  // stays. When the file's value changed under it, the field's base stays old, so your save there
  // is refused, and not written over the agent's value.
  function takeField(own, file) {
    var id = own.getAttribute('data-hrv');
    var said = queue.fieldInFile(id, fieldValue(file));
    becomeField(own, file, said.keep);
    copy.overtake(id, said.overtaken);
  }

  // The thread changed under the open box. It shows in the box. A reply after the turns the file
  // held settles them: they go up into the thread, and the field keeps what you typed past them,
  // to send as your next turn. Done then tells what you added since the reply.
  function turnInBox(thread, directive) {
    var ta = view.directive;
    var grew = !!thread && extendsThread(thread, copy.threads[session.id] || []);
    if (thread) copy.threads[session.id] = thread;
    else delete copy.threads[session.id];
    if (grew) {
      var left = pastSent(joinTurn(session.sent, ta.value), copy.savedDirectives[session.id] || '');
      copy.savedDirectives[session.id] = directive;
      session.opened.directive = directive;
      session.sent = directive;
      if (left !== ta.value) {
        ta.value = left;
        fit(ta);
      }
      ports.setDirective(session.id, joinTurn(session.sent, left));
      if (left.trim()) ports.scheduleSave('directive', session.id);
    }
    box.syncActions();
    box.showThread();
    marks.syncMarker(session.id);
  }

  return { answered, settled, applyState, takeHeld };
}
