import { expect, it } from 'vitest';
import { list, mergedRow, proofType, readProof } from './github.js';
import { period } from '../../dashboard/stats.js';
import { route } from './server.js';

const at = '2026-01-03T08:00:00Z';
const row = {
  title: 'Fix docs',
  author: { login: 'me' },
  createdAt: '2026-01-03T06:00:00Z',
  mergedAt: at,
  number: 1,
  mergeCommit: { oid: 'a'.repeat(40) },
  files: { nodes: [{ path: 'docs/proof/../private.png' }] },
  reviews: {
    nodes: [
      { author: { login: 'me' }, submittedAt: at },
      { author: { login: 'dev' }, submittedAt: '2026-01-03T07:00:00Z' },
    ],
  },
};
const item = mergedRow('dev/project', row);
it('selects a non-author review and only pinned media under docs/proof', async () => {
  expect(item.review).toBe('2026-01-03T07:00:00Z');
  expect(item.preview).toBeUndefined();
  expect(
    mergedRow(item.repo, { ...row, files: { nodes: [{ path: 'docs/proof/a/preview.png' }] } }).preview,
  ).toContain('preview.png');
  await expect(readProof({ ...item, preview: 'docs/proof/../secret.png' })).rejects.toThrow('invalid proof');
  expect(proofType(Buffer.from('<html>'))).toBeUndefined();
  expect(proofType(Buffer.from('GIF89a'))).toBe('image/gif');
});
it('pages recent updates and drops old merges even if recently edited', async () => {
  let i = 0;
  const result = await list(item.repo, 'MERGED', Date.parse(at), async (args) => {
    if (i++) expect(args).toContain('cursor=more');
    const nodes = [{ ...row, updatedAt: at, mergedAt: i === 1 ? '2024-12-31T00:00:00Z' : at }];
    return JSON.stringify({
      data: {
        repository: {
          defaultBranchRef: { name: 'main' },
          pullRequests: {
            nodes,
            pageInfo: { hasNextPage: i === 1, endCursor: 'more' },
          },
        },
      },
    });
  });
  expect(i).toBe(2);
  expect(result.nodes).toHaveLength(1);
});
it('compares UTC calendar windows with empty days and excludes missing review times', () => {
  const rows = [item, { ...item, review: null }, { ...item, merged: '2025-12-27T23:59:00Z', review: null }];
  const current = period(rows, at, 7, 0, true, [item.repo]);
  expect(current.total).toBe(2);
  expect(current.med).toBe(60);
  expect(current.rows[0].med).toBeNull();
  expect(period(rows, at, 7, 7, true, [item.repo])).toMatchObject({ total: 1, med: null });
  expect(period(rows, at, 7, 0, false, [item.repo]).med).toBe(120);
});
it('restricts the dashboard to its own host, session and known resources', () => {
  const allow = (path: string, method = 'GET', host = '127.0.0.1:45', site = 'same-origin') =>
    route(method, host, site, path, 45, 'secret');
  expect(allow('/secret/')).toBe('index.html');
  expect(allow('/secret/api')).toBe('api');
  expect(allow('/secret/theme.js')).toBe('theme.js');
  expect(allow('/secret/lighthouse.js')).toBe('lighthouse.js');
  expect(allow('/secret/api', 'POST')).toBeNull();
  expect(allow('/secret/api', 'GET', 'other:45')).toBeNull();
  expect(allow('/secret/api', 'GET', undefined, 'cross-site')).toBeNull();
  expect(allow('/secret/../package.json')).toBeNull();
  expect(allow('/api')).toBeNull();
  expect(allow('/secret/proof/https://example.org/')).toBeNull();
});
