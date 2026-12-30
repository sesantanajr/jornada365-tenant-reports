/**
 * Names a script uses and nobody gave it: not declared in the file, not received from portal.js, not a
 * name of the browser. Run by packs.test.js in a process of its own, because the parser is the one Node
 * carries inside (node --expose-internals): the plugin has no build step and no dependency to bring one.
 * Prints {"file": ["name", …]} for the files given.
 */
'use strict';
const fs = require('node:fs');
let acorn;
try { acorn = require('internal/deps/acorn/acorn/dist/acorn'); } catch (e) { process.stdout.write('null'); process.exit(0); }

const BROWSER = new Set(('window document location navigator console history performance localStorage sessionStorage crypto fetch atob btoa '
  + 'setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame queueMicrotask structuredClone '
  + 'URL URLSearchParams Blob File FileReader Image Intl JSON Math Date Number String Boolean Array Object Map Set WeakMap WeakSet Promise Symbol RegExp '
  + 'Error TypeError RangeError SyntaxError ReferenceError DOMException AbortController AbortSignal CustomEvent Event KeyboardEvent MutationObserver '
  + 'ResizeObserver IntersectionObserver BroadcastChannel TextEncoder TextDecoder Uint8Array Uint16Array Uint32Array Int32Array Float64Array ArrayBuffer '
  + 'DataView WebAssembly CompressionStream DecompressionStream Response Request Headers FormData DOMParser XMLSerializer HTMLElement Element Node '
  + 'parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI undefined NaN Infinity globalThis arguments '
  + 'matchMedia getComputedStyle confirm prompt open print scrollTo innerWidth innerHeight devicePixelRatio BigInt Reflect Proxy CSS MessageChannel createImageBitmap').split(' '));

const each = (node, visit, parent = null, key = null) => {
  if (!node || typeof node.type !== 'string') return;
  visit(node, parent, key);
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((child) => each(child, visit, node, k));
    else if (v && typeof v.type === 'string') each(v, visit, node, k);
  }
};
const bound = (pattern, into) => {
  if (!pattern) return;
  if (pattern.type === 'Identifier') into.add(pattern.name);
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => bound(p.type === 'RestElement' ? p.argument : p.value, into));
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((e) => bound(e, into));
  else if (pattern.type === 'AssignmentPattern') bound(pattern.left, into);
  else if (pattern.type === 'RestElement') bound(pattern.argument, into);
};

const out = {};
for (const file of process.argv.slice(2)) {
  const ast = acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script' });
  const declared = new Set(), used = new Map();
  each(ast, (n, parent, key) => {
    if (n.type === 'VariableDeclarator') bound(n.id, declared);
    else if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') { if (n.id) declared.add(n.id.name); n.params.forEach((p) => bound(p, declared)); }
    else if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') { if (n.id) declared.add(n.id.name); }
    else if (n.type === 'CatchClause') bound(n.param, declared);
    else if (n.type === 'Identifier') {
      if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return;
      if (parent.type === 'Property' && key === 'key' && !parent.computed && !parent.shorthand) return;
      if ((parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && key === 'key' && !parent.computed) return;
      if (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') return;
      if (!used.has(n.name)) used.set(n.name, n.start);
    }
  });
  out[file] = [...used.keys()].filter((name) => !declared.has(name) && !BROWSER.has(name)).sort();
}
process.stdout.write(JSON.stringify(out));
