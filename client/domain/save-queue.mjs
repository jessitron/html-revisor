// The queue of what the tab has to say to the server: your changes, Done, acks, and catch-ups. One
// request at a time, one change per PUT, and each body built as its request goes out. Tier II:
// the server, the clock, the spans, and the page are ports, and so is who hears the answers.
import { changeBody, doneBody, ackBody } from '../../domain/protocol.mjs';
import { rebase, groundOf } from './rebase.mjs';

// Left out, a port does nothing: no answer comes, no time passes, and no element is there.
var noAnswer = function () { return new Promise(function () {}); };
var nothing = function () { return null; };
var NO_PORTS = {
  // The requests, as in interface/gateway.mjs: put(body, outlive, span, answered), done(body, span, answered),
  // ack(body), state(since, span). Each gives a promise of the answer.
  server: { put: noAnswer, done: noAnswer, ack: noAnswer, state: noAnswer },
  // now(), later(f, ms), which gives a timer, and cancel(timer).
  clock: { now: function () { return 0; }, later: nothing, cancel: nothing },
  // start(name, parent, attributes, kind), which gives a span, or null with telemetry off;
  // text(span, name, words), and end(span, error).
  trace: { start: nothing, text: nothing, end: nothing },
  // The page as it is now. Each but boxOpen, whether a box is open, takes an element's ID.
  // servedValue: the value a field's HTML gives it, whatever you typed since.
  page: { has: nothing, ancestorsOf: function () { return []; }, fieldValue: nothing, servedValue: nothing, isTyped: nothing, tagOf: nothing, htmlOf: nothing, boxOpen: nothing },
  // Who hears how it went:
  //   answered(change, data, body)  a PUT landed
  //   refused(change, why)          one didn't, and won't
  //   settled(change)               a PUT is over, landed or not, and nothing is in flight
  //   caughtUp(state, retry)        a catch-up's state: gives {swapped, held, updated}
  //   acked(id, notices)            an ack is over: the notices now, or null when it failed
  //   problem(text), status(text)   words for the docket, and for the box's footer
  told: {
    answered: nothing, refused: nothing, settled: nothing,
    caughtUp: function () { return {}; }, acked: nothing, problem: nothing, status: nothing
  }
};

// The saves of a scope's content.
export function isContent(kind) {
  return /^(markdown|html|attributes)$/.test(kind);
}

// The changes to the file: all but a Done, an ack, and a catch-up.
function isEdit(kind) {
  return !/^(done|ack|refresh)$/.test(kind);
}

