/** The screens are files of their own (assets/js/views). What each one takes from portal.js, and from the others, must be there. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { read, PLUGIN, VIEWS, PAGE } = require('./portal.js');

/** Names between the braces of "const { a, b } = P;" or "Object.assign(P, { a, b });". */
const names = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);
const kernel = () => new Set(names(read('assets/js/portal.js').match(/const PACK = \{([^}]+)\};/)[1]));

test('every screen file is on the page, and only the ones that exist', () => {
  const files = fs.readdirSync(path.join(PLUGIN, 'assets/js/views')).filter((f) => f.endsWith('.js')).map((f) => 'views/' + f.replace(/\.js$/, '')).sort();
  assert.deepEqual([...VIEWS].sort(), files);
});

test('a script error in any screen file can be reported', () => {
  // core.js names the scripts of the plugin, so that a mistake of another plugin on the page is not sent as ours.
  const [, list] = read('assets/js/core.js').match(/\\b\(([a-z|]+)\)\\\.js\[/);
  const known = new Set(list.split('|'));
  assert.deepEqual([...PAGE, 'auth', 'landing'].map((name) => name.replace('views/', '')).filter((name) => !known.has(name)), []);
});

test('a screen takes from portal.js only what portal.js hands over, and from another screen only what was installed before', () => {
  const handed = kernel(), missing = [];
  for (const view of VIEWS) {
    const code = read('assets/js/' + view + '.js');
    if (view === 'views/overview') {
      // tsc hoists strict mode to the script. Its IIFE must register exactly one lazy view,
      // leave an existing queue intact, and ask for the same dependencies checked below.
      assert.match(code, /^"use strict";/);
      const previous = () => {};
      const queue = [previous];
      const context = { window: { J365Packs: queue } };
      vm.runInNewContext(code, context, { filename: view + '.js' });
      assert.deepEqual(Object.keys(context), ['window']);
      assert.equal(context.window.J365Packs, queue);
      assert.equal(queue[0], previous);
      assert.equal(queue.length, 2);
      const views = {}, requested = new Set();
      queue[1](new Proxy({ views }, { get(target, name) {
        requested.add(name);
        return target[name];
      } }));
      assert.deepEqual(Object.keys(views), ['overview']);
      assert.equal(typeof views.overview, 'function');
      const dependencies = code.match(/const \{([^}]+)\} = P;/);
      assert.ok(dependencies, view + ' declares its pack dependencies');
      assert.deepEqual(requested, new Set(names(dependencies[1])));
    } else {
      assert.match(code, /^\/\*[^]*?\*\/\n\(window\.J365Packs = window\.J365Packs \|\| \[\]\)\.push\(function \(P\) \{\n  'use strict';/, view + ' registers itself as a pack');
    }
    for (const [, list] of code.matchAll(/const \{([^}]+)\} = P;/g)) for (const name of names(list)) if (!handed.has(name)) missing.push(view + ': ' + name);
    for (const [, list] of code.matchAll(/Object\.assign\(P, \{([^}]+)\}\)/g)) for (const name of names(list)) handed.add(name.split(':')[0].trim());
    for (const [, name] of code.matchAll(/\bP\.([A-Za-z_]\w*) = /g)) handed.add(name);
  }
  assert.deepEqual(missing, [], 'names a screen asks for and nobody gives it');
});

test('every picture a screen asks for by its name exists', () => {
  const kernel = read('assets/js/portal.js'), from = kernel.indexOf('  const ICONS = {');
  const drawn = new Set([...kernel.slice(from, kernel.indexOf('\n  };', from)).matchAll(/^\s+'?([\w-]+)'?:\s*['"`]</gm)].map(([, name]) => name));
  assert.ok(drawn.size > 30, 'the pictures were read');
  const missing = [];
  for (const name of PAGE) {
    const code = read('assets/js/' + name + '.js');
    // icon('name'), and the picture beside the title of a group: ['Title', 'name', [numbers]].
    for (const [, asked] of [...code.matchAll(/\bicon\('([\w-]+)'/g), ...code.matchAll(/\[\s*'[^'\n]+',\s*'([\w-]+)',\s*\[/g)]) if (!drawn.has(asked)) missing.push(name + ': ' + asked);
  }
  assert.deepEqual(missing, []);
});

test('no script uses a name that nobody gave it', (t) => {
  const files = [...new Set([...PAGE, 'auth', 'landing'])].map((name) => path.join(PLUGIN, 'assets/js', name + '.js'));
  const found = JSON.parse(execFileSync(process.execPath, ['--expose-internals', path.join(__dirname, 'names.js'), ...files], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } }));
  if (!found) return t.skip('this Node does not carry the parser');
  const unknown = Object.entries(found).filter(([, list]) => list.length).map(([file, list]) => path.basename(file) + ': ' + list.join(', '));
  assert.deepEqual(unknown, []);
});
