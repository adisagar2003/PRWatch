import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { claimWatcher, oldWatcher } from './one-watcher.js';
import { installedVersion } from '../version.js';

let tmp: string;
const open: net.Server[] = [];
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-one-'));
  vi.stubEnv('PRWATCH_HOME', path.join(tmp, 'home'));
});
afterEach(async () => {
  for (const s of open.splice(0)) s.close();
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});
const claim = async () => {
  const result = await claimWatcher();
  if (typeof result === 'object') open.push(result);
  return result;
};

it('lets one watcher run, also when several start together', async () => {
  const results = await Promise.all([claim(), claim(), claim(), claim()]);
  expect(results.filter((r) => typeof r === 'object')).toHaveLength(1);
  expect(results.filter((r) => r === 'taken')).toHaveLength(3);
  expect(await claim()).toBe('taken');
});

it('takes over after a crash that left the socket file', async () => {
  const file = path.join(tmp, 'home', 'daemon.sock');
  await fs.mkdir(path.dirname(file));
  const child = spawn(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(file)}, () => console.log('up'))`]);
  await new Promise((r) => child.stdout.once('data', r));
  expect(await claim()).toBe('taken');
  const closed = new Promise((r) => child.once('close', r));
  child.kill('SIGKILL');
  await closed;
  await fs.access(file); // The crash left it.
  const results = await Promise.all([claim(), claim(), claim()]);
  expect(results.filter((r) => typeof r === 'object')).toHaveLength(1);
  expect(await fs.readdir(path.dirname(file))).toEqual(['daemon.sock']);
});

it('says so when it cannot check, so the watcher can still run', async () => {
  vi.stubEnv('PRWATCH_HOME', path.join(tmp, 'long'.repeat(40)));
  expect(await claim()).toBe('unknown');
});

describe('oldWatcher', () => {
  const OLD = 'The watcher is an old version. Stop it, then run: prw daemon';
  const recent = () => new Date().toISOString();
  const file = () => path.join(tmp, 'home', 'daemon.sock');
  /** A watcher of another version. */
  const other = async (answer: (socket: net.Socket) => void) => {
    await fs.mkdir(path.join(tmp, 'home'));
    const server = net.createServer(answer);
    open.push(server);
    await new Promise<void>((r) => server.listen(file(), r));
  };
  beforeEach(() => vi.stubEnv('HOME', tmp)); // No service.

  it('says nothing when the watcher has the installed version, or when none runs', async () => {
    expect(await oldWatcher(null, 3)).toBeUndefined();
    expect(await oldWatcher(new Date(0).toISOString(), 3)).toBeUndefined();
    await claim();
    expect(await oldWatcher(recent(), 3)).toBeUndefined();
  });

  it('finds a watcher that started before an update', async () => {
    await other((s) => s.end('0.0.1'));
    expect(await oldWatcher(recent(), 3)).toBe(OLD);
    expect(installedVersion()).not.toBe('0.0.1');
  });

  it('finds a watcher that does not tell its version', async () => {
    await other((s) => s.destroy());
    expect(await oldWatcher(recent(), 3)).toBe(OLD);
  });

  it('finds version 1.2.0, which has no socket but checked a moment ago', async () => {
    await fs.mkdir(path.join(tmp, 'home'));
    expect(await oldWatcher(recent(), 3)).toBe(OLD);
  });

  it('says nothing when this system cannot make a socket, because a new watcher has none too', async () => {
    const listen = vi.spyOn(net.Server.prototype, 'listen').mockImplementation(function (this: net.Server) {
      queueMicrotask(() => this.emit('error', Object.assign(new Error('no'), { code: 'EACCES' })));
      return this;
    });
    try {
      expect(await claim()).toBe('unknown');
      expect(await oldWatcher(recent(), 3)).toBeUndefined();
    } finally {
      listen.mockRestore();
    }
    expect(await oldWatcher(recent(), 3)).toBe(OLD);
    expect(await fs.readdir(path.join(tmp, 'home'))).toEqual([]); // The check leaves no file.
  });

  it('says how to restart the service', async () => {
    for (const p of ['.config/systemd/user/prwatch.service', 'Library/LaunchAgents/com.prwatch.daemon.plist', 'home/config.json']) {
      await fs.mkdir(path.join(tmp, path.dirname(p)), { recursive: true });
      await fs.writeFile(path.join(tmp, p), '');
    }
    expect(await oldWatcher(recent(), 3)).toBe('The watcher is an old version. Run: prw service install');
  });
});
