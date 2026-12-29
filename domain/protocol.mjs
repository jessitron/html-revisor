// The protocol: what the server says to those who call it (the tab, change.mjs, reply.mjs) and
// what they say back. Tier II, pure functions and constants, with no imports.
//
// It owns shapes: which fields a body has, their types, and which go together. What a body
// means, and whether it lands, is for the modules that make the change (revision.mjs,
// fields.mjs, html-edits.mjs, agent-change.mjs). Each wrong* function gives null for a body of
// the right shape, or the words of the 400 for one that isn't.
//
// The page runs it too, joined into the client's script (client-script.mjs), so every export is
// a named function or const that starts its line.

// ---- Names both sides use -----------------------------------------------

// The prefix of a reply, the agent's turn, in the HTML comment that holds it. It names who the
// words are for. (No such comment is written out here: this text goes into every served page.)
export const REPLY = '@Human';

// The IDs of the served page's JSON scripts:
//   directives  {id: text}, each element's open turn. The script's data-version is the file's
//               version, data-replies says replies are on, data-telemetry says to record spans.
//   threads     {id: [{prefix, text}]}, the settled turns of each thread with a reply
//   bases       {id: base}, every element's
//   markdown    {id: markdown}, every editable scope's
//   committed   {id: markdown}, every editable scope's at the last commit
//   notices     [{id, kind: "changed"|"new", because?}], what changed since you last saw it
export const PAGE_DATA = {
  directives: 'hrv-directives', threads: 'hrv-threads', bases: 'hrv-bases',
  markdown: 'hrv-markdown', committed: 'hrv-committed', notices: 'hrv-notices',
};

// Where the tab posts its spans, a JSON array. A dot path: no file under the root can be served there.
export const SPANS_PATH = '/.hrv/spans';

// The comment that stands in a swap's HTML for an element the tab has unchanged: <!--hrv-keep 12-->
export const KEEP = 'hrv-keep';

// ---- Events, on the page's event stream -----------------------------------

// A change to the file:
//   {"version", "cause", "id"?}
// version is the file's fingerprint after it. cause is the kind of change the server made
// ("directive", "markdown", "html", "attributes", "resolve", "field"), "reply", "agent" for the
// agent's change, or "format" for GET's rewrite; id is the element it named, and a rewrite names
// none. "disk" is a write that went around the server, and "connect" the first event on each
// stream: the version now.
export const CHANGE_EVENT = 'change';

// An ack, from any tab. It changes no file, so it is an event of its own:
//   {"notices": [{"id", "kind": "changed"|"new", "because"?}]}, the notices now
export const NOTICES_EVENT = 'notices';

// ---- PUT: a change of the user's, to one element --------------------------
//
// id is the element, base its base as the tab has it. Then one kind of change, with its extras:
//   {"id", "base", "directive": "text"}        sets the element's directive; "" removes it
//     "replies": n        the replies the tab has seen on the element
//     "ancestors": [id]   the element's ancestors, nearest first: where it lands if the element is gone
//   {"id", "base", "markdown": "…"}            replaces a scope with what its markdown says
//     "spill": [id]       the other elements the box's last save made, replaced too
//   {"id", "base", "html": "…"}                a text scope's inner HTML, or an svg label's text
//     "paragraphs": true  each line typed in a p becomes a paragraph
//   {"id", "base", "attributes": {name: value}}  an image's alt and src, or a link's href
//   {"id", "base", "field": value}             an input, textarea, or select's value: true or false
//                                              for a checkbox or radio, an array for a multiple
//                                              select, a string for the rest
//     "draft": true       a save as you type, which prints no Announcement
//     "over": "…"         the value the tab last sent, or had from the file: the save lands on it
//                         whatever the base
//   {"id", "base", "resolve": true}            Resolve: removes the element's thread
// A directive, markdown, html, or attributes change may carry "session", its box session's ID.
// Any may carry "shown", the version of the file whose content the page shows, "" for none.
//
// Answers. Landed, 200:
//   {"ok": true, "count", "bases": {id: base}, "before", "after"}
//     count: the directives in the file. bases: the new ones. before, after: the file's versions.
//   "were": {id: base}, when before isn't the version shown: what the bases were just before the
//     change. The page shows an element's new base only if it had this one.
//   markdown, html, attributes add "html" (what replaced the scope, as served), "id" (the one
//     that holds the scope now, or null), "spill": [id], "markdowns": {id: markdown or null}, "notices"
//   field adds "notices", and so does a directive that says something
//   a directive that landed on an ancestor adds "id" (where), "from" (the ID it was typed on),
//     and "directive" (what that element's directive is now)
// In conflict with the file, 412, and nothing is written:
//   {"ok": false, "error"}, with "replies": n when a reply came in before the directive

