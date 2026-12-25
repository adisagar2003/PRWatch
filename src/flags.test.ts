import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, updateConfig } from './config.js';
import { parseFlags } from './flags.js';
import { nextPr } from '../dashboard/next.js';
import { serve } from './dashboard/server.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-flags-'));
  process.env.PRWATCH_HOME = tmp;
});
afterEach(async () => {
  delete process.env.PRWATCH_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});
const write = (config: unknown) => fs.writeFile(path.join(tmp, 'config.json'), JSON.stringify(config));

it('is off by default', async () => {
  expect((await loadConfig()).flags).toEqual({});
});

it('treats unknown or broken flags as off, and still loads the config', async () => {
  for (const flags of [null, 'next-pr', 7, [], ['next-pr'], { nope: true }, { 'next-pr': 'yes' }, { 'next-pr': 1 }]) {
    expect(parseFlags(flags)).toEqual({});
    await write({ repos: ['a/b'], flags });
    expect(await loadConfig()).toMatchObject({ repos: ['a/b'], flags: {} });
  }
});

it('keeps a flag across unrelated config changes', async () => {
  await write({ flags: { 'next-pr': true } });
  await updateConfig(() => ({ notifications: false }));
  expect((await loadConfig()).flags).toEqual({ 'next-pr': true });
});

it('switches one flag from the dashboard and refuses everything else', async () => {
  const app = await serve(async () => { throw new Error('not used'); });
  const url = app.url + 'flags';
  const post = (body: unknown, origin = new URL(app.url).origin) => fetch(url, {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const row = { name: 'next-pr', label: 'Next PR', hint: expect.any(String) };
    expect(await (await fetch(url)).json()).toEqual({ flags: [{ ...row, on: false }], readOnly: false });
    expect((await post({ name: 'next-pr', on: true })).status).toBe(200);
    expect((await loadConfig()).flags).toEqual({ 'next-pr': true });
    for (const bad of [null, [], { name: 'nope', on: true }, { name: 'next-pr', on: 'yes' },
      { name: 'next-pr', on: false, repos: [] }]) {
      expect((await post(bad)).status).toBe(400);
    }
    expect((await post({ name: 'next-pr', on: false }, 'https://example.net')).status).toBe(403);
    expect((await loadConfig()).flags).toEqual({ 'next-pr': true });
    expect((await post({ name: 'next-pr', on: false })).status).toBe(200);
    expect((await loadConfig()).flags).toEqual({});
  } finally {
    app.server.close();
  }
});

it('picks one next PR: ready, then review, then blocked, oldest first', () => {
  const pr = (number: number, lane: string, created: string) => ({ number, lane, created });
  const blocked = pr(1, 'Blocked', '2026-01-01T00:00:00Z');
  const review = pr(2, 'Needs you', '2026-01-03T00:00:00Z');
  const older = pr(3, 'Needs you', '2026-01-02T00:00:00Z');
  const ready = pr(4, 'Ready', '2026-01-04T00:00:00Z');
  const waiting = pr(5, 'Checking', '2026-01-01T00:00:00Z');
  expect(nextPr([waiting, blocked, review, older, ready])).toEqual({ pr: ready, action: 'Final check' });
  expect(nextPr([waiting, blocked, review, older])).toEqual({ pr: older, action: 'Review' });
  expect(nextPr([waiting, blocked])).toEqual({ pr: blocked, action: 'Fix' });
  expect(nextPr([waiting])).toBeNull();
  expect(nextPr([])).toBeNull();
});
