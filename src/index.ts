#!/usr/bin/env node
import { startDaemon } from './daemon/loop.js';

const [, , cmd, sub] = process.argv;

if (cmd === 'dashboard') {
  const { dashboard } = await import('./dashboard/server.js');
  await dashboard(sub !== '--no-open');
} else if (cmd === '--version' || cmd === '-v') {
  const { readFile } = await import('node:fs/promises');
  console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
} else if (cmd === 'daemon') {
  await startDaemon();
} else if (cmd === 'service' && sub === 'install') {
  const { installService } = await import('./service.js');
  console.log(`service installed: ${await installService()}`);
} else {
  const { runTui } = await import('./tui/run.js');
  await runTui();
}
