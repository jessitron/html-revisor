// Threads whose element a markdown save deleted. They go with it. But a box saves at each pause, and
// a link half typed is text: when a later save of the same box session brings the element back, it
// takes its ID and its thread back. Tier II, pure functions over a DOM.
//
// A deleted one is {id, tag, text, address, turns}: the element's ID, tag, text, and href or src,
// and its turns as the file held them. Orchestration keeps the list from one save of a session to
// the next, and forgets it at Done.
import { ID, elementById } from './identity.mjs';
import { allComments, attachComments, directiveOwner, isTurn } from './directives.mjs';

const textOf = (el) => {
  const copy = el.cloneNode(true);
  allComments(copy).forEach((c) => c.remove());
  return copy.textContent.replace(/[ \t\n\r\f]+/g, ' ').trim();
};
const addressOf = (el) => el.getAttribute('href') ?? el.getAttribute('src') ?? '';

// The elements with threads inside these, which a save may delete. The threads of these themselves
// stay with the scope (carryDirectives).
export function threadedIn(els, author) {
  const found = new Map();
  for (const comment of els.flatMap((el) => allComments(el))) {
    const owner = directiveOwner(comment);
    if (!isTurn(comment, author) || els.includes(owner) || !owner.hasAttribute(ID)) continue;
    if (!found.has(owner)) found.set(owner, { id: owner.getAttribute(ID), tag: owner.localName, text: textOf(owner), address: addressOf(owner), turns: [] });
    found.get(owner).turns.push(comment.data);
  }
  return [...found.values()];
}

// Every ID in the document: an element a save makes has none of these.
export const idsIn = (document) => new Set([...document.querySelectorAll(`[${ID}]`)].map((e) => e.getAttribute(ID)));

// Each deleted element that is back among the nodes a save made takes its ID and thread. It is back
// when a new element has its tag, and its text or its address. were: the IDs before the save.
// Gives the ones still gone.
export function giveBack(document, nodes, deleted, were) {
  const made = nodes.filter((n) => n.nodeType === 1).flatMap((n) => [n, ...n.querySelectorAll('*')]).filter((e) => e.hasAttribute(ID) && !were.has(e.getAttribute(ID)));
  return deleted.filter((gone) => {
    if (elementById(document, gone.id)) return false;   // the page has it again some other way
    const at = made.findIndex((e) => e.localName === gone.tag && (same(textOf(e), gone.text) || same(addressOf(e), gone.address)));
    if (at < 0) return true;
    const [el] = made.splice(at, 1);
    el.setAttribute(ID, gone.id);
    attachComments(el, gone.turns.map((data) => document.createComment(data)));
    return false;
  });
}

const same = (now, before) => now !== '' && now === before;
