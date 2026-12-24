import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { claimWatcher } from './one-watcher.js';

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
