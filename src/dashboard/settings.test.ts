import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs, { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG, loadConfig, saveConfig } from '../config.js';
import { serve } from './server.js';
import type { Snapshot } from './github.js';

let dir: string;
let app: Awaited<ReturnType<typeof serve>>;
const initial = {
  ...DEFAULT_CONFIG,
  agent: 'codex' as const,
  repos: ['example/project'],
  profile: 'quiet' as const,
};
const original = process.env.PRWATCH_HOME;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'prw-settings-'));
  process.env.PRWATCH_HOME = dir;
  await saveConfig(initial);
  app = await serve(async (): Promise<Snapshot> => ({
    at: new Date().toISOString(),
    lastTick: null,
    repos: initial.repos,
    warnings: [],
    jobs: [],
    merged: [],
    open: [],
    mode: (await loadConfig()).security,
  }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  app?.server.close();
  if (original === undefined) delete process.env.PRWATCH_HOME;
  else process.env.PRWATCH_HOME = original;
  await rm(dir, { recursive: true, force: true });
});

function update(body: unknown, headers: Record<string, string> = {}, url = app.url + 'settings') {
  return fetch(url, {
    method: 'POST',
    headers: { origin: new URL(app.url).origin, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

it('returns coverage, agent and write availability and changes only that mode', async () => {
  const get = async () => (await fetch(app.url + 'settings')).json();
  const snapshot = async () => (await fetch(app.url + 'api')).json();
  expect(await get()).toEqual({ security: 'off', agent: 'codex', readOnly: false });
  expect((await snapshot()).mode).toBe('off');
  for (const [previous, security] of [
    ['off', 'builtin'],
    ['builtin', 'full'],
    ['full', 'off'],
  ]) {
    expect((await update({ previous, security })).status).toBe(200);
    expect(await loadConfig()).toEqual({ ...initial, security });
    expect((await get()).security).toBe(security);
    expect((await snapshot()).mode).toBe(security);
  }
});

it('rejects stale edits and preserves other changes made in the terminal', async () => {
  await saveConfig({ ...initial, notifications: false, security: 'builtin' });
  expect((await update({ previous: 'off', security: 'full' })).status).toBe(409);
  expect((await loadConfig()).security).toBe('builtin');
  expect((await update({ previous: 'builtin', security: 'full' })).status).toBe(200);
  expect(await loadConfig()).toEqual({ ...initial, notifications: false, security: 'full' });
});

it('limits writes to same-origin JSON requests on the private settings URL', async () => {
  const change = { previous: 'off', security: 'full' };
  for (const origin of ['', 'null', 'http://localhost', 'https://example.net']) {
    expect((await update(change, { origin })).status).toBe(403);
  }
  expect((await update(change, { 'Content-Type': 'text/plain' })).status).toBe(415);
  expect((await update(change, {}, new URL('/settings', app.url).href)).status).toBe(404);
  expect((await update(change, {}, app.url + 'api')).status).toBe(404);
  expect(await loadConfig()).toEqual(initial);
});

it('rejects unknown modes, malformed or oversized data and unrelated fields', async () => {
  for (const payload of [
    null,
    [],
    '{',
    { security: 'full' },
    { security: 'auto', previous: 'off' },
    { security: 'builtin', previous: 'off', autoResolveConflicts: true },
  ]) {
    expect((await update(payload)).status).toBe(400);
  }
  expect((await update(' '.repeat(2048))).status).toBe(413);
  expect(await loadConfig()).toEqual(initial);
});

it('does not overwrite a broken config or leak its contents', async () => {
  const file = join(dir, 'config.json');
  await writeFile(file, 'malformed private data');
  const response = await update({ security: 'full', previous: 'off' });
  expect(response.status).toBeGreaterThanOrEqual(500);
  expect(await response.text()).not.toContain('private data');
  expect(await readFile(file, 'utf8')).toBe('malformed private data');
});

it('checks the directory before editing without creating any files', async () => {
  const denied = vi.spyOn(fs, 'access').mockRejectedValueOnce(Object.assign(new Error(dir), { code: 'EPERM' }));
  const response = await fetch(app.url + 'settings');
  expect(await response.json()).toEqual({ security: 'off', agent: 'codex', readOnly: true });
  expect(denied).toHaveBeenCalledWith(dir, expect.any(Number));
  expect(await fs.readdir(dir)).toEqual(['config.json']);
  expect((await (await fetch(app.url + 'settings')).json()).readOnly).toBe(false);
});

it('reports revoked write access without exposing paths or changing the config', async () => {
  for (const code of ['EPERM', 'EACCES', 'EROFS']) {
    vi.spyOn(fs, 'open').mockRejectedValueOnce(Object.assign(new Error(dir), { code }));
    const response = await update({ previous: 'off', security: 'full' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'read_only' });
    expect(await loadConfig()).toEqual(initial);
  }
});

it('distinguishes an in-progress save without deleting the other writer’s file', async () => {
  const lock = join(dir, 'config.json.tmp');
  await writeFile(lock, 'other writer');
  expect((await update({ previous: 'off', security: 'full' })).status).toBe(423);
  expect(await readFile(lock, 'utf8')).toBe('other writer');
  expect(await loadConfig()).toEqual(initial);
});
