// The protocol between the server and those who call it, as the tests hold it: bodies the server
// takes and bodies it refuses for their shape, with the exact words, and a checker for each
// answer and event. The tab's harness (client-lib.mjs) runs what the tab sends and hears through
// wrongExchange and wrongEvent, so every tab test is a test of the protocol too.
import { changeKind, wrongChange, wrongAck, wrongDone } from '../domain/protocol.mjs';

// What a body of the wrong shape gets, with a 400.
export const REFUSALS = {
  change: 'body must look like {"id": "<id>", "base": "<base>", "directive": "text", "replies"?: <n>, "ancestors"?: ["<id>"], "session"?: "<box session>"}, or with "markdown": "…", "spill"?: ["<id>"], "session"?: "<box session>"; "html": "…", "paragraphs"?: true, "session"?: "<box session>"; "attributes": {"<name>": "value"}, "session"?: "<box session>"; "resolve": true; or "field": <value>, "draft"?: true, "over"?: "<value>" instead; any may add "shown": "<version>"',
  reply: 'a reply must look like {"id": "<id>", "thread": "<thread base>", "reply": "text"}, with text',
  agentChange: 'an agent change must look like {"change": "replace", "id", "version", "html"}, {"change": "add", "where", "id", "html"}, {"change": "remove", "id", "version"}, or {"change": "move", "id", "where", "to"}, where is after, before, or into; any may add "because", a string',
  ack: 'body must look like {"ack": "<id>"} or {"ack": "all"}',
  done: 'body must look like {"id": "<id>", "directive": "text", "session"?: "<box session>", "saw"?: "<version>", "ancestors"?: ["<id>"]}',
};

const on = (rest) => ({ id: '9999', base: 'x', ...rest });   // an element no page here has

