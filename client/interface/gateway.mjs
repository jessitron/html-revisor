// The gateway to the server: the tab's requests, each to the page's own address, and the events
// it hears there. Bodies and answers are in the shapes of domain/protocol.mjs. Each request gives
// a promise of its answer, which fails with the words for what went wrong. span: the request's,
// if the tab records one; a span of the server's continues it. answered(status) hears the answer's
// status as its headers arrive, before the body is read. Tier III.

function withSpan(headers, span) {
  if (span) headers.traceparent = '00-' + span.traceId + '-' + span.spanId + '-01';
  return headers;
}

// The browser refuses a request that outlives the page (keepalive) once those on their way pass
// 64 KB in all, so a big one goes as a plain request, which a page that closes at once can still lose.
var KEEPALIVE_MAX = 60000;
function putOptions(outlive, body, headers) {
  var options = { method: 'PUT', headers: headers, body: JSON.stringify(body) };
  if (outlive && new Blob([options.body]).size < KEEPALIVE_MAX) options.keepalive = true;
  return options;
}

// A change. A refusal (412) is an answer too. outlive: whether the request should outlive the page.
export function putChange(body, outlive, span, answered) {
  var headers = withSpan({ 'Content-Type': 'application/json' }, span);
  return fetch(location.pathname, putOptions(outlive, body, headers)).then(function (res) {
    if (answered) answered(res.status);
    if (res.ok || res.status === 412) return res.json();
    return res.text().then(function (t) {
      throw new Error(t || ('HTTP ' + res.status));
    });
  });
}

export function postDone(body, span, answered) {
  return fetch(location.pathname, {
    method: 'POST',
    headers: withSpan({ 'Content-Type': 'application/json' }, span),
    body: JSON.stringify(body)
  }).then(function (res) {
    answered(res.status);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

export function postAck(body) {
  return fetch(location.pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

// The page's state now. since: the version the page shows, so the answer carries what to swap in.
export function getState(since, span) {
  var headers = withSpan({ Accept: 'application/json' }, span);
  return fetch(location.pathname + '?since=' + encodeURIComponent(since || 'none'), { headers: headers, cache: 'no-store' }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

// Hear the server's events: handlers holds a function for each event's name, called with its data.
export function hearEvents(handlers) {
  if (!window.EventSource) return;
  var events = new EventSource(location.pathname);
  Object.keys(handlers).forEach(function (name) {
    events.addEventListener(name, function (e) {
      var heard;
      try { heard = JSON.parse(e.data); } catch (err) { return; }
      handlers[name](heard);
    });
  });
}
