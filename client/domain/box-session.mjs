// One opening of the box: the element it is for, what it opened with, and what happened to that
// element and its saves while it was open. Tier II, data only; the box itself is the page's.
import { isContent } from './save-queue.mjs';

// One object for every box the tab opens, so that whoever holds it reads the box there is now.
// copy: the page copy.
//   replying     an agent answers in the page, so a turn you send is its to work on. If not, you
//                and the agent take turns, and the box edits the directive in place
//   tagOf(id)    the tag of the page's element, or null when the page has none
export function createBoxSession(copy, { replying = false, tagOf = function () { return null; } } = {}) {
  var session = {
    id: null,               // id of the element the open box is for
    hit: null,              // ID of the element the open box's bar starts from: the one you hit
    tucked: false,          // the open box is out of sight: you edit its element in edit mode, and ⌘\ shows it
    opened: null,           // what the open box opened with: {session, directive}
    sent: '',               // the open turn the box opened on: sent, so it shows in the thread, and the field adds to it
    start: '',              // what the directive field opened with; past it is what you write here (draftOf)
    behind: false,          // the file changed the open box's directive; it catches up when the box closes
    held: false,            // the file changed content the open box is on; it swaps in when the box closes
    movedTo: null,          // the ID the open box's directive landed on, its own element being gone
    refused: null,          // why the open box's saves of a kind stopped: {markdown?: text, directive?: text}
    open, drop, isWorking, draftOf, owns, refuse, notice
  };

  // A box opens on the element. hit: the element its bar starts from. key: the session's name,
  // new for each box.
  function open(id, hit, key) {
    session.id = id;
    session.hit = hit;
    session.sent = replying ? copy.directives[id] || '' : '';
    session.opened = { session: key, directive: copy.directives[id] || '' };
  }

  // The box is gone. What the file did under it (behind, held, movedTo) and what was refused
  // stay, for closeBox (box.mjs) to tell of and clear.
  function drop() {
    session.id = null;
    session.tucked = false;
    session.opened = null;
    session.sent = '';
  }

  // Working: replies are on, your turn is the last one, and its box is closed, so the agent has
  // it. The file says it; the agent's reply ends it.
  function isWorking(id) {
    return replying && copy.hasText(id) && id !== session.id;
  }

  // What the directive field holds (now) past what it opened with: what you wrote in this box.
  function draftOf(now) {
    var start = session.start;
    if (now.length <= start.length || now.slice(0, start.length) !== start) return '';
    var rest = now.slice(start.length).replace(/^[ \t]*\n/, '');
    return rest.trim() ? rest : '';
  }

  // Whether the open box made the change.
  function owns(change) {
    return !!change.session && !!session.opened && change.session === session.opened.session;
  }

  // The server refused a change of this box's: why, for the docket, by kind of save.
  function refuse(change) {
    session.refused = session.refused || {};
    var content = isContent(change.kind);
    session.refused[content ? 'markdown' : change.kind] = content
      ? 'this changed while your box was open, so your content edit didn\'t save: copy it, then close the box to see the change'
      : 'this element is gone, and every one around it: your directive didn\'t save. Copy it, then reload';
  }

  // What the docket says when the file changed under the open box: its element's content, or its
  // directive on disk. Either shows when the box closes, so nothing changes under your typing.
  // A save of the box's that stopped says so first, and a directive that landed elsewhere next.
  function notice() {
    if (session.refused) return session.refused.markdown || session.refused.directive;
    var around = session.movedTo && tagOf(session.movedTo);
    if (around) return 'this element is gone; your directive is on the ' + around + ' around it';
    if (session.held) return 'this element changed; close the box to see it';
    if (session.behind) return 'this directive changed on disk; close the box to see it';
    return null;
  }

  return session;
}