// Bodies by shape. good: the server reads them, and says what it says of an element that is gone.
// bad: a 400 with the words above.
export const BODIES = {
  change: {
    good: [
      on({ directive: '' }), on({ directive: 'a', replies: 0, ancestors: [], session: 's' }), on({ directive: 'a', replies: 3, ancestors: ['8888', '7777'] }),
      on({ markdown: '' }), on({ markdown: 'a', spill: [], session: 's' }), on({ markdown: 'a', spill: ['8', '9'] }),
      on({ html: '' }), on({ html: 'a', paragraphs: true, session: 's' }), on({ html: 'a', paragraphs: false }),
      on({ attributes: {} }), on({ attributes: { alt: 'a' }, session: 's' }), on({ attributes: { alt: 3 } }),
      on({ resolve: true }),
      on({ field: 'a' }), on({ field: true }), on({ field: ['a'] }), on({ field: null }), on({ field: 3 }),
      on({ field: 'a', draft: true, over: '' }), on({ field: 'a', draft: false, over: 'b' }),
      { id: '9999', base: '', directive: 'a' },
      on({ directive: 'a', shown: 'v' }), on({ markdown: 'a', shown: '' }), on({ field: true, shown: 'v' }), on({ resolve: true, shown: 'v' }),
      on({ directive: 'a', text: 'a name it does not know' }),
      on({ directive: 'a', markdown: 3, html: null, attributes: [], resolve: false }),   // only a kind of the right type counts
    ],
    bad: [
      {}, [], null, 0, false, '',
      { directives: {} }, on({}), on({ text: 'b' }),
      { base: 'x', directive: 'a' }, { id: 1, base: 'x', directive: 'a' }, { id: '1', directive: 'a' }, { id: '1', base: 3, directive: 'a' }, { id: '1', base: null, directive: 'a' },
      on({ directive: 3 }), on({ markdown: null }), on({ html: {} }), on({ attributes: null }), on({ attributes: ['alt'] }), on({ attributes: 'alt' }), on({ resolve: 'yes' }), on({ resolve: false }),
      on({ directive: 'a', markdown: 'b' }), on({ directive: '', resolve: true }), on({ html: 'a', attributes: {} }), on({ field: null, directive: 'a' }),
      on({ directive: 'a', replies: -1 }), on({ directive: 'a', replies: 1.5 }), on({ directive: 'a', replies: '1' }), on({ directive: 'a', replies: null }), on({ markdown: 'a', replies: 1 }), on({ resolve: true, replies: 1 }),
      on({ directive: 'a', ancestors: '5' }), on({ directive: 'a', ancestors: [5] }), on({ directive: 'a', ancestors: ['5', '9999'] }), on({ markdown: 'a', ancestors: [] }), on({ field: 'a', ancestors: [] }),
      on({ markdown: 'a', spill: '8' }), on({ markdown: 'a', spill: [8] }), on({ markdown: 'a', spill: ['9999'] }), on({ html: 'a', spill: [] }), on({ directive: 'a', spill: [] }),
      on({ html: 'a', paragraphs: 'yes' }), on({ markdown: 'a', paragraphs: true }),
      on({ directive: 'a', session: '' }), on({ directive: 'a', session: 3 }), on({ directive: 'a', session: null }), on({ resolve: true, session: 's' }), on({ field: 'a', session: 's' }),
      on({ field: 'a', draft: 'yes' }), on({ field: 'a', draft: null }), on({ markdown: 'a', draft: true }), on({ directive: 'a', draft: false }),
      on({ field: 'a', over: 3 }), on({ field: 'a', over: null }), on({ html: 'a', over: 'b' }),
      on({ directive: 'a', shown: 3 }), on({ field: 'a', shown: null }),
    ],
  },
  reply: {
    good: [{ id: '9999', thread: 'x', reply: 'a' }, { id: '9999', thread: '', reply: ' a ' }],
    bad: [
      { reply: 'a' }, { id: '1', reply: 'a' }, { thread: 'x', reply: 'a' }, { id: 1, thread: 'x', reply: 'a' }, { id: '1', thread: 3, reply: 'a' }, { id: '1', thread: 'x', reply: 3 }, { id: '1', thread: 'x', reply: null },
      { id: '1', thread: 'x', reply: '' }, { id: '1', thread: 'x', reply: ' \n' },
      { id: '1', thread: 'x', reply: 'a', base: 'y' }, { id: '1', thread: 'x', reply: 'a', directive: 'b' },
    ],
  },
  agentChange: {
    good: [
      { change: 'replace', id: '9999', version: 'x', html: '<p>a</p>' }, { change: 'replace', id: '9999', version: 'x', html: '', because: '' },
      { change: 'add', where: 'after', id: '9999', html: 'a' }, { change: 'add', where: 'before', id: '9999', html: 'a' }, { change: 'add', where: 'into', id: '9999', html: 'a', because: 'b' },
      { change: 'remove', id: '9999', version: 'x' }, { change: 'move', id: '9999', where: 'after', to: '2' }, { change: 'move', id: '9999', where: 'into', to: '2', because: 'b' },
    ],
    bad: [
      { change: null }, { change: 'erase', id: '1' }, { change: 'constructor' }, { change: ['remove'], id: '1', version: 'x' },
      { change: 'replace', id: '1', html: 'x' }, { change: 'replace', id: '1', version: 'x' }, { change: 'replace', id: '1', version: 3, html: 'x' }, { change: 'replace', id: '1', version: 'x', html: null },
      { change: 'add', where: 'beside', id: '1', html: 'x' }, { change: 'add', id: '1', html: 'x' }, { change: 'add', where: 'after', id: '1', html: 'x', version: 'x' },
      { change: 'remove', id: 1, version: 'x' }, { change: 'remove', id: '1', version: 'x', html: 'x' }, { change: 'remove', id: '1', version: 'x', where: 'after' },
      { change: 'move', id: '1', where: 'after' }, { change: 'move', id: '1', where: 'under', to: '2' }, { change: 'move', id: '1', where: 'after', to: 2 },
      { change: 'remove', id: '1', version: 'x', because: 7 }, { change: 'remove', id: '1', version: 'x', because: null },
    ],
  },
  ack: {
    good: [{ ack: '9999' }, { ack: 'all' }],
    bad: [{ ack: 7 }, { ack: null }, { ack: ['1'] }, { ack: '1', id: '1' }],
  },
  done: {
    good: [{ id: '9999', directive: '' }, { id: '9999', directive: 'a', session: 's', saw: 'x', ancestors: ['5'] }, { id: '9999', directive: '', session: '', saw: '', ancestors: [] }, { id: '9999', directive: '', markdown: 'a name it does not know' }],
    bad: [
      {}, [], null, 'ack', 3, true, { id: '1' }, { directive: '' }, { id: 1, directive: '' }, { id: '1', directive: null },
      { id: '1', directive: '', session: 3 }, { id: '1', directive: '', session: null }, { id: '1', directive: '', saw: 3 },
      { id: '1', directive: '', ancestors: '2' }, { id: '1', directive: '', ancestors: [2] }, { id: '1', directive: '', ancestors: null },
    ],
  },
};

// ---- Answers ------------------------------------------------------------
// A shape is a predicate, or an object of shapes by name, where "name?" may be left out. A name
// the shape doesn't hold is wrong too: a field nobody wrote down is how the two sides drift.

