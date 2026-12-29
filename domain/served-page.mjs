// The served page: the file's document with the client and its data added. Tier II, a pure
// function over a DOM. Appended to the served copy, never written to the file, so none of it
// has an ID.
import { ID } from './identity.mjs';
import { collectDirectives, threadsOf, removeThreads } from './directives.mjs';
import { basesOf } from './bases.mjs';
import { PAGE_DATA } from './protocol.mjs';
import { justRun } from './step-port.mjs';

// What a tab keeps of the page besides its HTML: each element's directive, the settled turns of
// each thread, and every element's base. Lifts the threads out of the document.
export function tabStateOf(document, author, step = justRun) {
  const { directives, threads } = step('directives', () => {
    const found = { directives: collectDirectives(document, author), threads: threadsOf(document, author) };
    removeThreads(document, author);
    return found;
  });
  const bases = step('bases', () => basesOf(document.querySelectorAll(`[${ID}]`), author));
  return { directives, threads, bases };
}

// directives: {id: text}, each element's open turn. threads: {id: [{prefix, text}]}, the settled
// turns of each thread with a reply. bases: {id: base}, sent back with each change. markdowns:
// {id: markdown}. committed: {id: markdown} at the last commit. css, js: the client's
// stylesheet and its joined script (client-script.mjs).
// notices: [{id, kind}], what changed since you last saw it (notices.mjs).
// replies: an agent answers in the page, so a turn sent is the agent's to work on.
// telemetry: the client records spans for its saves.
export function injectClient(document, { directives, threads = {}, bases, markdowns = {}, committed = {}, notices = [], replies = false, telemetry = false }, version, { css, js }) {
  const head = document.querySelector('head') ?? document.documentElement;
  const body = document.querySelector('body') ?? document.documentElement;

  const style = document.createElement('style');
  style.textContent = css;
  head.appendChild(style);

  const flags = {
    ...(version && { 'data-version': version }), ...(replies && { 'data-replies': '' }), ...(telemetry && { 'data-telemetry': '' }),
  };
  addData(body, PAGE_DATA.directives, directives, flags);
  addData(body, PAGE_DATA.threads, threads);
  addData(body, PAGE_DATA.bases, bases);
  addData(body, PAGE_DATA.markdown, markdowns);
  addData(body, PAGE_DATA.committed, committed);
  addData(body, PAGE_DATA.notices, notices);

  const script = document.createElement('script');
  script.setAttribute('id', 'hrv-client');
  script.textContent = js;
  body.appendChild(script);
}

// A JSON script. Its < are escaped, so no words in the data, yours or the agent's, end it.
function addData(body, id, value, attributes = {}) {
  const script = body.ownerDocument.createElement('script');
  for (const [name, text] of Object.entries({ type: 'application/json', id, ...attributes })) script.setAttribute(name, text);
  script.textContent = JSON.stringify(value).replace(/</g, '\\u003c');
  body.appendChild(script);
}
