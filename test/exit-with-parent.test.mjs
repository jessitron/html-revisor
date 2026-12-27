// A test process that is killed takes the server it spawned with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { env } from './acceptance-lib.mjs';
import { until } from './client-lib.mjs';

const lib = new URL('./acceptance-lib.mjs', import.meta.url).href;
const holdsAServer = `
  import { withServer } from ${JSON.stringify(lib)};
  await withServer(async (s) => {
    console.log(JSON.stringify({ base: s.base, dir: s.dir }));
    await new Promise((r) => setTimeout(r, 30_000));
  }, []);`;

const answers = (url) => fetch(url).then(() => true, () => false);

test('a server a test spawned stops when the test process is killed', async () => {
  const parent = spawn(process.execPath, ['--input-type=module', '-e', holdsAServer], { env });
  let out = '';
  parent.stdout.on('data', (d) => (out += d));
  await until(() => out.includes('\n'), 10_000);
  const { base, dir } = JSON.parse(out);
  try {
    assert.ok(await answers(base), 'up while its test runs');
    parent.kill('SIGKILL');
    await until(async () => !(await answers(base)), 10_000);
  } finally {
    parent.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
