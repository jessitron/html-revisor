// A revision: one change to a page file, from the file's text to the text to write, or to a
// conflict that writes nothing. Tier II, pure functions over a file's text. Orchestration reads
// the file, writes what comes back, and answers; protocol.mjs names the bodies these take.
import { parse, serialize } from './canonical.mjs';
import { ID, elementById, assignIds } from './identity.mjs';
import { collectDirectives, threadOf, removeThreads, removeThread, setDirective, placeReply, replyCount, escapeDirectiveText } from './directives.mjs';
import { threadedIn, idsIn, giveBack } from './deleted.mjs';
import { scopeElements, editable } from './scopes.mjs';
import { scopeMarkdown } from './to-markdown.mjs';
import { fingerprint, baseOf, basesOf, threadBaseOf, around } from './bases.mjs';
import { markdownsNear, saveMarkdown, spillOf, settle, spillIds, servedHTML, holderOf } from './markdown-edits.mjs';
import { saveHTML, saveAttributes } from './html-edits.mjs';
import { isField, fieldType, fieldValueOf, fitsField, fieldShape, setField } from './fields.mjs';
import { CONTENT } from './protocol.mjs';
import { justRun } from './step-port.mjs';

// A change that can't land, and nothing is written. why: what kind of conflict, for telemetry.
// error: what the answer says. log: the line for the server's log, on a change that was not
// expected to meet this. now: what the answer adds for the sender to try again from.
const conflict = (why, error, log, now = {}) => ({ conflict: { why, error, log, now } });

// The file's text as a document, with IDs, so elements an agent added since the last format have
// them.
export function readRevision(text, step = justRun) {
  return step('parse', () => {
    const document = parse(text);
    assignIds(document);
    return document;
  });
}

// A change to content holds when it starts from the element as it stands: the base matches and
// the spill sits beside the element. A directive is a turn, not a change to content: no base
// refuses it, and it holds unless a reply came since it was typed. A field save writes the value
// alone, so it holds too when the field has the value the tab last sent, or had from the file
// (over): the agent may have changed the field's other attributes, and as its page goes away the
// tab sends a save without waiting for the answer to the one before it, and so without the base
// that answer brings. Gives the spill's elements, or a conflict.
function check(el, { id, base, replies, over, spill = [] }, kind, author) {
  if (!el) return conflict('no such element', 'that element is gone from the file', `conflict on element ${id} (no such element)`);
  if (kind === 'directive') {
    // A turn typed before a reply came in: the tab catches up and sends what's left after the reply.
    const repliesNow = replies === undefined ? replies : replyCount(el, author);
    if (repliesNow !== replies) return conflict('replied since', 'a reply came in on that thread', undefined, { replies: repliesNow });
    return { spilled: [] };
  }
  const overOwn = kind === 'field' && over !== undefined && isField(el) && fieldValueOf(el) === over;
  if (!overOwn && baseOf(el, author) !== base) {
    return conflict('changed on disk', 'that element changed on disk', `conflict on element ${id} (it changed on disk)`);
  }
  const spilled = spillOf(el, spill);
  if (!spilled) {
    return conflict('spill moved', 'what the last save made changed on disk', `conflict on element ${id} (what its last save made changed on disk)`);
  }
  return { spilled };
}

// Where a directive lands on an element that is gone: the nearest of its ancestors, nearest
// first, that the page still holds. Null when none is.
function nearest(document, ancestors = []) {
  for (const id of ancestors) {
    const el = elementById(document, id);
    if (el) return el;
  }
  return null;
}

// A directive moved to an ancestor joins after the directive already there. said is what this
// box session last landed: it comes off the end first, so each draft replaces the one before,
// whether this session or the agent's change moved it there.
function joined(document, holder, text, said, author) {
  const there = collectDirectives(document, author)[holder.getAttribute(ID)] ?? '';
  let rest = there;
  if (said && there === said) rest = '';
  else if (said && there.endsWith(`\n${said}`)) rest = there.slice(0, -said.length - 1);
  return [rest, escapeDirectiveText(text.trim())].filter(Boolean).join('\n');
}

// The scope's markdown as the file holds it, threads left out. Undefined for a scope that
// doesn't edit as markdown.
function contentOf(el, author) {
  if (!editable(el)) return undefined;
  const copy = el.cloneNode(true);
  // Inline markdown reads the scope's parent (an image alone in it, or in text): the copy gets one like it.
  el.parentNode.cloneNode(false).appendChild(copy);
  removeThreads(copy, author);
  return scopeMarkdown(copy);
}

