import { describe, it, expect } from 'vitest';
import { summarize, type Pull } from './model.js';
import { recordFailure, recordReviewed, MAX_ATTEMPTS, type RepoState, type ReviewRecord } from '../state.js';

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

describe('merge risk policy', () => {
  function classify(path: string, changeType = 'MODIFIED', lines = 10) {
    return item({
      additions: lines, deletions: 0,
      files: { nodes: [{ path, changeType }], pageInfo: { hasNextPage: false } },
    });
  }

  it.each(['src/auth.ts', 'src/permissions/check.ts', 'billing/pay.ts', 'db/migrations/001.sql',
    'main.tf', '.env', 'AGENTS.md', 'src/crypto/key.ts', 'prisma/schema.prisma'])('flags %s', path => {
    expect(classify(path)).toMatchObject({ risk: 'High', lane: 'Needs you', riskReason: expect.stringContaining(path) });
  });

  it.each(['server/router.ts', 'package-lock.json', '.github/ISSUE_TEMPLATE/bug.md',
    'docs/proof/security-settings/mobile.png', 'src/App.tsx', 'src/app.test.ts'])('keeps %s Medium', path => {
    expect(classify(path).risk).toBe('Medium');
  });

  it('limits Low to narrow changes', () => {
    expect(classify('components/button.css').risk).toBe('Low');
    expect(classify('components/button.css', 'DELETED').risk).toBe('Medium');
    expect(classify('docs/help.md', 'RENAMED').risk).toBe('Medium');
    expect(classify('src/app.test.ts', 'ADDED', 100).risk).toBe('Low');
    expect(classify('src/auth/login.test.ts', 'ADDED').risk).toBe('High');
    expect(classify('README.md', 'MODIFIED', 101).risk).toBe('Medium');
    expect(classify('server/router.ts', 'MODIFIED', 3000).risk).toBe('Medium');
  });

  it('keeps partial data out of Ready and preserves known tripwires', () => {
    expect(item({ files: null })).toMatchObject({ risk: 'Unknown', lane: 'Needs you' });
    expect(item({ changedFiles: 101 })).toMatchObject({ risk: 'Unknown', lane: 'Needs you' });
    expect(item({ files: { nodes: [{ path: 'auth/index.ts' }], pageInfo: { hasNextPage: true } } }).risk).toBe('High');
  });
});

describe('what PRWatch did with a PR', () => {
  const watched = (over: Partial<RepoState> = {}): RepoState => ({
    watchStartedAt: '2026-11-01T00:00:00Z', reviewed: [], failed: [], retries: {}, ...over,
  });
  const did = (rs?: RepoState) => summarize(repo, 'main', pr, [], 'off', rs).prwatch;

  it('is done for the newest commit, or only for an older one', () => {
    const rs = watched();
    recordReviewed(rs, 3, 'head1');
    expect(did(rs)).toBe('Done');
    recordReviewed(rs, 3, 'head0');
    expect(did(rs)).toBe('Done for an older commit');
    delete rs.reviewedHeads; // From before PRWatch kept the commit.
    expect(did(rs)).toBe('Done');
  });
  it('says that it failed, and if it tries again', () => {
    const rs = watched();
    recordReviewed(rs, 3, 'head0'); // A review of an older commit does not hide the failure.
    recordFailure(rs, 3, 'head1');
    expect(did(rs)).toBe('Failed · tries again');
    for (let i = 1; i < MAX_ATTEMPTS; i++) recordFailure(rs, 3, 'head1');
    expect(did(rs)).toBe('Failed · a new push tries again');
  });
  it('is not failed after a new push', () => {
    const rs = watched();
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure(rs, 3, 'head0');
    expect(did(rs)).toBe('Not yet');
  });
  it('says when the PR is too old for a review', () => {
    expect(did(watched({ watchStartedAt: '2026-12-02T00:00:00Z' }))).toBe('None · opened before the watch');
    expect(did(watched())).toBe('Not yet');
    expect(did()).toBe('Not yet');
  });
});
