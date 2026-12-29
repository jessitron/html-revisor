// The tab's copy of the page as the server last said it: each element's directive, thread, base,
// and markdown, and the versions of the file the tab has seen. Tier II, with no page in it.
import { REPLY } from '../../domain/protocol.mjs';

// served: {directives, threads, markdowns, committed, bases, version}, as the page came.
export function createPageCopy(served) {
  var copy = {
    directives: served.directives, // id -> text, the full current set: each element's open turn
    threads: served.threads,       // id -> [{prefix, text}], the settled turns of each thread with a reply
    markdowns: served.markdowns,   // id -> markdown of each editable scope, as the server last saw it
    committed: served.committed,   // id -> markdown of each editable scope at the file's last commit, for Revert
    bases: served.bases,           // id -> base: the element's content as the server last saw it
    version: served.version,       // fingerprint of the file as this tab last saw it
    shown: served.version,         // the version of the file whose content the page shows; catching up starts from it
    savedDirectives: Object.assign({}, served.directives), // id -> directive text as the file on disk holds it
    hasText, hasThread, lastSaid, isNewReply, repliesSeen,
    setDirective, moveId, takeTurns, takeAnswer, hold, boxClosed, overtake, caughtUp
  };
  var heldBases = {};       // id -> true: elements whose base stays as the tab had it until the box closes
  // id -> true: elements held for a box now closed. The page shows their old content until the
  // catch-up behind Done swaps the new in, so a save's answer that lands first, as when Done
  // follows a keystroke, leaves their bases old. With its bases, the swap would look done.
  var staleBases = {};
  var overtaken = {};       // id -> true: fields whose value changed in the file under what you typed; their base stays old

  function hasText(id) {
    return typeof copy.directives[id] === 'string' && copy.directives[id].trim() !== '';
  }

  // An open thread: a directive, or turns the agent has answered. Resolve ends it.
  function hasThread(id) {
    return hasText(id) || !!copy.threads[id];
  }

  // What was said last on the element: your open turn, or the thread's last turn.
  function lastSaid(id) {
    if (hasText(id)) return { text: copy.directives[id], reply: false };
    var turn = copy.threads[id] && copy.threads[id][copy.threads[id].length - 1];
    return turn ? { text: turn.text, reply: turn.prefix === REPLY } : null;
  }

  // A new reply: the agent spoke last, so it's your turn. It stays new until you add a turn or
  // Resolve; opening the box changes nothing. The file says it, so a reload and every tab agree.
  function isNewReply(id) {
    var said = lastSaid(id);
    return !!said && said.reply;
  }

  function repliesSeen(id) {
    return (copy.threads[id] || []).filter(function (t) { return t.prefix === REPLY; }).length;
  }

  function setDirective(id, text) {
    if (text.trim() === '') delete copy.directives[id];
    else copy.directives[id] = text;
  }

  // A scope's own element went, and the element to holds it now: its thread goes there.
  function moveId(from, to) {
    if (hasText(from) && !hasText(to)) copy.directives[to] = copy.directives[from];
    if (copy.threads[from] && !copy.threads[to]) copy.threads[to] = copy.threads[from];
    delete copy.directives[from];
    delete copy.threads[from];
  }

  // The element's thread as the file has it: its open turn and its settled ones, or undefined.
  function takeTurns(id, directive, thread) {
    if (directive) copy.directives[id] = directive;
    else delete copy.directives[id];
    copy.savedDirectives[id] = directive || '';
    if (thread) copy.threads[id] = thread;
    else delete copy.threads[id];
  }

  // A save's answer brings new bases, and markdowns. The tab never holds a base for content it
  // doesn't show, or an edit made on the old content would land over the new. So:
  //   An element held for the open box keeps the base the box opened on.
  //   When the file had changed beyond what the page shows, the answer says what each base was
  //   just before the save (were). One that differs from the tab's keeps the tab's, and its
  //   markdown, until the catch-up shows what changed.
  // Gives the IDs whose markdown is another one now.
  function takeAnswer({ bases, were = {}, markdowns = {} }) {
    var changed = [];
    for (var id in bases) {
      if (heldBases[id] || staleBases[id] || overtaken[id]) continue;
      if (id in were && were[id] !== copy.bases[id]) continue;
      copy.bases[id] = bases[id];
      if (!(id in markdowns)) continue;
      if (copy.markdowns[id] !== markdowns[id]) changed.push(id);
      copy.markdowns[id] = markdowns[id];
    }
    return changed;
  }

  // The page holds a swap back for the open box: these elements, {id: true}, keep their base and
  // markdown, so a content save there is refused.
  function hold(ids) {
    for (var h in ids) heldBases[h] = true;
  }

  // What was held for the box stays old until the page catches up.
  function boxClosed() {
    for (var h in heldBases) staleBases[h] = true;
    heldBases = {};
  }

  // is: whether the field holds what you typed, and the file another value the page doesn't show.
  function overtake(id, is) {
    if (is) overtaken[id] = true;
    else delete overtaken[id];
  }

  // The page shows the state now, but for what is held, and the value of an overtaken field.
  function caughtUp(state) {
    staleBases = {};
    if (state.bases) for (var id in state.bases) if (!heldBases[id] && !overtaken[id]) copy.bases[id] = state.bases[id];
    if (state.markdowns) for (var k in state.markdowns) if (!heldBases[k]) copy.markdowns[k] = state.markdowns[k];
  }

  return copy;
}
