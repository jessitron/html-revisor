// The directive box from open to Done: a box opens on an element, moves out to what holds it and
// back in, and closes, which tells the server you're done there. Tier I.
import { REPLY } from '../domain/protocol.mjs';
import { joinTurn } from './domain/thread.mjs';
import { ancestorIds, elementFor, returnFocus, scopesOut } from './interface/page.mjs';
import { randomHex } from './interface/spans.mjs';
import { setField } from './interface/widgets.mjs';

// copy: the page copy. queue: the save queue. ports, from main.mjs:
//   session   the open box's session (domain/box-session.mjs), one object whichever box is open
//   view      the box as you see it (interface/box-view.mjs)
//   editing   what you edit in the page: inPage, read as it is now; open(id, spot) and close(), with
//             the box; finish(), the last edit goes out; seatText(), syncEditing(), enter(id, spot),
//             switchPlace()
//   marks     positionSelected(el), positionHover()
//   trace     startSpan, addEvent
//   hasEditingState(id), setDirective(id, text), syncMarker(id), scheduleSave(kind, id),
//   showProblem(text, isNotice)
export function createBox(copy, queue, ports) {
  const { session, view, editing, marks, hasEditingState, setDirective, syncMarker, scheduleSave, showProblem } = ports;
  const { startSpan, addEvent } = ports.trace;

  // Commit and close the open box: Done. by says what closed it, for telemetry: it goes on the
  // done span, and a close while a save is going is an event on that save's span too.
  function closeBox(by) {
    if (!view.box) return;
    editing.finish();
    var id = session.id;
    var ta = view.directive;
    setDirective(session.id, joinTurn(session.sent, ta.value));
    var span = startSpan('done', null, {
      'hrv.box.session': session.opened.session, 'hrv.scope.id': id, 'hrv.close.by': by, 'hrv.queued': queue.unsent.length
    }, 'client');
    // saw: the version of the element the box showed, held or not. ancestors: where Done looks
    // for the directive when the element is gone.
    queue.addDone(id, { opened: session.opened, saw: copy.bases[id] || '', ancestors: ancestorIds(id), span: span });
    dropBox();
    if (by === 'done' || by === 'key' || by === 'resolve') returnFocus(elementFor(id));
    syncMarker(id);   // closed, a turn of yours is the agent's to work on
    var told = session.refused || session.movedTo;
    session.refused = null;
    session.movedTo = null;
    copy.boxClosed();
    // The file changed this element while the box was open: catch up, after the box's saves.
    if (session.behind || session.held) {
      session.behind = false;
      session.held = false;
      queue.addRefresh(null);
    }
    if (told) showProblem(session.notice(), true);
    queue.saveNow();
    if (queue.inFlight) addEvent(queue.inFlight.span, 'close box', { 'hrv.close.by': by, 'hrv.scope.id': id, 'hrv.pending': queue.unsent.length });
  }

  // Close the box without committing: its element is gone, and its directive with it.
  function dropBox() {
    var id = session.id, tucked = session.tucked;
    editing.close();
    view.remove();
    session.drop();
    if (tucked) syncMarker(id);
    editing.seatText();
    marks.positionSelected(null);
    marks.positionHover();
  }

  // ---- stepping up ----
  // The box's bar names the element you hit, then each scope that holds it, out to the one
  // under body; a table row is no scope, so it isn't there. A click on one, or ⌘> and ⌘<,
  // moves the box to it: Done on the one you leave, a new box on the one you pick. The bar keeps
  // what you hit, so you can step back in. A directive you write in the box goes with it; the
  // directive its element had stays. With the markdown in the page, the new scope's markdown
  // goes in the page too, where it can.

  // The bar's scopes. When a save took the element you hit away, the bar starts at the box's own.
  function boxScopes() {
    var at = elementFor(session.id), hit = elementFor(session.hit);
    if (!hit || !at.contains(hit)) {
      session.hit = session.id;
      hit = at;
    }
    return scopesOut(hit);
  }

  // dir 1 steps out to the scope that holds this one, -1 back in toward what you hit.
  function stepScope(dir) {
    if (!view.box) return;
    var scopes = boxScopes();
    var to = scopes[scopes.indexOf(elementFor(session.id)) + dir];
    if (to) moveBox(to.getAttribute('data-hrv'));
  }

  function moveBox(toId) {
    if (!view.box || toId === session.id || !elementFor(toId)) return;
    var hit = session.hit, wasInPage = editing.inPage;
    var ta = view.directive;
    var draft = session.draftOf(ta.value);
    if (draft) setField(ta, session.start);   // the element you leave keeps what it had
    closeBox('step');
    openBox(toId, hit);
    if (!view.box) return;
    if (draft) {
      var next = view.directive;
      setField(next, joinTurn(next.value, draft));
      next.setSelectionRange(next.value.length, next.value.length);
    }
    if (wasInPage) editing.switchPlace();
  }

  // The bar, as the page stands now.
  function syncBar() {
    if (view.box) view.showBar(boxScopes(), session.id);
  }

  // ---- the thread ----

  // Resolve: the thread ends, directive and replies, and the box closes. It goes out after the
  // box's other changes.
  function resolveThread() {
    var id = session.id;
    view.directive.value = '';
    session.sent = '';
    delete copy.threads[id];
    queue.addUnsent('resolve', id, session.opened.session);
    closeBox('resolve');
  }

  // The thread as the tab holds it now: its turns, then your sent turn and the agent working on it.
  function showThread() {
    var turns = (copy.threads[session.id] || []).map(function (turn) {
      return { agent: turn.prefix === REPLY, text: turn.text };
    });
    var working = !!session.sent.trim();
    if (working) turns.push({ agent: false, text: session.sent }, { working: true });
    view.showThread(turns, working);
  }

  // You typed in the directive.
  function typed() {
    syncActions();
    setDirective(session.id, joinTurn(session.sent, view.directive.value));
    if (session.refused && session.refused.directive) return view.status('not saved');
    scheduleSave('directive', session.id);
  }

  // What the box and the editing tag offer now: Clear, the switch, Revert.
  function syncActions() {
    view.syncClear();
    editing.syncEditing();
  }

  // hit: the element the bar starts from, when it isn't the box's own (a step keeps it).
  // tucked: edit mode's click on an editable scope. The box opens out of sight, its session
  // running, and the scope is in its editing state: a text scope's text in place with the caret
  // where the click landed (spot), any other scope's markdown in the page, the caret at the
  // same words. The ✎ ⌘\ on the scope's tag shows the box, in directive mode.
  // Otherwise focus goes to the directive.
  // Open on the same element, a tucked box stays tucked, and the edit goes on.
  function openBox(id, hit, spot, tucked) {
    if (view.box && session.id === id) {
      if (!session.tucked) view.directive.focus();
      return;
    }
    closeBox('open other');
    var el = elementFor(id);
    if (!el) return;
    session.open(id, hit || id, randomHex(8));
    // Once the agent has replied, the thread shows above your field, and what you type is your
    // next turn. The turns before it stay as written. Until then, the field is the directive.
    // A reply that comes in while the box is open joins the thread here (showThread).
    // A turn of yours the box opens on was sent when its box closed: it shows in the thread, the
    // agent's working on it, and the field adds a turn after it. With replies off, the field
    // holds the directive.
    view.make(el, hasEditingState(id), session.sent ? '' : copy.directives[id] || '');
    session.start = view.directive.value;
    editing.open(id, spot);
    syncActions();
    syncBar();
    showThread();
    session.tucked = !!tucked;
    view.tuck(session.tucked);
    view.show();
    syncMarker(id);   // open, the marker is the pencil: you're writing
    editing.seatText();
    view.positionBox();
    marks.positionSelected(el);
    marks.positionHover();
    if (session.tucked) return editing.enter(id, spot);
    view.focusDirective();
  }

  return { openBox, closeBox, dropBox, stepScope, moveBox, syncBar, resolveThread, showThread, typed, syncActions };
}
