import { describe, it, expect } from 'vitest';
import { summarize, type Pull } from './model.js';
import type { ReviewRecord } from '../state.js';

const repo = 'owner/one';
const pr: Pull = {
  number: 3,
  title: 'Edit help',
  author: { login: 'dev' },
  createdAt: '2026-12-01T00:00:00Z',
  headRefOid: 'head1',
  baseRefOid: 'base1',
  baseRefName: 'main',
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: 'APPROVED',
  files: { nodes: [{ path: 'docs/help.md' }], pageInfo: { hasNextPage: false } },
  additions: 5,
  deletions: 2,
  changedFiles: 1,
  commits: { nodes: [{ commit: { oid: 'head1', statusCheckRollup: { state: 'SUCCESS' } } }] },
};
const record: ReviewRecord = {
  repo,
  pr: 3,
  kind: 'review',
  title: 'Edit help',
  author: 'dev',
  durationMs: 90,
  at: '2026-12-01T00:15:00Z',
  rereview: false,
  outcome: 'posted',
  security: {
    mode: 'full',
    headSha: 'head1',
    baseSha: 'base1',
    verdict: 'clear',
    counts: { high: 0, low: 0, critical: 0, info: 0, medium: 0 },
    ran: ['builtin', 'agent'],
    missing: [],
    errors: [],
  },
};
const item = (changes: Partial<Pull> = {}, records = [record]) =>
  summarize(repo, 'main', { ...pr, ...changes }, records, 'full');
describe('dashboard', () => {
  it('keeps repository identity, head and base separate', () => {
    expect(item().lane).toBe('Ready');
    expect(item({ baseRefOid: 'other' }).security).toBe('Stale');
    expect(item({ headRefOid: 'other' }).lane).not.toBe('Ready');
    expect(item({}, [{ ...record, repo: 'owner/two' }]).security).toBe('Missing');
    expect(item({}, [{ ...record, outcome: 'failed' }]).lane).not.toBe('Ready');
  });
  it('never infers a successful gate from missing evidence', () => {
    expect(item({ commits: { nodes: [] } }).lane).not.toBe('Ready');
    expect(item({ reviewDecision: 'REVIEW_REQUIRED' }).lane).not.toBe('Ready');
    expect(item({ isDraft: true }).lane).toBe('Draft');
    expect(item({ mergeStateStatus: 'BLOCKED' }).lane).toBe('Blocked');
    expect(item({ baseRefName: 'feature' }).lane).toBe('Blocked');
    expect(summarize(repo, 'main', pr, [], 'off').lane).not.toBe('Ready');
    expect(item({}, [{ ...record, security: { ...record.security!, verdict: 'block' } }]).lane).toBe('Blocked');
  });
  it('escalates sensitive paths and incomplete file lists even with clean checks', () => {
    expect(
      item({ files: { nodes: [{ path: '.github/workflows/ci.yml' }], pageInfo: { hasNextPage: false } } }).risk,
    ).toBe('High');
    expect(item({ changedFiles: 101 }).lane).not.toBe('Ready');
  });
});
