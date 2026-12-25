import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { saveConfig, DEFAULT_CONFIG } from '../config.js';
import { claimWatcher } from '../daemon/one-watcher.js';
import { createLogger } from '../daemon/log.js';
import { snapshot, type Snapshot } from './github.js';
import { serve } from './server.js';

let tmp: string;
let watcher: net.Server | undefined;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-none-'));
  vi.stubEnv('PRWATCH_HOME', tmp);
  vi.stubEnv('PATH', tmp);
  await saveConfig({ ...DEFAULT_CONFIG, repos: [] });
});
afterEach(async () => {
  await new Promise<void>((r) => (watcher ? watcher.close(() => r()) : r()));
  watcher = undefined;
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});
/** Holds the same socket as `prw daemon`. */
const startWatcher = async () => {
  const claim = await claimWatcher();
  if (typeof claim === 'string') throw new Error(claim);
  watcher = claim;
  createLogger()('daemon started');
};
const lastTick = (minutesAgo: number) => fs.writeFile(path.join(tmp, 'state.json'),
  JSON.stringify({ lastTickAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), repos: {} }));

it('says how to start the watcher when it does not run', async () => {
  expect((await snapshot()).noReviews).toBe('New PRs get no review now. Start the watcher: prw daemon');
  await lastTick(60);
  expect((await snapshot()).noReviews).toContain('prw daemon');
});

it('says nothing when the watcher runs', async () => {
  await startWatcher();
  expect(await snapshot()).not.toHaveProperty('noReviews');
});

it('counts a recent check, because a watcher from an old version has no socket', async () => {
  await lastTick(1);
  expect(await snapshot()).not.toHaveProperty('noReviews');
});

it('says when the watcher is an old version, and Refresh works after the restart', async () => {
  vi.stubEnv('HOME', tmp);
  await lastTick(1);
  const { server, url } = await serve();
  try {
    const get = async () => (await fetch(url + 'api')).json();
    expect((await get()).warnings).toEqual(['The watcher is an old version. Stop it, then run: prw daemon']);
    await startWatcher();
    expect((await get()).warnings).toEqual([]);
  } finally {
    server.close();
  }
});

it('says what to fix when the watcher runs but cannot review, until it works again', async () => {
  await startWatcher();
  const log = createLogger();
  log('poll failed, will retry: claude is signed out. Run claude and sign in');
  expect((await snapshot()).noReviews).toBe(
    'New PRs get no review now. First, fix this: claude is signed out. Run claude and sign in');
  log('polling again');
  expect(await snapshot()).not.toHaveProperty('noReviews');
});

it('checks again at once, so Refresh works as soon as the watcher starts', async () => {
  const good: Snapshot = {
    at: new Date().toISOString(), lastTick: null, repos: ['a/one'], warnings: [], jobs: [], merged: [], open: [], mode: 'off',
  };
  const load = vi.fn(async (): Promise<Snapshot> => good);
  load.mockResolvedValueOnce({ ...good, noReviews: 'Start the watcher: prw daemon' });
  const { server, url } = await serve(load);
  try {
    const get = async () => (await fetch(url + 'api')).json();
    expect((await get()).noReviews).toContain('prw daemon');
    expect(await get()).toEqual(good);
  } finally {
    server.close();
  }
});

it('warns about a wrong setting name', async () => {
  await fs.writeFile(path.join(tmp, 'config.json'), '{"repos": [], "securty": "full"}');
  expect((await snapshot()).warnings).toEqual(['config.json: "securty" is not a setting. Did you mean "security"?']);
});

it('reads the settings again at once, so Refresh works as soon as the name is correct', async () => {
  await startWatcher();
  await fs.writeFile(path.join(tmp, 'config.json'), '{"repos": [], "securty": "full"}');
  const { server, url } = await serve();
  try {
    const get = async () => (await fetch(url + 'api')).json();
    expect((await get()).warnings).toHaveLength(1);
    await fs.writeFile(path.join(tmp, 'config.json'), '{"repos": [], "security": "full"}');
    expect(await get()).toMatchObject({ warnings: [], mode: 'full' });
  } finally {
    server.close();
  }
});
