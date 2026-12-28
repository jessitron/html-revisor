// The joiner: ES modules in, one classic script out. Made-up modules run in a bare context;
// each logs what it does with say().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { joinModules } from '../domain/client-script.mjs';
import { parse } from '../domain/canonical.mjs';
import { readClientAssets } from '../interface/files.mjs';
import { withServer } from './client-lib.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// What the modules say, run from client/main.mjs.
function run(sources) {
  const said = [];
  vm.runInNewContext(joinModules(sources, 'client/main.mjs'), { say: (s) => said.push(s) });
  return said;
}

test('modules run dependencies first, and one that nothing imports stays out', () => {
  const sources = {
    'client/main.mjs': "import { b } from './b.mjs';\nimport { a } from './a.mjs';\nsay(`main ${b} ${a}`);",
    'client/a.mjs': "say('a');\nexport const a = 'A';",
    'client/b.mjs': "import { a } from './a.mjs';\nsay('b');\nexport const b = a + 'B';",
    'client/unused.mjs': "say('unused');",
  };
  assert.deepEqual(run(sources), ['a', 'b', 'main AB A']);
  assert.doesNotMatch(joinModules(sources, 'client/main.mjs'), /unused/);
});

test('an import can rename, span lines, end in a comma, carry a comment, and climb directories', () => {
  assert.deepEqual(run({
    'client/main.mjs': "import {\n  one,\n  two as deux,\n} from './domain/x.mjs';   // both\nsay(one + deux);",
    'client/domain/x.mjs': "import { KEEP as word } from '../../domain/protocol.mjs';\nexport const one = 1;\nexport const two = word;",
    'domain/protocol.mjs': "export const KEEP = 'keep';",
  }), ['1keep']);
});

test('each form of export comes through', () => {
  assert.deepEqual(run({
    'client/main.mjs': "import { f, g, c, K, $d } from './x.mjs';\nsay([f(), typeof g().then, c, new K().k, $d].join(' '));",
    'client/x.mjs': "export function f() { return 'f'; }\nexport async function g() {}\nexport const c = 'c';\nexport class K { k = 'k'; }\nexport const $d = 'd';",
  }), ['f function c k d']);
});

test('two modules can use one private name, and neither is a global', () => {
  assert.deepEqual(run({
    'client/main.mjs': "import { a } from './a.mjs';\nimport { b } from './b.mjs';\nvar hidden = 'main';\nsay([a(), b(), hidden, typeof globalThis.hidden].join(' '));",
    'client/a.mjs': "var hidden = 'a';\nexport function a() { return hidden; }",
    'client/b.mjs': "var hidden = 'b';\nexport function b() { return hidden; }",
  }), ['a b main undefined']);
});

test('a module two others import runs once, and they share it', () => {
  assert.deepEqual(run({
    'client/main.mjs': "import { a } from './a.mjs';\nimport { b } from './b.mjs';\nsay(String(a === b));",
    'client/a.mjs': "import { shared } from './shared.mjs';\nexport const a = shared;",
    'client/b.mjs': "import { shared } from './shared.mjs';\nexport const b = shared;",
    'client/shared.mjs': "say('shared');\nexport const shared = {};",
  }), ['shared', 'true']);
});

test('modules are strict, as a browser runs them', () => {
  assert.throws(() => run({ 'client/main.mjs': 'undeclared = 1;' }), { name: 'ReferenceError' });
});

test('a module keeps its lines, imports and all, and may end in a comment', () => {
  const main = "import {\n  a,\n} from './a.mjs';\nsay(a);\n// the end";
  const script = joinModules({ 'client/main.mjs': main, 'client/a.mjs': "export const a = '$1 $& $$';" }, 'client/main.mjs').split('\n');
  const start = script.findIndex((line) => line === '// client/main.mjs') + 2;
  assert.deepEqual(script.slice(start, start + 5), ['', '', '', 'say(a);', '// the end']);
  assert.ok(script.includes("const a = '$1 $& $$';"));
});

