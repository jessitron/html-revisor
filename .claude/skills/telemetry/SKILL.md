---
name: telemetry
description: Add or change spans in html-revisor, or check its telemetry in real Honeycomb. Use when touching startActiveSpan, span.end, addEvent, or recordException in server.mjs or interface/telemetry.mjs, or when looking up a trace or save timing in Honeycomb.
---

# Telemetry in html-revisor

OBSERVABILITY.html explains what the spans are and links Honeycomb queries for them.

## Server spans need `spanTime()`

Server spans take their times from `spanTime()` in `interface/telemetry.mjs`, to the microsecond. A new `startActiveSpan`, `span.end()`, `addEvent`, or `recordException` on a server span passes `spanTime()`; without it the SDK stamps whole milliseconds, and steps in one request claim the same start.

A test of what the client puts on a span goes in the client test tab (see `test/CLAUDE.md`).

## Checking against real Honeycomb

- `.be` (globally git-excluded; never print its values) holds an ingest key for team modernity, env local, and the `OTEL_EXPORTER_OTLP_*` vars built from it. The worktree guard refuses `source .be`; run the test under `with-be` instead: `with-be node --test test/telemetry.test.mjs`. In a worktree it reads the main checkout's `.be`.
- The ingest key can't query. Find the spans with the honeycomb-modernity MCP: `get_trace` on the trace ID the test prints, env `local`.
- To find saves that wrote nothing, query `hrv.wrote = false` on `PUT change`. A "no write file child" filter breaks when a trace holds more than one PUT.
- Step times on the big page swing between runs (write file 47 ms in one, 383 in the next), so compare p50 and p90, not max alone.