// The extras each kind takes, in the order a body carries them.
const EXTRAS = {
  directive: ['replies', 'ancestors', 'session', 'shown'],
  markdown: ['session', 'spill', 'shown'],
  html: ['paragraphs', 'session', 'shown'],
  attributes: ['session', 'shown'],
  resolve: ['shown'],
  field: ['draft', 'over', 'shown'],
};

const isString = (v) => typeof v === 'string';
const isBoolean = (v) => typeof v === 'boolean';
const otherIds = (v, id) => Array.isArray(v) && v.every((s) => isString(s) && s !== id);

const EXTRA_FITS = {
  replies: (v) => Number.isInteger(v) && v >= 0,
  ancestors: otherIds,
  session: (v) => isString(v) && v !== '',
  spill: otherIds,
  paragraphs: isBoolean,
  draft: isBoolean,
  over: isString,
  shown: isString,
};

const KIND_FITS = {
  directive: isString,
  markdown: isString,
  html: isString,
  attributes: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  resolve: (v) => v === true,
  field: (v) => v !== undefined,
};

// The saves of a scope's content, whose answer carries its HTML and markdowns, and whose box
// session keeps the markdown before and after for the Announcement.
export const CONTENT = ['markdown', 'html', 'attributes'];

// The one kind of change the body holds. Null when it holds none, or more than one.
export function changeKind(body) {
  const kinds = Object.keys(KIND_FITS).filter((kind) => KIND_FITS[kind](body?.[kind]));
  return kinds.length === 1 ? kinds[0] : null;
}

export function wrongChange(body) {
  const kind = changeKind(body);
  const extraFits = (name) => body[name] === undefined || (EXTRAS[kind].includes(name) && EXTRA_FITS[name](body[name], body.id));
  if (kind && isString(body.id) && isString(body.base) && Object.keys(EXTRA_FITS).every(extraFits)) return null;
  return 'body must look like {"id": "<id>", "base": "<base>", "directive": "text", "replies"?: <n>, "ancestors"?: ["<id>"], "session"?: "<box session>"}, or with "markdown": "…", "spill"?: ["<id>"], "session"?: "<box session>"; "html": "…", "paragraphs"?: true, "session"?: "<box session>"; "attributes": {"<name>": "value"}, "session"?: "<box session>"; "resolve": true; or "field": <value>, "draft"?: true, "over"?: "<value>" instead; any may add "shown": "<version>"';
}

// The body of a change. extras: by name, of which the body takes those that go with its kind;
// one that is null or undefined stays out. A resolve's value is true, whatever is passed.
export function changeBody(kind, id, base, value, extras = {}) {
  const body = { id, base, [kind]: kind === 'resolve' ? true : value };
  for (const name of EXTRAS[kind]) if (extras[name] != null) body[name] = extras[name];
  return body;
}

// ---- PUT: the agent's reply -----------------------------------------------
//
//   {"id", "thread", "reply": "text"}     from reply.mjs; thread is the thread's base
// Answers: 200 {"ok": true, "count", "thread", "before", "after"}, thread being the base for a
// reply after it. 412 when the thread changed since, {"ok": false, "error"}, with the thread's
// "directive" and "thread" now if it still has turns. 409, in words, when replies are off.

