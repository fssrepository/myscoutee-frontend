import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compiledDevModules } from './compiled-dev-modules.mjs';

for (const order of [['workspace', 'base'], ['base', 'workspace']]) {
  test(`uses the application adapter registry with ${order[0]} first`, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'compiled-modules-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const write = (name, source) => writeFileSync(join(dir, name), source);
    write('package.json', '{"type":"module"}');
    write('main.js', order.map(name => `import("./${name}.js");`).join('\n'));
    for (const name of order) {
      const root = name === 'workspace' ? 'src/app' : 'node_modules/@fssrepository/myscoutee-base/dist/app';
      write(name + '.js', `// ${root}/shared/core/base/local-adapters.ts
const config = '${name}';
const LOCAL_ADAPTER_TYPES = { LocalUsersService: class Users { static source = config; } };
export {
  config,
  LOCAL_ADAPTER_TYPES
};`);
    }
    const { symbol } = compiledDevModules(dir);
    assert.equal(await symbol('config'), 'workspace');
    assert.equal((await symbol('LocalUsersService')).source, 'workspace');
  });
}