// Replace a scope, and its spill, with its markdown. Null when the scope can't take it. deleted:
// what the box session's saves before this one deleted (deleted.mjs); what is gone now comes back
// as deleted.
function reviseMarkdown(document, el, { id, markdown }, spilled, deleted, author, step) {
  const were = idsIn(document), threaded = threadedIn([el, ...spilled], author);
  const saved = step('set markdown', () => saveMarkdown(el, markdown, spilled));
  if (!saved) return null;
  const gone = [...giveBack(document, saved, deleted, were), ...threaded.filter((t) => !elementById(document, t.id))];
  const settled = step('settle', () => settle(document, saved));
  const { nodes } = settled;
  const changed = around(nodes.filter((n) => n.nodeType === 1));
  const answer = step('served html', () => {
    const holder = holderOf(nodes, id, new Set(scopeElements(settled.document)));
    return { html: servedHTML(nodes, author), id: holder, spill: spillIds(nodes, holder) };
  });
  return { document: settled.document, changed, answer, deleted: gone };
}

// Set a text scope's content to the HTML the tab edited in place (html-edits.mjs). The scope
// keeps its ID, so the answer is a markdown save's, with no spill: {html, id, spill: []}. With
// paragraphs, a p that holds newlines becomes a div of paragraphs, with the p's ID.
function reviseHTML(document, el, { id, html, paragraphs }, author, step) {
  const saved = step('set html', () => saveHTML(el, html, author, { paragraphs }));
  if (saved.refused) return saved;
  const changed = around([saved.el]);
  return { document, changed, answer: { html: servedHTML([saved.el], author), id, spill: [] } };
}

// Set an image's alt and src, or a link's href (html-edits.mjs). The answer is an html save's.
function reviseAttributes(document, el, { id, attributes }, author, step) {
  const saved = step('set attributes', () => saveAttributes(el, attributes));
  if (saved.refused) return saved;
  return { document, changed: around([saved.el]), answer: { html: servedHTML([saved.el], author), id, spill: [] } };
}

// change: {id, base, shown?} with one of: {id, base, directive, replies?, ancestors?} | {id, base, markdown, spill?} | {id, base, html, paragraphs?}
// | {id, base, attributes} | {id, base}, by kind: "directive", "markdown", "html" (a text scope's
// inner HTML, edited in place, or an svg label's text), "attributes" (an image's alt and src, a
// link's href), "resolve", or "field" (change.field: the field's value, as
// fields.mjs says, for an input, textarea, or select). A directive on an element that is gone lands on the nearest of
// its ancestors the page holds (ancestors: their IDs, nearest first), after the directive there;
// said is what the directive's box session last landed, as the file holds it. deleted: the
// threads whose element an earlier markdown save of the session deleted, as that save gave them.
// Gives one of:
//   {conflict}: see conflict above
//   {refused}: why the change can't be made at all
//   the revision, for answerOf: {written, wrote, ended, answer, …}. written is the text to write
//   when wrote is true. ended: the turns a Resolve took. answer: what a markdown save adds to it,
//   or an html save, or for a directive that moved, {id, from, directive}: where it landed, the
//   ID it was typed on, and the directive there now. contentBefore: a markdown or html save's
//   scope before it, as markdown.
//   fieldBefore: a field save's value before it. deleted: a markdown save's, for the next.
export function revise(text, change, kind, author, step = justRun, said = '', deleted = []) {
  const document = readRevision(text, step);
  const typedOn = elementById(document, change.id);
  const holder = !typedOn && kind === 'directive' ? nearest(document, change.ancestors) : null;
  const el = typedOn ?? holder;
  const checked = check(el, holder ? { ...change, replies: undefined } : change, kind, author);
  if (checked.conflict) return checked;
  const ended = kind === 'resolve' ? threadOf(el, author) : [];
  const contentBefore = CONTENT.includes(kind) ? contentOf(el, author) : undefined;
  if (kind === 'directive' && holder) setDirective(el, joined(document, el, change.directive, said, author), author);
  else if (kind === 'directive') setDirective(el, change.directive, author);
  if (kind === 'resolve') step('resolve', () => removeThread(el, author));
  let touched = [el];
  const fieldBefore = kind === 'field' && isField(el) ? fieldValueOf(el) : undefined;
  if (kind === 'field') {
    if (!isField(el)) return { refused: 'only an input, textarea, or select takes a field value' };
    if (!fitsField(el, change.field)) return { refused: `a ${fieldType(el)} field takes ${fieldShape(el)}` };
    touched = setField(el, change.field);
  }
  const moved = holder ? { id: holder.getAttribute(ID), from: change.id, directive: collectDirectives(document, author)[holder.getAttribute(ID)] ?? '' } : {};
  const revised = kind === 'markdown' ? reviseMarkdown(document, el, change, checked.spilled, deleted, author, step)
    : kind === 'html' ? reviseHTML(document, el, change, author, step)
    : kind === 'attributes' ? reviseAttributes(document, el, change, author, step)
    : { document, changed: around(touched), answer: moved };
  if (!revised) return { refused: 'markdown edits need a scope under 4 KB and non-blank markdown' };
  if (revised.refused) return revised;
  const written = step('serialize', () => serialize(revised.document));
  // A save the canonical file can't tell from what it holds writes nothing: a directive
  // differing only in edge whitespace (it's trimmed), markdown differing only in a trailing space.
  return { ...revised, kind, ended, text, shown: change.shown, written, wrote: written !== text, ...(contentBefore === undefined ? {} : { contentBefore }), ...(fieldBefore === undefined ? {} : { fieldBefore }) };
}

