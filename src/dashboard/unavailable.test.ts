import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { saveConfig, DEFAULT_CONFIG } from '../config.js';
import { snapshot, type Snapshot } from './github.js';
import { serve } from './server.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-unavailable-'));
  vi.stubEnv('PRWATCH_HOME', tmp);
  vi.stubEnv('PATH', tmp); // No gh here until a test adds a fake one.
  await saveConfig({ ...DEFAULT_CONFIG, repos: ['a/one', 'a/two'] });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});
const gh = (script: string) => fs.writeFile(path.join(tmp, 'gh'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
const page = JSON.stringify({ data: { repository: {
  defaultBranchRef: { name: 'main' }, pullRequests: { nodes: [], pageInfo: { hasNextPage: false, endCursor: '' } },
} } });

it('says what to fix when gh does not work', async () => {
  const data = await snapshot();
  expect(data.failed).toEqual(['a/one', 'a/two']);
  expect(data.problem).toBe('gh is not installed → https://cli.github.com');
  expect(data.warnings).toEqual([]); // One message is enough.
});

it('names only the repo that failed when gh works', async () => {
  await gh(`case "$*" in "auth status") exit 0;; *name=two*) echo "not found" >&2; exit 1;; *) echo '${page}';; esac`);
  const data = await snapshot();
  expect(data.failed).toEqual(['a/two']);
  expect(data.problem).toBeUndefined();
  expect(data.warnings).toEqual(['a/two · Could not load. Check the repo name and your access.']);
});

it('adds nothing when all repos load', async () => {
  await gh(`echo '${page}'`);
  const data = await snapshot();
  expect(data).not.toHaveProperty('failed');
  expect(data).not.toHaveProperty('problem');
});

it('loads again at once after a failure, and keeps a good result', async () => {
  const good: Snapshot = {
    at: new Date().toISOString(), lastTick: null, repos: ['a/one'], warnings: [], jobs: [], merged: [], open: [], mode: 'off',
  };
  const load = vi.fn(async (): Promise<Snapshot> => good);
  load.mockResolvedValueOnce({ ...good, failed: ['a/one'], problem: 'gh is not logged in' });
  const { server, url } = await serve(load);
  try {
    const get = async () => (await fetch(url + 'api')).json();
    expect((await get()).problem).toBe('gh is not logged in');
    expect(await get()).toEqual(good);
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  } finally {
    server.close();
  }
});