// copy: the tab's copy of the page (page-copy.mjs).
export function createSaveQueue(copy, ports = {}) {
  const server = Object.assign({}, NO_PORTS.server, ports.server);
  const clock = Object.assign({}, NO_PORTS.clock, ports.clock);
  const trace = Object.assign({}, NO_PORTS.trace, ports.trace);
  const page = Object.assign({}, NO_PORTS.page, ports.page);
  const told = Object.assign({}, NO_PORTS.told, ports.told);

  var queue = {
    // What waits, oldest first: {kind, id, ...}. kind is a change's (directive, markdown, html,
    // attributes, resolve, or field), or done, ack, or refresh, a catch-up, which has no id.
    unsent: [],
    inFlight: null,         // the change the PUT in flight carries
    // What each change's body takes, as its request goes out:
    edits: {},              // id -> markdown typed for an editable scope in this tab, not yet answered
    grounds: {},            // id -> what those edits were typed on (rebase.mjs), or null when no edit before them may join in
    htmls: {},              // id -> inner HTML of a text scope as you edited it in place, not yet answered
    attrs: {},              // id -> {name: value}: an image's alt and src, or a link's href, as you set them, not yet answered
    spills: {},             // id -> {session, ids}: the other elements a box's last save made, which its next save replaces
    splitting: {},          // id -> true from the save that splits its lines into paragraphs until its answer
    addUnsent, schedule, saveNow, sendWaiting, moreToSave, waiting, htmlPending, markdownPending, pageBehind,
    addDone, addAck, addRefresh, heard, addAttributes, markReverted, addMarkdown, markdownSaved, textSaved, sendLeft, moveId, dropLike,
    fieldTyped, fieldChanged, finishTyping, typingUnsaved, fieldInFile
  };
  var saveTimer = null;
  var saving = false;       // a request is in flight: a PUT, a Done, an ack, or a catch-up
  var drafts = {};          // id -> true: text fields typed in since the last save that ended typing
  var sentValues = {};      // id -> the text field's value as last sent
  var inFile = {};          // id -> the field's value in the file, as an answer or a catch-up last said; with none, it is the served one
  var refusedText = {};     // id -> true: text fields whose last save was refused, so what you typed is in the tab alone

  // Mark a change to send. A change already waiting sends the latest value, once. Each change
  // is a trace, from when it goes out until its answer is applied; the edits before that are times.
  // session names the box it came from.
  function addUnsent(kind, id, session) {
    var now = clock.now();
    for (var i = 0; i < queue.unsent.length; i++) {
      if (queue.unsent[i].kind === kind && queue.unsent[i].id === id) {
        queue.unsent[i].lastEdit = now;
        return queue.unsent[i].edits++;
      }
    }
    queue.unsent.push({ kind: kind, id: id, session: session, edits: 1, firstEdit: now, lastEdit: now });
  }

  // A change that goes out at the next pause.
  function schedule(kind, id, session) {
    addUnsent(kind, id, session);
    clock.cancel(saveTimer);
    saveTimer = clock.later(saveNow, 400);
  }

  // What waits for a pause goes out now.
  function sendWaiting() {
    if (saveTimer) saveNow();
  }

  // A newer edit, waiting or queued.
  function moreToSave() {
    return !!saveTimer || queue.unsent.some(function (c) { return isEdit(c.kind); });
  }

  // A change for id waits to go out: the state from the server doesn't have it yet.
  function waiting(id) {
    return queue.unsent.some(function (c) { return c.id === id && isEdit(c.kind); });
  }

  function htmlPending(id) {
    return (queue.inFlight && queue.inFlight.kind === 'html' && queue.inFlight.id === id) ||
      queue.unsent.some(function (c) { return c.kind === 'html' && c.id === id; });
  }

  // A change that passes the test has no answer yet.
  function unanswered(test) {
    return (!!queue.inFlight && !queue.inFlight.landed && test(queue.inFlight)) || queue.unsent.some(test);
  }

  // Markdown typed for id has no answer yet, so the page doesn't show it.
  function markdownPending(id) {
    return unanswered(function (c) { return c.kind === 'markdown' && c.id === id; });
  }

  // The element on the page is from before markdown you typed, for it, or for an element inside it
  // or around it. Edits of other kinds show on the page as you make them.
  function pageBehind(id) {
    var around = page.ancestorsOf(id);
    return unanswered(function (c) {
      return c.kind === 'markdown' && (c.id === id || around.indexOf(c.id) >= 0 || page.ancestorsOf(c.id).indexOf(id) >= 0);
    });
  }

  // The span for a change going out: how long it waited, and the scope's content before and after.
  function startSave(change) {
    var span = trace.start('save ' + change.kind, null, { 'hrv.change.kind': change.kind, 'hrv.scope.id': change.id });
    if (!span) return null;
    var a = span.attributes;
    a['hrv.box.session'] = change.session;
    a['hrv.edits'] = change.edits;
    a['hrv.wait.ms'] = span.start - change.firstEdit;
    a['hrv.quiet.ms'] = span.start - change.lastEdit;
    if (page.has(change.id)) {
      a['hrv.element'] = page.tagOf(change.id);
      trace.text(span, 'hrv.html.before', page.htmlOf(change.id));
    }
    if (change.kind === 'html' || change.kind === 'attributes') trace.text(span, 'hrv.directive', copy.savedDirectives[change.id] || '');
    if (change.kind === 'resolve' || change.kind === 'field' || change.kind === 'html' || change.kind === 'attributes') return span;
    var markdown = change.kind === 'markdown';
    if (markdown) a['hrv.reverted'] = !!change.reverted;
    var before = (markdown ? copy.markdowns[change.id] : copy.savedDirectives[change.id]) || '';
    var after = (markdown ? queue.edits[change.id] : copy.directives[change.id]) || '';
    trace.text(span, 'hrv.' + change.kind + '.before', before);
    trace.text(span, 'hrv.' + change.kind + '.after', after);
    // The scope's directive once this save lands, so every save shows what was asked of the scope.
    trace.text(span, 'hrv.directive', markdown ? copy.savedDirectives[change.id] || '' : after);
    return span;
  }

  // A directive save carries the replies the tab has seen on the element, so the server refuses
  // one typed before a reply came in, instead of writing it again after the reply. It carries the
  // element's ancestors too, for where it lands if the element is gone. A save from a box names
  // its session, which Done names too. Every save names the version the page shows, so the answer
  // tells what else changed since. A field's body changes what the next one says (fieldBody):
  // build one body per request sent, and none to look at.
  function bodyFor(change) {
    var value, extras = { session: change.session, shown: copy.shown || '' };   // changeBody takes the extras that go with the kind
    if (change.kind === 'field') value = fieldBody(change.id, extras);
    else if (change.kind === 'html') {
      value = queue.htmls[change.id];
      if (queue.splitting[change.id]) extras.paragraphs = true;
    }
    else if (change.kind === 'attributes') value = queue.attrs[change.id];
    else if (change.kind === 'markdown') value = queue.edits[change.id];
    else if (change.kind === 'directive') {
      value = copy.directives[change.id] || '';
      extras.replies = copy.repliesSeen(change.id);
      extras.ancestors = page.ancestorsOf(change.id);
    }
    var spill = queue.spills[change.id];
    if (spill && spill.session === change.session) extras.spill = spill.ids;
    return changeBody(change.kind, change.id, copy.bases[change.id] || '', value, extras);
  }

  // One PUT at a time, one change per PUT. When a PUT ends, the next change goes out.
  function saveNow() {
    clock.cancel(saveTimer);
    saveTimer = null;
    if (saving || queue.unsent.length === 0) return;
    saving = true;
    var change = queue.unsent.shift();
    if (change.kind === 'done') return sendDone(change);
    if (change.kind === 'refresh') return refresh(change);
    if (change.kind === 'ack') return sendAck(change);
    // A field that left the page has no value to send: no request goes out, and the queue goes on.
    if (change.kind === 'field' && !page.has(change.id)) {
      saving = false;
      refused(change, 'that element is gone from the page');
      return saveNow();
    }
    var failed = false, unreachable = false;
    change.fromBox = page.boxOpen();   // a save made while a box is open reports in the box
    queue.inFlight = change;
    change.span = startSave(change);
    var put = trace.start('PUT', change.span, { 'hrv.queued': queue.unsent.length }, 'client');
    var apply = null;
    var body = bodyFor(change);
    server.put(body, outlives(change, body), put, function (status) {
      if (put) put.attributes['http.response.status_code'] = status;
      trace.end(put);
      apply = trace.start('apply', change.span);
    }).then(function (data) {
      if (!data.ok && typeof data.replies === 'number') {
        // A reply came in before this turn landed: catch up first, then send what's left of it.
        queue.unsent.unshift({ kind: 'refresh', target: null, retry: { id: change.id, text: body.directive } });
        return;
      }
      if (!data.ok) {
        failed = 'conflict: ' + data.error;
        refused(change, data.error);
        return;
      }
      if (change.kind === 'field') {
        inFile[change.id] = body.field;
        delete refusedText[change.id];
      }
      told.answered(change, data, body);
    }).catch(function (err) {
      failed = 'save failed: ' + (err && err.message ? err.message : err);
      trace.end(put, failed);
      putBack(change, body);   // a later edit retries it
      told.status('');
      told.problem(failed);
      unreachable = true;
    }).then(function () {
      trace.end(apply);
      trace.end(change.span, failed);
      saving = false;
      queue.inFlight = null;   // before settled: who hears it asks the queue what is still to save
      told.settled(change);
      // No answer: the next edit tries again. A refusal is an answer: the queue goes on.
      if (!unreachable) saveNow();
    });
  }

  // A PUT got no answer: its change waits again, first, since all that waits was made after it. A
  // change of its kind that waits for its element holds what it had and more, so the two go as
  // one, where the newer one stands: the older never lands over what came between.
  function putBack(change, body) {
    var newer = queue.unsent.filter(function (c) { return c.kind === change.kind && c.id === change.id; })[0];
    if (newer) {
      newer.edits += change.edits;
      newer.firstEdit = change.firstEdit;
      if (change.kind === 'attributes') queue.attrs[change.id] = Object.assign({}, body.attributes, queue.attrs[change.id]);
    } else {
      queue.unsent.unshift({ kind: change.kind, id: change.id, session: change.session, edits: change.edits, firstEdit: change.firstEdit, lastEdit: change.lastEdit });
    }
    if (change.reverted) markReverted(change.id);
  }

  // A save that can't land. A content save or a field's starts afresh next time.
  function refused(change, error) {
    if (change.kind === 'html') delete queue.splitting[change.id];
    if (change.kind === 'field') {
      delete drafts[change.id];
      delete sentValues[change.id];   // it isn't in the file, so the same text is worth another try
      if (isTypedSave(change)) refusedText[change.id] = true;
    }
    told.refused(change, error);
  }

  // The refused save's kind stops: what waits of it, on its element, goes. Any content save
  // takes the others with it.
  function dropLike(change) {
    var content = isContent(change.kind);
    queue.unsent = queue.unsent.filter(function (c) { return !(c.id === change.id && (c.kind === change.kind || (content && isContent(c.kind)))); });
  }

  // The box on id closed: its Done goes out after its changes.
  function addDone(id, { opened, saw, ancestors, span }) {
    queue.unsent.push({ kind: 'done', id: id, opened: opened, saw: saw, ancestors: ancestors, span: span });
  }

  // Done: tell the server the box session ended, with the directive the box opened with and the
  // version of the element it showed. It goes out after the box's changes, so the server has
  // every one of them, and announces what the session did. Its span, started when the box closed,
  // ends with whether the server announced.
  function sendDone(change) {
    var span = change.span;
    var body = doneBody(change.id, { session: change.opened.session, directive: change.opened.directive, saw: change.saw, ancestors: change.ancestors });
    var failed = false;
    server.done(body, span, function (status) {
      if (span) span.attributes['http.response.status_code'] = status;
    }).then(function (data) {
      if (span) span.attributes['hrv.announced'] = !!data.announced;
    }).catch(function (err) {
      // A lost Done is an Announcement not made; the page and the file are fine.
      failed = 'done failed: ' + (err && err.message ? err.message : err);
    }).then(function () {
      trace.end(span, failed);
      saving = false;
      saveNow();
    });
  }

  // An ack, of an element or of 'all'. It takes its turn with the saves.
  function addAck(id) {
    queue.unsent.push({ kind: 'ack', id: id });
    saveNow();
  }

  function sendAck(change) {
    var failed = false;
    server.ack(ackBody(change.id)).then(function (data) {
      told.acked(change.id, data.notices || []);
    }).catch(function (err) {
      // The mark comes back: the server hasn't seen the ack.
      failed = 'ack failed: ' + (err && err.message ? err.message : err);
      told.acked(change.id, null);
      told.problem(failed);
    }).then(function () {
      saving = false;
      if (!failed) saveNow();   // failed, the next change starts the queue again
    });
  }

  // The file's version, as the server's event says. One the tab holds already, its own save's, is
  // no news. Otherwise the tab catches up. The catch-up takes its turn in the queue of
  // saves, so the state it reads includes the tab's saves before it, and an answer to one of them
  // can't land on top of it.
  function heard(version) {
    if (version === copy.version) return;
    addRefresh(version);
    if (!saving && !saveTimer) saveNow();
  }

  // Queue a catch-up to the version named, or to whatever the file holds when version is null.
  // One waits at a time, aimed at the newest.
  function addRefresh(target) {
    for (var i = 0; i < queue.unsent.length; i++) {
      if (queue.unsent[i].kind === 'refresh') {
        if (queue.unsent[i].target !== null) queue.unsent[i].target = target;
        return;
      }
    }
    queue.unsent.push({ kind: 'refresh', target: target });
  }

  function refresh(change) {
    if (change.target !== null && change.target === copy.version) {
      saving = false;
      return saveNow();
    }
    var span = trace.start('refresh', null, { 'hrv.version.before': copy.version || '', 'hrv.version.target': change.target || '' }, 'client');
    var failed = false;
    server.state(copy.shown, span).then(function (state) {
      var caught = told.caughtUp(state, change.retry);
      if (span) {
        span.attributes['hrv.swapped'] = caught.swapped;
        span.attributes['hrv.held'] = caught.held;
        span.attributes['hrv.updated'] = caught.updated;
      }
    }).catch(function (err) {
      // The next notice, or the next save's answer, tries again.
      failed = 'refresh failed: ' + (err && err.message ? err.message : err);
    }).then(function () {
      trace.end(span, failed);
      saving = false;
      saveNow();
    });
  }

  // Attributes as you set them. Changes waiting to go out join them.
  function addAttributes(id, changed) {
    var waiting = queue.unsent.some(function (c) { return c.kind === 'attributes' && c.id === id; });
    queue.attrs[id] = waiting ? Object.assign(queue.attrs[id] || {}, changed) : changed;
  }

  // Markdown as you typed it, on its ground.
  function addMarkdown(id, text, ground) {
    queue.edits[id] = text;
    queue.grounds[id] = ground;
  }

  // A markdown save landed. What you typed since stands on it.
  function markdownSaved(id, text) {
    if (queue.inFlight) queue.inFlight.landed = true;
    queue.grounds[id] = groundOf(text);
  }

  // A save before it answered, of the scope's text in place or of an element inside it or around
  // it, with the scope's markdown now. Markdown you typed since, before the field had that, takes it
  // in ahead of its own save.
  function textSaved(id, markdown) {
    if (!queue.grounds[id] || !queue.unsent.some(function (c) { return c.kind === 'markdown' && c.id === id; })) return;
    var both = rebase(queue.grounds[id], queue.edits[id], markdown);
    addMarkdown(id, both.text, both.ground);
  }

  function markReverted(id) {
    queue.unsent.forEach(function (c) { if (c.kind === 'markdown' && c.id === id) c.reverted = true; });
  }

  // A closed box's turn the server refused, because a reply came first: what's left of it goes
  // out next, ahead of the box's Done, and Done tells what's new since the reply.
  function sendLeft(id, left, now) {
    var session = null;
    queue.unsent.forEach(function (c) {
      if (c.kind !== 'done' || c.id !== id) return;
      c.opened.directive = now;
      session = c.opened.session;
    });
    if (!left.trim()) return;
    copy.directives[id] = left;
    var t = clock.now();
    queue.unsent.unshift({ kind: 'directive', id: id, session: session, edits: 1, firstEdit: t, lastEdit: t });
  }

  // A scope's own element went, and the element to holds it now: its changes go there. A field is
  // no scope, so drafts and sentValues stay as they are.
  function moveId(from, to) {
    if (from in queue.edits) queue.edits[to] = queue.edits[from];
    delete queue.edits[from];
    if (from in queue.grounds) queue.grounds[to] = queue.grounds[from];
    delete queue.grounds[from];
    if (from in queue.htmls) queue.htmls[to] = queue.htmls[from];
    delete queue.htmls[from];
    if (from in queue.attrs) queue.attrs[to] = queue.attrs[from];
    delete queue.attrs[from];
    queue.unsent.forEach(function (c) { if (c.id === from) c.id = to; });
  }

  // ---- the page's own fields ----
  // Typing in a text field saves at each pause. Those saves are drafts: they reach the file, and
  // the server announces nothing. The save as you finish, on the change event or as you leave the
  // page with the focus still in the field, ends them, and the server announces the whole change.

  function isTypedSave(change) {
    return !!change && change.kind === 'field' && !!page.isTyped(change.id);
  }

  // What you typed in a field is not in the file yet.
  function typingUnsaved() {
    return isTypedSave(queue.inFlight) || queue.unsent.some(isTypedSave);
  }

  // The value a field's save sends, and its extras. over: the value sent before this one, or the
  // one the file had. The save may land on it with an old base: when the page goes before that
  // one's answer comes, or when the agent changed the rest of the field.
  function fieldBody(id, extras) {
    var value = page.fieldValue(id);
    if (!page.isTyped(id)) return value;
    if (drafts[id]) extras.draft = true;
    extras.over = id in sentValues ? sentValues[id] : knownInFile(id);
    sentValues[id] = value;
    return value;
  }

  function knownInFile(id) {
    return id in inFile ? inFile[id] : page.servedValue(id);
  }

  // A catch-up brings the field, with this value in the file. Your value stays in the field (keep)
  // when the file doesn't have it: its save waits, or was refused. When the file has another value
  // than the one you typed over, the field is overtaken: neither value may go over the other.
  // Call it before the page's field changes.
  function fieldInFile(id, value) {
    var keep = (waiting(id) || !!refusedText[id]) && !sameValue(value, page.fieldValue(id));
    var overtaken = keep && !sameValue(value, knownInFile(id));
    if (!overtaken) inFile[id] = value;
    if (!keep) {
      delete sentValues[id];
      delete refusedText[id];
    }
    return { keep: keep, overtaken: overtaken };
  }

  // A browser drops a newline that opens a textarea as it reads the file.
  function sameValue(a, b) {
    var said = function (v) { return typeof v === 'string' ? v.replace(/^\n/, '') : JSON.stringify(v); };
    return said(a) === said(b);
  }

  // The save that ends typing may be the page's last act, so its request should outlive the page.
  function outlives(change, body) {
    return isTypedSave(change) && !body.draft;
  }

  // You typed in a text field.
  function fieldTyped(id) {
    drafts[id] = true;
    schedule('field', id, null);
  }

  // The field's change event: a tick, a pick, or the end of typing. Whether it had news.
  function fieldChanged(id) {
    if (page.isTyped(id)) {
      // Leaving the window sent this already.
      if (!drafts[id] && sentValues[id] === page.fieldValue(id) && !waiting(id)) return false;
      delete drafts[id];
    }
    addUnsent('field', id, null);
    saveNow();
    return true;
  }

  // You leave with the focus still in a text field: no change event comes, so its typing ends
  // here, ahead of whatever else waits. going: the page may not live to hear an answer, so what
  // the queue still holds goes out beside the save on its way, and stays queued in case it does.
  // Whether there was typing to end.
  function finishTyping(going) {
    queue.unsent.filter(isTypedSave).forEach(function (c) { drafts[c.id] = true; });   // a failed save tries again
    var ids = Object.keys(drafts);
    if (ids.length === 0) return false;
    drafts = {};
    ids.forEach(function (id) { addUnsent('field', id, null); });
    var typed = queue.unsent.filter(isTypedSave);
    queue.unsent = typed.concat(queue.unsent.filter(function (c) { return typed.indexOf(c) < 0; }));
    saveNow();
    if (going) queue.unsent.filter(isTypedSave).forEach(function (c) {
      var body = bodyFor(c);
      server.put(body, outlives(c, body)).catch(function () {});
    });
    return true;
  }

  return queue;
}
