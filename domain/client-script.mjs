// The client's script: its ES modules joined into the one classic script a served page carries.
// Tier II, a pure function over text, with no imports.
//
// It is no parser. It knows two forms, each at the start of a line, and throws on any other
// import or export there, so a form it doesn't know fails the GET and not the page:
//   import { a, b as c } from './x.mjs';     the names may span lines
//   export function|async function|const|class name
// It reads a line's start wherever it is, so a comment or a template literal with a line that
// starts with "import" or "export" throws too. Indented ones it leaves for the JavaScript
// parser to refuse; client-script.test.mjs compiles the real client.
//
// Each module becomes a function that runs once and returns its exports, after the modules it
// imports. Its lines stay lines: an import leaves its newlines behind.

const IMPORT = /^import\s*\{([^{}]*)\}\s*from\s*'(\.\.?\/[^'\n]+)';(?=[ \t]*(?:\/\/.*)?$)/gm;
const EXPORT = /^export (?=(?:async function|function|const|class) ([\w$]+))/gm;
const NAME = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/;

// sources: {path: text}, paths from the root, with /. entry: the path of the module to start
// from. The script holds the modules entry reaches, and no others.
export function joinModules(sources, entry) {
  const joined = new Map();   // path -> {variable, exports}, dependencies first
  const pieces = [];

  const add = (path, trail) => {
    if (trail.includes(path)) throw new Error(`${path}: imports itself: ${[...trail.slice(trail.indexOf(path)), path].join(' → ')}`);
    if (joined.has(path)) return joined.get(path);
    if (!Object.hasOwn(sources, path)) throw new Error(`${trail.at(-1) ?? 'the client'}: no module ${path}`);
    const { imports, exports, body } = read(path, sources[path]);
    const lines = imports.map(({ names, from }) => {
      const target = resolve(path, from);
      const module = add(target, [...trail, path]);
      for (const { name } of names) {
        if (!module.exports.includes(name)) throw new Error(`${path}: ${target} exports no ${name}`);
      }
      return `const { ${names.map(({ name, as }) => (as ? `${name}: ${as}` : name)).join(', ')} } = ${module.variable}; `;
    });
    const variable = `$${joined.size}`;
    pieces.push(`// ${path}\nconst ${variable} = (function () { ${lines.join('')}\n${body}\nreturn { ${exports.join(', ')} };\n})();\n`);
    joined.set(path, { variable, exports });
    return joined.get(path);
  };

  add(entry, []);
  return `(function () {\n'use strict';\n${pieces.join('')}})();\n`;
}

// One module's text, taken apart: {imports: [{names: [{name, as}], from}], exports: [name], body}
function read(path, text) {
  const refuse = (what) => { throw new Error(`${path}: ${what}`); };
  // Either would end the script early, or keep it from ending, in the page's HTML.
  if (/<\/script/i.test(text)) refuse('holds </script, which would end the script in the page');
  if (opensComment(text)) refuse('holds a <!-- with no --> after it, which can hide the end of the script in the page');
  if (/\bimport\s*\(/.test(text)) refuse('import( has no module to load in the page');
  if (/\bimport\s*\.\s*meta\b/.test(text)) refuse('import.meta means nothing in a joined script');

  const imports = [];
  const exports = [];
  const body = text
    .replace(IMPORT, (statement, list, from) => {
      const names = list.split(',').map((s) => s.trim());
      if (names.at(-1) === '') names.pop();   // a comma after the last name
      imports.push({
        from,
        names: names.map((s) => {
          const [, name, as] = NAME.exec(s) ?? refuse(`can't read the import of "${s}" from ${from}`);
          return { name, as };
        }),
      });
      return statement.replace(/[^\n]/g, '');
    })
    .replace(EXPORT, (_, name) => {
      exports.push(name);
      return '';
    });
  const odd = /^(?:import|export)\b.*/m.exec(body);
  if (odd) refuse(`the joiner can't take "${odd[0]}"`);
  return { imports, exports, body };
}

function opensComment(text) {
  const last = text.lastIndexOf('<!--');
  return last >= 0 && !text.includes('-->', last + 4);
}

// './x.mjs' as the module at path means it, as a path from the root.
function resolve(path, from) {
  const parts = path.split('/').slice(0, -1);
  for (const part of from.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}
