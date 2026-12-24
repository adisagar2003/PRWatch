#!/usr/bin/env node
import { HELP, unknownCommand, wantsHelp } from './cli.js';
import { startDaemon } from './daemon/loop.js';

const args = process.argv.slice(2);
const [cmd, sub] = args;

if (wantsHelp(args)) {
  process.stdout.write(HELP);
} else if (cmd === 'dashboard') {
  const { dashboard } = await import('./dashboard/server.js');
  const { prepareDashboard } = await import('./dashboard/options.js');
  try {
    const { open, security } = await prepareDashboard(args.slice(1));
    if (security) console.log('SecurityWatch saved for future reviews · ' + security);
    await dashboard(open);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
} else if (cmd === '--version' || cmd === '-v') {
  const { readFile } = await import('node:fs/promises');
  console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
} else if (cmd === 'daemon') {
  await startDaemon();
} else if (cmd === 'service' && sub === 'install') {
  const { installService } = await import('./service.js');
  console.log(`service installed: ${await installService()}`);
} else if (cmd !== undefined) {
  process.stderr.write(unknownCommand(args));
  process.exitCode = 1;
} else {
  const { runTui } = await import('./tui/run.js');
  await runTui();
}
