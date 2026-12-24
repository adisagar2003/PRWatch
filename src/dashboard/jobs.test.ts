import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { saveConfig, DEFAULT_CONFIG } from '../config.js';
import { runReviewJob } from '../daemon/job.js';
import { createLogger, parseLog, tailLog } from '../daemon/log.js';
import { recordHistory, saveState, type ReviewRecord, type State } from '../state.js';
import type { ForgeAdapter, PR } from '../forge/types.js';
import { jobReason } from './jobs.js';
import { snapshot } from './github.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-jobs-'));
  vi.stubEnv('PRWATCH_HOME', tmp);
  vi.stubEnv('PATH', tmp);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});

const log = (at: string, text: string) => ({ at: new Date(`2026-01-01T${at}Z`), text });
const job = (over: Partial<ReviewRecord> = {}) => ({
  repo: 'a/b', pr: 4, at: '2026-01-01T10:01:00.000Z', durationMs: 60_000, outcome: 'failed' as const, ...over,
});

it('finds the reason of one job, by its PR and its time', () => {
  const entries = [
    log('09:00:00', 'FAILED a/b#4: too early'),
    log('10:00:30', 'FAILED a/b#44: another PR'),
    log('10:00:40', 'FAILED c/b#4: another repo'),
    log('10:00:59', 'FAILED a/b#4: timed out after 10 min'),
    log('10:05:00', 'FAILED a/b#4: too late'),
  ];
  expect(jobReason(entries, job())).toBe('timed out after 10 min');
  expect(jobReason(entries, job({ outcome: 'posted' }))).toBeUndefined();
  expect(jobReason(entries, job({ at: '2026-01-01T08:00:00.000Z' }))).toBeUndefined();
  expect(jobReason([log('10:00:10', 'skip a/b#4: no longer open')], job({ outcome: 'skipped' }))).toBe('no longer open');
});

it('keeps a long reason short', () => {
  const reason = jobReason([log('10:00:59', 'FAILED a/b#4: ' + 'x'.repeat(5000))], job())!;
  expect(reason.length).toBeLessThanOrEqual(200);
  expect(reason).toMatch(/…$/);
});

it('works with the log of the real review job, up to the dashboard', async () => {
  const pr: PR = { number: 4, title: 'Add login', body: '', createdAt: '2026-01-01T00:00:00Z',
    headRef: 'b', headSha: 'sha1', baseRef: 'main', fromFork: false, author: 'dev' };
  const forge = { isOpen: async () => true, hasMarkerComment: async () => false,
    clone: async () => { throw new Error('clone failed: no space left'); } } as unknown as ForgeAdapter;
  const agent = { name: 'claude' } as Parameters<typeof runReviewJob>[0]['agent'];
  const started = Date.now();
  const outcome = await runReviewJob(
    { forge, agent, cacheRoot: path.join(tmp, 'cache'), timeoutMs: 1000, log: createLogger() }, 'a/b', pr);
  const state: State = { lastTickAt: null, repos: {} };
  const at = Date.now();
  recordHistory(state, { repo: 'a/b', pr: 4, title: pr.title, author: 'dev', kind: 'review', rereview: false,
    at: new Date(at).toISOString(), durationMs: at - started, outcome: outcome as 'failed' });
  await saveState(state);
  await saveConfig({ ...DEFAULT_CONFIG, repos: ['a/b'] });
  expect(parseLog(await tailLog())).not.toEqual([]);
  expect((await snapshot()).jobs).toMatchObject([
    { pr: 4, title: 'Add login', outcome: 'failed', reason: 'clone failed: no space left' },
  ]);
});
