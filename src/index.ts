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
} else if (cmd === 'service' && (sub === 'install' || sub === 'uninstall')) {
  const { installService, uninstallService } = await import('./service.js');
  try {
    if (sub === 'install') {
      await installService();
      console.log('PRWatch runs now, and starts at login.\nTo stop it: prw service uninstall');
    } else {
      console.log(await uninstallService() ? 'PRWatch stopped. It does not start at login.' : 'The service is not installed.');
    }
  } catch (err) {
    console.error(`prwatch: ${(err as Error).message}`);
    process.exitCode = 1;
  }
} else if (cmd !== undefined) {
  process.stderr.write(unknownCommand(args));
  process.exitCode = 1;
} else {
  const { runTui } = await import('./tui/run.js');
  await runTui();
}
