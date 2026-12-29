// The tab's spans: its random IDs, its clock, and the spans it posts to the server. Tier III.

export function randomHex(bytes) {
  var a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
}

export function clock() { return performance.timeOrigin + performance.now(); }

// When the server has telemetry on, the client records spans for its saves and posts them to
// the server, which sends them on with its own. No SDK: a span is a plain object, and the
// server makes an OTel span with the same IDs and times. Off, startSpan returns null and
// nothing is recorded.
// path: where they post. tracing: whether the server has telemetry on.
export function createSpans(path, tracing) {
  var finished = [];        // ended spans, not yet posted
  var flushTimer = null;

  // A span without a parent starts a trace. kind 'client' marks a span that a server span continues.
  function startSpan(name, parent, attributes, kind) {
    if (!tracing) return null;
    return {
      name: name, kind: kind,
      traceId: parent ? parent.traceId : randomHex(16), spanId: randomHex(8),
      parentSpanId: parent ? parent.spanId : undefined,
      start: clock(), attributes: attributes || {}, text: {}, events: []
    };
  }

  // A moment in a span. Honeycomb draws it as a dot on the span's bar.
  function addEvent(span, name, attributes) {
    if (span && !span.end) span.events.push({ name: name, time: clock(), attributes: attributes || {} });
  }

  // The page's words on a span, or yours. They go in text, apart from attributes: the server drops
  // text unless HRV_TELEMETRY_TEXT=1. The length is an attribute, and always goes. Honeycomb caps
  // a string attribute at 64 KB; the length keeps the full count.
  function setText(span, name, s) {
    span.text[name] = s.length > 50000 ? s.slice(0, 50000) : s;
    span.attributes[name + '.length'] = s.length;
  }

  // Ending a span twice keeps the first end.
  function endSpan(span, error) {
    if (!span || span.end) return;
    span.end = clock();
    if (error) span.error = String(error);
    finished.push(span);
    if (!flushTimer) flushTimer = setTimeout(flushSpans, 2000);
  }

  function flushSpans() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (finished.length === 0) return;
    var body = JSON.stringify(finished);
    finished = [];
    navigator.sendBeacon(path, new Blob([body], { type: 'application/json' }));
  }

  return { startSpan, addEvent, setText, endSpan, flushSpans };
}
