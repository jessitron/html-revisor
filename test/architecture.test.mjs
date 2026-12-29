// Architecture: the import graph of the code, read from the source. No module imports itself
// through others, and the three tiers each keep to their own files, with dependencies
// pointing down:
//   Tier I   orchestration: the entry points, at the top level (the Contract names their paths)
//   Tier II  domain: domain/, pure functions
//   Tier III interface: interface/, the gateways to the world, and vendor/, the libraries
// The domain imports no gateway. A domain module that needs one partway through declares a port,
// a parameter of the shape it needs, and orchestration passes the adapter in: no import.
//
// The client is an app of its own with the same tiers, under client/: client/*.mjs is Tier I,
// client/domain/ Tier II, client/interface/ Tier III. It runs in the page, and shares one file
// with the server, domain/protocol.mjs. The server reads it as text (domain/client-script.mjs
// joins it) and never imports it. Its Tier I modules don't import each other: client/main.mjs
// imports them all, and connects them with callbacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SKIP = new Set(['vendor', 'test', 'node_modules', '.claude', '.git', '.yaks']);

// Every .mjs file of ours, as a path from the root.
function sources(dir = ROOT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return e.name.endsWith('.mjs') ? [path.relative(ROOT, full)] : [];
  });
}

// What a file imports: './x.mjs' resolved to a path from the root, 'node:fs' as it is.
// Static imports, re-exports, and dynamic import() of a string.
function importsOf(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const specifiers = [...text.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm)]
    .map((m) => m[1] ?? m[2] ?? m[3]);
  return specifiers.map((s) => (s.startsWith('.') ? path.normalize(path.join(path.dirname(file), s)) : s));
}

const graph = () => new Map(sources().map((f) => [f, importsOf(f)]));

// ---- Tiers ----------------------------------------------------------------

const TIER_DIRS = { domain: 2, interface: 3, vendor: 3 };
const isClient = (file) => file.startsWith('client/');
const tierOf = (file) => {
  const within = isClient(file) ? file.slice('client/'.length) : file;
  return within.includes('/') ? TIER_DIRS[within.split('/')[0]] : 1;
};
const PROTOCOL = 'domain/protocol.mjs';
const CLIENT_MAIN = 'client/main.mjs';

// The domain is pure: it computes, and these are the only builtins it needs to.
const DOMAIN_BUILTINS = new Set(['node:crypto']);
// The world outside the process. Only the gateways in interface/ reach it.
const OUTSIDE = new Set(['node:fs', 'node:fs/promises', 'node:child_process']);

// The client's domain has no page, network, or clock: those come through ports.
const PAGE_NAMES = /\b(document|window|fetch|location|navigator|localStorage|setTimeout|performance|EventSource|crypto)\b/g;

