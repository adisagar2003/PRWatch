import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { installService, launchdPlist, serviceInstalled, systemdUnit, uninstallService, type System } from './service.js';

describe('service unit generation', () => {
  it('launchd plist runs node <script> daemon and keeps it alive', () => {
    const plist = launchdPlist('/usr/local/bin/node', '/x/dist/index.js', '/home/logs', '/usr/bin:/bin:/opt/homebrew/bin');
    expect(plist).toContain('<string>/usr/local/bin/node</string>');
    expect(plist).toContain('<string>/x/dist/index.js</string>');
    expect(plist).toContain('<string>daemon</string>');
    expect(plist).toContain('<key>KeepAlive</key>');
    expect(plist).toContain('com.prwatch.daemon');
    expect(plist).toContain('/home/logs/launchd.out.log');
    expect(plist).toContain('<key>EnvironmentVariables</key>');
    expect(plist).toContain('<string>/usr/bin:/bin:/opt/homebrew/bin</string>');
  });

  it('systemd unit runs node <script> daemon with restart', () => {
    const unit = systemdUnit('/usr/bin/node', '/x/dist/index.js', '/usr/bin:/bin:/opt/homebrew/bin');
    expect(unit).toContain('ExecStart="/usr/bin/node" "/x/dist/index.js" daemon');
    expect(unit).toContain('Restart=always');
    expect(unit).toContain('Environment="PATH=/usr/bin:/bin:/opt/homebrew/bin"');
  });

  it('keeps a PATH with spaces whole, as in WSL', () => {
    const unit = systemdUnit('/usr/bin/node', '/home/me/my apps/index.js', '/mnt/c/Program Files/Git:/a%b:/c"d\\e:/home/me/.local/bin');
    expect(unit).toContain('Environment="PATH=/mnt/c/Program Files/Git:/a%%b:/c\\"d\\\\e:/home/me/.local/bin"\n');
    expect(unit).toContain('ExecStart="/usr/bin/node" "/home/me/my apps/index.js" daemon\n');
    expect(systemdUnit('/n$1', '/a$b', '/c$d')).toContain('ExecStart="/n$1" "/a$$b" daemon');
    expect(systemdUnit('/n', '/a$b', '/c$d')).toContain('"PATH=/c$d"');
  });

  it('escapes special characters in the launchd file', () => {
    const plist = launchdPlist('/n', '/R&D/<x>/index.js', '/logs', '/R&D/bin');
    expect(plist).toContain('<string>/R&amp;D/&lt;x&gt;/index.js</string>');
    expect(plist).toContain('<string>/R&amp;D/bin</string>');
  });
});

describe('install and uninstall', () => {
  let home: string;
  let ran: string[];
  let fail: (command: string) => boolean;
  const system = (platform: NodeJS.Platform): System => ({
    platform, home,
    run: async (bin, args) => {
      const command = [bin, ...args].join(' ').replace(home, '~');
      ran.push(command);
      if (fail(command)) throw new Error(`${bin} exited 1`);
    },
  });
  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'prwatch-service-'));
    process.env.PRWATCH_HOME = path.join(home, '.prwatch');
    ran = [];
    fail = () => false;
  });
  afterEach(async () => {
    delete process.env.PRWATCH_HOME;
    await fs.rm(home, { recursive: true, force: true });
  });

  it('turns the service on and off with systemd', async () => {
    const linux = system('linux');
    expect(await serviceInstalled(linux)).toBe(false);
    await installService(linux);
    expect(await serviceInstalled(linux)).toBe(true);
    // Restart, so that a new install replaces the old settings of a running watcher.
    expect(ran.slice(-3)).toEqual(['systemctl --user daemon-reload', 'systemctl --user enable prwatch', 'systemctl --user restart prwatch']);
    ran = [];
    expect(await uninstallService(linux)).toBe(true);
    expect(ran).toEqual(['systemctl --user disable --now prwatch', 'systemctl --user daemon-reload']);
    expect(await serviceInstalled(linux)).toBe(false);
    ran = [];
    expect(await uninstallService(linux)).toBe(false);
    expect(ran).toEqual([]);
  });

  it('turns the service on and off with launchd', async () => {
    const mac = system('darwin');
    await installService(mac);
    expect(ran.at(-1)).toBe('launchctl load -w ~/Library/LaunchAgents/com.prwatch.daemon.plist');
    expect(await uninstallService(mac)).toBe(true);
    expect(ran.at(-1)).toBe('launchctl unload -w ~/Library/LaunchAgents/com.prwatch.daemon.plist');
    expect(await serviceInstalled(mac)).toBe(false);
  });

  it('does not say "stopped" when the stop failed', async () => {
    const linux = system('linux');
    await installService(linux);
    fail = (command) => command.includes('disable');
    await expect(uninstallService(linux)).rejects.toThrow('systemctl exited 1');
    expect(await serviceInstalled(linux)).toBe(true);
  });

  it('says what to do when there is no service manager, and leaves no file', async () => {
    fail = () => true;
    for (const platform of ['linux', 'win32'] as const) {
      await expect(installService(system(platform))).rejects.toThrow(/Run prw daemon in a terminal/);
      expect(await serviceInstalled(system(platform))).toBe(false);
    }
  });
});
