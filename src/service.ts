import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDirs, logsDir } from './paths.js';
import { runCommand } from './run-command.js';

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function launchdPlist(nodeBin: string, scriptPath: string, logsDirPath: string, pathEnv: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.prwatch.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(nodeBin)}</string>
    <string>${xml(scriptPath)}</string>
    <string>daemon</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${xml(logsDirPath)}/launchd.out.log</string>
  <key>StandardErrorPath</key><string>${xml(logsDirPath)}/launchd.err.log</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(pathEnv)}</string></dict>
</dict>
</plist>
`;
}

/** Without quotes, systemd ignores all of PATH after a space. In WSL, PATH has "/mnt/c/Program Files". */
const quoted = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;
/** systemd reads $ as a variable in an argument, but not in the program path. */
const argument = (text: string) => quoted(text).replace(/\$/g, '$$$$');

export function systemdUnit(nodeBin: string, scriptPath: string, pathEnv: string): string {
  return `[Unit]
Description=prwatch PR review daemon

[Service]
ExecStart=${quoted(nodeBin)} ${argument(scriptPath)} daemon
Restart=always
RestartSec=30
Environment=${quoted(`PATH=${pathEnv}`)}

[Install]
WantedBy=default.target
`;
}

/** Replaced in tests. */
export interface System {
  platform: NodeJS.Platform;
  home: string;
  run: (bin: string, args: string[]) => Promise<unknown>;
}

const thisSystem = (): System => ({
  platform: process.platform,
  home: os.homedir(),
  run: (bin, args) => runCommand(bin, args, { timeoutMs: 20_000 }),
});

const serviceFile = ({ platform, home }: System) => platform === 'darwin'
  ? path.join(home, 'Library', 'LaunchAgents', 'com.prwatch.daemon.plist')
  : path.join(home, '.config', 'systemd', 'user', 'prwatch.service');

export const serviceInstalled = (system = thisSystem()): Promise<boolean> =>
  fs.access(serviceFile(system)).then(() => true, () => false);

/** Start the watcher now, and at each login. A second install applies new settings. */
export async function installService(system = thisSystem()): Promise<string> {
  const { platform, run } = system;
  const file = serviceFile(system);
  const mac = platform === 'darwin';
  if (!mac) {
    const works = platform === 'linux' && await run('systemctl', ['--user', 'show-environment']).then(() => true, () => false);
    if (!works) throw new Error('This system cannot run the service. Run prw daemon in a terminal');
  }

  const nodeBin = process.execPath;
  const scriptPath = fileURLToPath(new URL('./index.js', import.meta.url));
  const pathEnv = process.env.PATH ?? '/usr/bin:/bin';
  await ensureDirs();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, mac
    ? launchdPlist(nodeBin, scriptPath, logsDir(), pathEnv)
    : systemdUnit(nodeBin, scriptPath, pathEnv));

  if (mac) {
    await run('launchctl', ['unload', file]).catch(() => {});
    await run('launchctl', ['load', '-w', file]);
  } else {
    await run('systemctl', ['--user', 'daemon-reload']);
    await run('systemctl', ['--user', 'enable', 'prwatch']);
    await run('systemctl', ['--user', 'restart', 'prwatch']);
  }
  return file;
}

/** Stop the watcher, and do not start it at login. False = it was not installed. */
export async function uninstallService(system = thisSystem()): Promise<boolean> {
  if (!(await serviceInstalled(system))) return false;
  const file = serviceFile(system);
  if (system.platform === 'darwin') {
    await system.run('launchctl', ['unload', '-w', file]);
    await fs.rm(file);
  } else {
    await system.run('systemctl', ['--user', 'disable', '--now', 'prwatch']);
    await fs.rm(file);
    await system.run('systemctl', ['--user', 'daemon-reload']);
  }
  return true;
}