// What a directive save lands, as the file holds it: trimmed, escaped. A box session keeps it,
// so the next draft on an element that is gone replaces it (revise's said).
export const landed = (directive) => escapeDirectiveText(directive.trim());

// The answer to a change that landed, with bases and markdown as a reload would serve them: from
// the file in canonical layout. Orchestration calls it after the write, so a trace shows the steps
// in the order they ran. When the page the tab shows isn't the file as it was before the change,
// what else changed is in the new bases too: the answer adds what each was (were), so the tab
// takes no base for content it doesn't show.
export function answerOf({ document, changed, answer, kind, text, shown, written }, author, step = justRun) {
  const count = Object.keys(collectDirectives(document, author)).length;
  const served = step('reparse', () => {
    const doc = parse(written);
    removeThreads(doc, author);
    return doc;
  });
  const now = changed.map((e) => elementById(served, e.getAttribute(ID))).filter(Boolean);
  const bases = step('bases', (note) => {
    note({ 'hrv.element.count': now.length });
    return basesOf(now, author);
  });
  const markdowns = CONTENT.includes(kind) ? { markdowns: step('markdowns', (note) => markdownsNear(served, now, note)) } : {};
  const before = fingerprint(text);
  const were = shown === undefined || shown === before ? {} : { were: step('bases before', () => basesIn(text, Object.keys(bases), author)) };
  return { ok: true, count, ...answer, bases, ...were, ...markdowns, before, after: fingerprint(written) };
}

// The bases of the elements with these IDs that the file's text holds.
function basesIn(text, ids, author) {
  const document = readRevision(text);
  return basesOf(ids.map((id) => elementById(document, id)).filter(Boolean), author);
}

// The agent's reply: {id, thread, reply}, thread being the thread base it started from. A turn
// added or resolved since makes that stale: a conflict that holds the thread's directive and base
// now, so the agent can read the new turn and reply again. Gives {conflict}, or {written, answer},
// and the answer carries the new base, for a reply after it.
export function reviseThread(text, { id, thread, reply }, author, step = justRun) {
  const document = readRevision(text, step);
  const el = elementById(document, id);
  const turns = el ? threadOf(el, author) : [];
  const now = el && step('check thread', () => threadBaseOf(el, author));
  if (!turns.length || now !== thread) {
    const why = !el ? 'that element is gone from the file' : !turns.length ? 'that element has no directive to reply to' : 'its thread changed since';
    const current = turns.length ? { directive: collectDirectives(document, author)[id] ?? '', thread: now } : {};
    return conflict(why, why, `stale reply on element ${id} (${why})`, current);
  }
  step('place reply', () => placeReply(el, reply, author));
  const written = step('serialize', () => serialize(document));
  const count = Object.keys(collectDirectives(document, author)).length;
  const answer = { ok: true, count, thread: threadBaseOf(elementById(parse(written), id), author), before: fingerprint(text), after: fingerprint(written) };
  return { written, answer };
}
