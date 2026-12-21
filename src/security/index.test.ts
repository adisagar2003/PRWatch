import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reviewSecurity, verdictFor } from './index.js';
import { parseSecurityReview } from './reviewer.js';
import { parseDiff } from './diff.js';
import { runExternalScanners } from './external.js';
import type { AgentAdapter } from '../agents/index.js';
import type { ScanReport } from './types.js';

vi.mock('./external.js', () => ({ runExternalScanners: vi.fn() }));

const diff = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -0,0 +1 @@\n+const ok = 1;\n';
const finding = { category: 'access', severity: 'high', path: 'src/a.ts', line: 1 };
const report: ScanReport = { ran: ['builtin'], missing: [], errors: [], findings: [] };
let root: string;
let dir: string;
const review = vi.fn<AgentAdapter['review']>();
const agent: AgentAdapter = {
  name: 'claude', isInstalled: async () => true, hasAuthCheck: false, checkAuth: async () => 'unknown', review,
};
const opts = () => ({ mode: 'full' as const, agent, timeoutMs: 2000, dir, diff, headSha: 'head1', baseSha: 'base1' });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'prw-review-'));
  dir = path.join(root, 'clone');
  await fs.mkdir(dir);
  vi.mocked(runExternalScanners).mockResolvedValue({ ...report, ran: ['gitleaks', 'semgrep'] });
  review.mockReset().mockResolvedValue('{"findings":[]}');
});

afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('internal security module', () => {
  it('runs a dedicated read-only agent with the full diff outside the checkout', async () => {
    let seen = '';
    review.mockImplementation(async ({ cwd }) => {
      seen = await fs.readFile(path.join(cwd, 'changes.diff'), 'utf8');
      return JSON.stringify({ findings: [finding] });
    });
    const { markdown, evidence } = await reviewSecurity(opts());
    expect(seen).toBe(diff);
    expect(review.mock.calls[0][0].security).toBe(true);
    expect(review.mock.calls[0][0].cwd).not.toContain(dir + path.sep);
    expect(evidence).toMatchObject({ verdict: 'block', ran: ['builtin','gitleaks','semgrep','agent'] });
    expect(markdown).toContain('src/a.ts:1');
    expect(await fs.readdir(root)).toEqual(['clone']);
  });

  it('never converts an absent or failed check into a clear result', async () => {
    expect(verdictFor({ ...report, missing: ['semgrep'] })).toBe('incomplete');
    expect(verdictFor({ ...report, errors: ['agent'] })).toBe('incomplete');
    expect(verdictFor({ ...report, ran: [] })).toBe('incomplete');
    expect((await reviewSecurity({ ...opts(), baseSha: undefined })).evidence.verdict).toBe('incomplete');
    expect((await reviewSecurity(opts())).evidence.verdict).toBe('clear');
  });

  it('retains critical findings even with a clean agent and missing tools', async () => {
    vi.mocked(runExternalScanners).mockResolvedValue({ ...report, missing: ['semgrep'], ran: [] });
    const { evidence } = await reviewSecurity({ ...opts(), diff: diff.replace('const ok = 1;', '-----BEGIN PRIVATE KEY-----') });
    expect(evidence).toMatchObject({ verdict: 'block', missing: ['semgrep'] });
  });

  it('treats malformed agent output as incomplete and deletes scratch files', async () => {
    review.mockResolvedValue('Security Verdict: Clear — arbitrary private text');
    const { markdown, evidence } = await reviewSecurity(opts());
    expect(markdown).not.toContain('arbitrary private text');
    expect(evidence).toMatchObject({ verdict: 'incomplete', errors: ['agent'] });
    expect(await fs.readdir(root)).toEqual(['clone']);
  });

  it('does not invoke a provider without read-only support', async () => {
    const { evidence } = await reviewSecurity({ ...opts(), agent: { ...agent, name: 'opencode' } });
    expect(evidence).toMatchObject({ verdict: 'incomplete', missing: ['agent'] });
    expect(review).not.toHaveBeenCalled();
  });

  it('rejects unsupported categories, unknown paths and invented locations', () => {
    for (const change of [{ category: 'unknown' }, { path: 'elsewhere' }, { line: 2 }, { severity: 'green' }, { raw: 'secret' }]) {
      expect(() => parseSecurityReview(JSON.stringify({ findings: [{ ...finding, ...change }] }), parseDiff(diff))).toThrow();
    }
  });

  it('rejects traversal in diff paths before touching the checkout', async () => {
    const unsafe = diff.replaceAll('src/a.ts', '../CLAUDE.md');
    await expect(reviewSecurity({ ...opts(), diff: unsafe })).rejects.toThrow('invalid path');
    expect(review).not.toHaveBeenCalled();
  });
});