export function wrongReply(body) {
  const { id, thread, reply } = body;
  if (isString(id) && isString(thread) && isString(reply) && reply.trim() && Object.keys(body).length === 3) return null;
  return 'a reply must look like {"id": "<id>", "thread": "<thread base>", "reply": "text"}, with text';
}

// ---- PUT: the agent's change ----------------------------------------------
//
// From change.mjs; version is the scope's, its base:
//   {"change": "replace", "id", "version", "html"}
//   {"change": "add", "where": "after"|"before"|"into", "id", "html"}
//   {"change": "remove", "id", "version"}
//   {"change": "move", "id", "where": "after"|"before"|"into", "to"}
// Any may add "because": "…", what the change is for, which its notice shows you.
// Answers: 200 {"ok": true, "id", "version", "ids"}: the scope, its version now, and the IDs of
// new elements. 412 {"ok": false, "error", "id"}, with "version" and "html", what the scope holds
// now, unless it is gone. 400 {"ok": false, "error"}, in JSON, for HTML that can't go there.
// A GET of the page with ?scope=<id> reads a scope: 200 {"ok": true, "id", "version", "html"},
// or 404 {"ok": false, "error", "id"}.

const AGENT_FIELDS = { replace: ['id', 'version', 'html'], add: ['where', 'id', 'html'], remove: ['id', 'version'], move: ['id', 'where', 'to'] };
export const KINDS = ['replace', 'add', 'remove', 'move'];
export const WHERE = ['after', 'before', 'into'];

export function wrongAgentChange(body) {
  return agentChangeFits(body) ? null : 'an agent change must look like {"change": "replace", "id", "version", "html"}, {"change": "add", "where", "id", "html"}, {"change": "remove", "id", "version"}, or {"change": "move", "id", "where", "to"}, where is after, before, or into; any may add "because", a string';
}

function agentChangeFits({ because, ...change }) {
  if (!KINDS.includes(change.change)) return false;
  const fields = AGENT_FIELDS[change.change];
  if (because !== undefined && !isString(because)) return false;
  if (Object.keys(change).length !== fields.length + 1) return false;
  return fields.every((f) => isString(change[f])) && (!('where' in change) || WHERE.includes(change.where));
}

// ---- POST: an ack ---------------------------------------------------------
//
//   {"ack": "7"}     you've seen the element with ID 7 and everything in it
//   {"ack": "all"}   the whole page
// Answers 200 {"notices": [{"id", "kind", "because"?}]}: the notices now.

export function wrongAck(body) {
  return isString(body.ack) && Object.keys(body).length === 1 ? null : 'body must look like {"ack": "<id>"} or {"ack": "all"}';
}

// id: an element's, or "all"
export function ackBody(id) {
  return { ack: id };
}

// ---- POST: Done -----------------------------------------------------------
//
//   {"id", "session", "directive": "text", "saw", "ancestors": [id]}
// The box closed, ending its box session. directive is what the box opened with, saw the
// element's version as the tab showed it, and ancestors the element's, nearest first, for a
// directive that landed on one. Only id and directive are required.
// Answers 200 {"announced": true|false}, for the tab's telemetry.

export function wrongDone(body) {
  const { id, directive, session, saw, ancestors = [] } = body ?? {};
  const maybe = (v) => v === undefined || isString(v);
  if (isString(id) && isString(directive) && maybe(session) && maybe(saw) && Array.isArray(ancestors) && ancestors.every(isString)) return null;
  return 'body must look like {"id": "<id>", "directive": "text", "session"?: "<box session>", "saw"?: "<version>", "ancestors"?: ["<id>"]}';
}

export function doneBody(id, { session, directive, saw, ancestors }) {
  return { id, session, directive, saw, ancestors };
}

// ---- GET: the page's state ------------------------------------------------
//
// With Accept: application/json, 200:
//   {"version", "directives", "threads", "bases", "notices"}, as the page's JSON scripts have them
// With ?since=<version>, the version the tab shows, it adds what the tab swaps in to show the
// page as it is now: "swaps": [{"id", "html"}], where KEEP comments stand for what the tab has,
// and "markdowns": {id: markdown or null} for the scopes in and around them.