// what: [the module's text, the error's words]
const REFUSED = {
  'a default import': ["import a from './x.mjs';", /can't take "import a from/],
  'a namespace import': ["import * as x from './x.mjs';", /can't take "import \* as x/],
  'an import for its effects': ["import './x.mjs';", /can't take "import '/],
  'an import in double quotes': ['import { a } from "./x.mjs";', /can't take "import \{ a \}/],
  'an import of a package': ["import { a } from 'node:fs';", /can't take "import \{ a \}/],
  'an import with no semicolon': ["import { a } from './x.mjs'", /can't take "import \{ a \}/],
  'code after an import': ["import { a } from './x.mjs'; say(a);", /can't take "import \{ a \}/],
  'a name it can\'t read': ["import { a b } from './x.mjs';", /can't read the import of "a b"/],
  'a default export': ['export default 1;', /can't take "export default/],
  'an export list': ['const a = 1;\nexport { a };', /can't take "export \{ a \}/],
  'a re-export': ["export * from './x.mjs';", /can't take "export \*/],
  'an exported let': ['export let a = 1;', /can't take "export let/],
  'an exported var': ['export var a = 1;', /can't take "export var/],
  'an exported generator': ['export function* a() {}', /can't take "export function\*/],
  'an exported pattern': ['export const { a } = {};', /can't take "export const \{/],
  'a dynamic import': ["  import ('./x.mjs');", /import\(/],
  'import.meta': ['say(import.meta.url);', /import\.meta/],
  'a missing file': ["import { a } from './gone.mjs';", /no module client\/gone\.mjs/],
  'a name the module doesn\'t export': ["import { a, hidden } from './x.mjs';", /client\/x\.mjs exports no hidden/],
  'a name every object has': ["import { constructor } from './x.mjs';", /exports no constructor/],
  'itself': ["import { a } from './main.mjs';", /imports itself: client\/main\.mjs → client\/main\.mjs/],
  'the end of a script': ["say('</SCRIPT>');", /holds <\/script/],
  'an open HTML comment': ["say('<!-- a -->' + '<!-- b');", /holds a <!--/],
};
for (const [what, [text, words]] of Object.entries(REFUSED)) {
  test(`the joiner refuses ${what}, and names the file`, () => {
    const sources = { 'client/main.mjs': text, 'client/x.mjs': 'const hidden = 1;\nexport const a = 1;' };
    assert.throws(() => joinModules(sources, 'client/main.mjs'), (e) => {
      assert.match(e.message, /^client\/main\.mjs: /);
      assert.match(e.message, words);
      return true;
    });
  });
}

test('the joiner refuses a cycle, and shows it', () => {
  assert.throws(() => joinModules({
    'client/main.mjs': "import { a } from './a.mjs';",
    'client/a.mjs': "import { b } from './b.mjs';\nexport const a = 1;",
    'client/b.mjs': "import { a } from './a.mjs';\nexport const b = 1;",
  }, 'client/main.mjs'), { message: 'client/a.mjs: imports itself: client/a.mjs → client/b.mjs → client/a.mjs' });
});

test('the joiner refuses an entry that isn\'t there', () => {
  assert.throws(() => joinModules({}, 'client/main.mjs'), { message: 'the client: no module client/main.mjs' });
});

test('a closed HTML comment, and words that only look like imports, come through', () => {
  assert.deepEqual(run({ 'client/main.mjs': "var important = '<!--hrv-keep 1-->', exports = 1;\nimportant += exports;\nsay(important);" }), ['<!--hrv-keep 1-->1']);
});

test('domain/protocol.mjs joins, and what the page runs is what the server imports', async () => {
  const protocol = await import('../domain/protocol.mjs');
  const names = Object.keys(protocol).sort();
  const [said] = run({
    'client/main.mjs': `import { ${names.join(', ')} } from '../domain/protocol.mjs';\nsay(JSON.stringify([${names.map((n) => `String(${n})`).join(', ')}, changeBody('directive', '1', 'b', 'words', { session: 's' })]));`,
    'domain/protocol.mjs': fs.readFileSync(path.join(root, 'domain/protocol.mjs'), 'utf8'),
  });
  assert.deepEqual(JSON.parse(said), [...names.map((n) => String(protocol[n])), protocol.changeBody('directive', '1', 'b', 'words', { session: 's' })]);
});

test('the client\'s files are read by their paths from the root, the protocol among them', async () => {
  const { css, modules } = await readClientAssets();
  assert.match(css, /#hrv-layer/);
  for (const p of ['client/main.mjs', 'domain/protocol.mjs']) assert.equal(modules[p], fs.readFileSync(path.join(root, p), 'utf8'));
  assert.deepEqual(Object.keys(modules).filter((p) => !/^client\/.+\.mjs$/.test(p)), ['domain/protocol.mjs']);
});

test('the real client joins and compiles, and a served page carries it whole, as its last script', () =>
  withServer(async (s) => {
    const { modules } = await readClientAssets();
    const script = joinModules(modules, 'client/main.mjs');
    new vm.Script(script);
    const document = parse(await (await fetch(`${s.base}/page.html`)).text());
    const served = [...document.querySelectorAll('script')].at(-1);
    assert.equal(served.id, 'hrv-client');
    assert.equal(served.getAttribute('type'), null, 'a classic script, which runs in place');
    assert.ok(served.textContent === script, 'the page carries the script as it was joined');
  }));