// Source with its comments, strings, and regexes out. A template literal keeps what is in its
// ${}, which is code.
const NOT_CODE = /\/\*[\s\S]*?\*\/|\/\/.*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|(?<=(?:[(,=:[!&|?{};]|\breturn)\s*)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/g;
const codeOf = (text) => text.replace(NOT_CODE, (s) => (s[0] === '`' ? (s.match(/\$\{[^}]*\}/g) ?? []).join(' ') : ' '));

// Each rule broken, as "<file>: <what>". text: a file's source, for the purity check.
function violations(edges, text = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')) {
  const found = [];
  for (const [file, imports] of edges) {
    const tier = tierOf(file);
    if (!tier) {
      found.push(`${file}: in no tier`);
      continue;
    }
    if (file === PROTOCOL && imports.length) found.push(`${file}: the protocol imports ${imports.join(', ')}`);
    for (const target of imports) {
      if (isClient(file) && !isClient(target) && target !== PROTOCOL) {
        found.push(`${file}: the client imports ${target}`);
        continue;
      }
      if (!isClient(file) && isClient(target)) {
        found.push(`${file}: the server imports ${target}`);
        continue;
      }
      if (target.startsWith('node:')) {
        if (tier === 2 && !DOMAIN_BUILTINS.has(target)) found.push(`${file}: domain imports ${target}`);
        if (tier !== 3 && OUTSIDE.has(target)) found.push(`${file}: only interface/ imports ${target}`);
        continue;
      }
      const to = tierOf(target);
      if (!to) found.push(`${file}: imports ${target}, in no tier`);
      else if (to < tier) found.push(`${file}: Tier ${tier} imports ${target}, Tier ${to}`);
      else if (tier === 2 && !/^((client\/)?domain|vendor)\//.test(target)) found.push(`${file}: domain imports ${target}`);
      else if (tier === 1 && to === 1 && isClient(file) && file !== CLIENT_MAIN) found.push(`${file}: only client/main.mjs imports ${target}, Tier 1`);
      else if (tier === 1 && target.startsWith('vendor/')) found.push(`${file}: orchestration imports ${target}`);
    }
    if (tier === 2 && /\b(process|console)\./.test(text(file))) found.push(`${file}: domain uses process or console`);
    if (tier === 2 && isClient(file)) {
      for (const name of new Set(codeOf(text(file)).match(PAGE_NAMES))) found.push(`${file}: domain uses ${name}`);
    }
  }
  return found;
}

test('dependencies point down, and each tier keeps to its own files', () => {
  assert.deepEqual(violations(graph()), []);
});

test('the tier rules catch each kind of violation', () => {
  const edges = new Map([
    ['domain/a.mjs', ['server.mjs', 'interface/files.mjs', 'node:fs', 'node:crypto', 'vendor/lib.mjs', 'domain/b.mjs']],
    ['domain/b.mjs', []],
    ['interface/files.mjs', ['domain/b.mjs', 'node:fs']],
    ['server.mjs', ['node:child_process', 'vendor/lib.mjs', 'domain/a.mjs', 'interface/files.mjs', 'node:http']],
    ['scripts/x.mjs', []],
  ]);
  const text = (file) => (file === 'domain/b.mjs' ? 'console.log(1)' : '');
  assert.deepEqual(violations(edges, text), [
    'domain/a.mjs: Tier 2 imports server.mjs, Tier 1',
    'domain/a.mjs: domain imports interface/files.mjs',
    'domain/a.mjs: domain imports node:fs',
    'domain/a.mjs: only interface/ imports node:fs',
    'domain/b.mjs: domain uses process or console',
    'interface/files.mjs: Tier 3 imports domain/b.mjs, Tier 2',
    'server.mjs: only interface/ imports node:child_process',
    'server.mjs: orchestration imports vendor/lib.mjs',
    'scripts/x.mjs: in no tier',
  ]);
});

test('the client\'s rules catch each kind of violation', () => {
  const edges = new Map([
    ['client/main.mjs', ['client/box.mjs', 'client/domain/a.mjs', 'client/interface/x.mjs', 'domain/protocol.mjs', 'domain/scopes.mjs', 'server.mjs', 'node:crypto', 'vendor/lib.mjs']],
    ['client/box.mjs', ['client/editing.mjs', 'client/main.mjs', 'client/domain/a.mjs', 'client/interface/x.mjs', 'domain/protocol.mjs']],
    ['client/domain/a.mjs', ['client/domain/b.mjs', 'domain/protocol.mjs', 'client/interface/x.mjs', 'client/main.mjs', 'domain/bases.mjs', 'node:crypto']],
    ['client/domain/b.mjs', []],
    ['client/interface/x.mjs', ['client/interface/y.mjs', 'client/domain/a.mjs', 'domain/protocol.mjs', 'interface/files.mjs', 'node:fs']],
    ['client/other/z.mjs', []],
    ['server.mjs', ['client/main.mjs']],
    ['domain/bases.mjs', ['client/domain/a.mjs']],
    ['domain/protocol.mjs', ['domain/bases.mjs']],
  ]);
  const uses = ['document', 'window', 'fetch', 'location', 'navigator', 'localStorage', 'setTimeout', 'performance', 'EventSource', 'crypto'];
  const text = (file) => (file === 'client/domain/b.mjs' ? uses.map((name) => `${name}.x;`).join('\n') : '');
  assert.deepEqual(violations(edges, text), [
    'client/main.mjs: the client imports domain/scopes.mjs',
    'client/main.mjs: the client imports server.mjs',
    'client/main.mjs: the client imports node:crypto',
    'client/main.mjs: the client imports vendor/lib.mjs',
    'client/box.mjs: only client/main.mjs imports client/editing.mjs, Tier 1',
    'client/box.mjs: only client/main.mjs imports client/main.mjs, Tier 1',
    'client/domain/a.mjs: domain imports client/interface/x.mjs',
    'client/domain/a.mjs: Tier 2 imports client/main.mjs, Tier 1',
    'client/domain/a.mjs: the client imports domain/bases.mjs',
    'client/domain/a.mjs: the client imports node:crypto',
    ...uses.map((name) => `client/domain/b.mjs: domain uses ${name}`),
    'client/interface/x.mjs: Tier 3 imports client/domain/a.mjs, Tier 2',
    'client/interface/x.mjs: Tier 3 imports domain/protocol.mjs, Tier 2',
    'client/interface/x.mjs: the client imports interface/files.mjs',
    'client/interface/x.mjs: the client imports node:fs',
    'client/other/z.mjs: in no tier',
    'server.mjs: the server imports client/main.mjs',
    'domain/bases.mjs: the server imports client/domain/a.mjs',
    'domain/protocol.mjs: the protocol imports domain/bases.mjs',
  ]);
});

test('the page\'s names count in code, and not in comments, strings, or regexes', () => {
  const names = (text) => codeOf(text).match(PAGE_NAMES) ?? [];
  assert.deepEqual(names("// window\n/* the\n document */ say('fetch', \"it's crypto\", `location ${x}`, /['\"/]window/g);"), []);
  assert.deepEqual(names("var a = b / c; window.x = /'/; say(`at ${location.href}`); document.y = 'https://z';"), ['window', 'location', 'document']);
});

// Each cycle as the list of files around it, first file repeated at the end.
function cycles(edges) {
  const found = [];
  const done = new Set();
  const visit = (file, trail) => {
    const at = trail.indexOf(file);
    if (at >= 0) return found.push([...trail.slice(at), file]);
    if (done.has(file)) return;
    for (const next of edges.get(file) ?? []) if (edges.has(next)) visit(next, [...trail, file]);
    done.add(file);
  };
  for (const file of edges.keys()) visit(file, []);
  return found;
}

test('the source files are found, imports and all', () => {
  const edges = graph();
  assert.ok(edges.has('server.mjs'));
  assert.ok(edges.get('server.mjs').includes('node:http'));
});

test('no import cycles', () => {
  assert.deepEqual(cycles(graph()).map((c) => c.join(' → ')), []);
});

test('the cycle finder finds a cycle', () => {
  const edges = new Map([['a', ['b']], ['b', ['c']], ['c', ['a']], ['d', ['a']]]);
  assert.deepEqual(cycles(edges), [['a', 'b', 'c', 'a']]);
});