const string = (v) => typeof v === 'string';
const count = (v) => Number.isInteger(v) && v >= 0;
const is = (value) => (v) => v === value;
const orNull = (shape) => (v) => v === null || !misfit(shape, v);
const listOf = (shape) => (v) => Array.isArray(v) && v.every((x) => !misfit(shape, x));
const byId = (shape) => (v) => isObject(v) && Object.entries(v).every(([id, x]) => /^\d+$/.test(id) && !misfit(shape, x));
const oneOf = (...values) => (v) => values.includes(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// What keeps value from fitting the shape, or null.
export function misfit(shape, value, at = 'it') {
  if (typeof shape === 'function') return shape(value) ? null : `${at} can't be ${JSON.stringify(value)?.slice(0, 200)}`;
  if (!isObject(value)) return `${at} is no object: ${JSON.stringify(value)}`;
  const names = Object.keys(shape).map((k) => k.replace(/\?$/, ''));
  const extra = Object.keys(value).find((k) => !names.includes(k));
  if (extra) return `${at} has "${extra}", which its shape doesn't`;
  for (const [key, inner] of Object.entries(shape)) {
    const name = key.replace(/\?$/, '');
    const wrong = name in value ? misfit(inner, value[name], `${at}.${name}`) : key.endsWith('?') ? null : `${at} has no "${name}"`;
    if (wrong) return wrong;
  }
  return null;
}

// value fits one of the shapes, or here is what keeps it from each.
const misfitAll = (shapes, value) => {
  const wrongs = shapes.map((shape) => misfit(shape, value));
  return wrongs.includes(null) ? null : wrongs.join('; or ');
};

const notices = listOf({ id: string, kind: oneOf('changed', 'new'), 'because?': string });
const threads = byId(listOf({ prefix: string, text: string }));
const saved = { ok: is(true), count, bases: byId(string), 'were?': byId(string), before: string, after: string };
const content = { ...saved, html: string, id: orNull(string), spill: listOf(string), markdowns: byId(orNull(string)), notices };

// By the kind of change saved. A directive that says something answers with the notices, and one
// that landed on an ancestor with where.
const SAVES = {
  directive: [{ ...saved, 'notices?': notices }, { ...saved, 'notices?': notices, id: string, from: string, directive: string }],
  markdown: [content], html: [content], attributes: [content],
  resolve: [saved],
  field: [{ ...saved, notices }],
};
const conflict = { ok: is(false), error: string };
const state = { version: string, directives: byId(string), threads, bases: byId(string), notices };

export const wrongSave = (kind, answer) => misfitAll(SAVES[kind], answer);
// A 412 to a save, to a directive typed before a reply came, to a reply, and to an agent's change.
export const wrongConflict = (answer) => misfitAll([
  conflict, { ...conflict, replies: count }, { ...conflict, directive: string, thread: string }, { ...conflict, id: string }, { ...conflict, id: string, version: string, html: string },
], answer);
export const wrongReplied = (answer) => misfit({ ok: is(true), count, thread: string, before: string, after: string }, answer);
export const wrongAgentChanged = (answer) => misfit({ ok: is(true), id: string, version: string, ids: listOf(string) }, answer);
// An agent's change that can't be made at all: a 400, in JSON.
export const wrongAgentRefused = (answer) => misfit(conflict, answer);
export const wrongScope = (answer) => misfit({ ok: is(true), id: string, version: string, html: string }, answer);
export const wrongScopeGone = (answer) => misfit({ ...conflict, id: string }, answer);
export const wrongState = (answer) => misfit(state, answer);
// The state asked for with ?since=
export const wrongCaughtUp = (answer) => misfit({ ...state, swaps: listOf({ id: string, html: string }), markdowns: byId(orNull(string)) }, answer);
export const wrongAcked = (answer) => misfit({ notices }, answer);
export const wrongDoneAnswer = (answer) => misfit({ announced: (v) => typeof v === 'boolean' }, answer);

const CAUSES = ['directive', 'markdown', 'html', 'attributes', 'resolve', 'field', 'reply', 'agent', 'format', 'disk', 'connect'];
const EVENTS = { change: { version: string, cause: oneOf(...CAUSES), 'id?': string }, notices: { notices } };
export const wrongEvent = (name, data) => (EVENTS[name] ? misfit(EVENTS[name], data, `the ${name} event`) : `no event is named ${name}`);

// One exchange of the tab's with the server: what it sent, and the status and text that came
// back. What's wrong with it, or null.
export function wrongExchange({ url, method = 'GET', body, status, text }) {
  const wrong = wrongIn({ url, method, sent: body === undefined ? undefined : JSON.parse(body), status, text });
  return wrong && `${method} ${url} ${body ?? ''} → ${status}: ${wrong}`;
}

function wrongIn({ url, method, sent, status, text }) {
  const ill = method === 'PUT' ? wrongChange(sent) : method === 'POST' ? ('ack' in sent ? wrongAck(sent) : wrongDone(sent)) : null;
  if (ill) return ill;
  if (status === 412) return wrongConflict(JSON.parse(text));
  if (status !== 200) return null;   // words, for the docket
  const answer = JSON.parse(text);
  if (method === 'PUT') return wrongSave(changeKind(sent), answer);
  if (method === 'POST') return 'ack' in sent ? wrongAcked(answer) : wrongDoneAnswer(answer);
  return url.includes('?since=') ? wrongCaughtUp(answer) : wrongState(answer);
}
