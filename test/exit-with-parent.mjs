// Loaded into each server a test spawns: it exits when the test process does, however that one
// ends. A killed test runs no finally, but its end of the server's stdin closes. Without this, a
// run that hit a timeout left its servers alive.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const self = fileURLToPath(import.meta.url);

// What goes before the server's file in the spawn's arguments.
export const exitWithParent = ['--import', pathToFileURL(self).href];

if (process.argv[1] && path.basename(process.argv[1]) === 'server.mjs') {
  process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();
  process.stdin.unref?.();
}
