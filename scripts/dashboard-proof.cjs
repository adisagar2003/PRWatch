// Render the packaged page with synthetic data. No GitHub account, tokens or user state.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');

const now = Date.UTC(2026, 11, 22, 14);
const since = (minutes) => new Date(now - minutes * 60000).toISOString();
const repos = ['sample/Atlas', 'sample/Relay', 'sample/Console'];
const merged = Array.from({ length: 60 }, (_, i) =>
  Array.from({ length: [4, 2, 6, 3, 1, 4, 2, 1, 4, 3, 5, 2, 2, 1, 3, 4, 1][i % 17] }, (_, j) => {
    const offset = 1440 * i + 45 * j;
    return {
      title: [
        'Restore saved filters',
        'Add a branch selector',
        'Retry interrupted syncs',
        'Explain review status',
        'Fix compact navigation',
        'Update quick start',
      ][j],
      number: 600 - i * 10 - j,
      repo: repos[(i + j) % 3],
      merged: since(offset),
      created: since(offset + 75 + ((i * 37) % 150) + 12 * j),
      review: since(offset + 55 + ((i * 18) % 90)),
      head: (600 - i * 10 - j).toString(16).padEnd(40, '0'),
    };
  }),
).flat();
const open = [
  ['Add a search shortcut', 'Checking', 'Checks in progress', 'Running', 'Missing', 'Medium'],
  ['Handle expired sessions', 'Blocked', 'Resolve security findings', 'Pass', 'Block', 'High'],
  ['Refine empty states', 'Needs you', 'Review required', 'Pass', 'Clear', 'Medium'],
  ['Document the export command', 'Ready', 'Checks passed · manual merge', 'Pass', 'Clear', 'Low'],
  ['Paginate project history', 'Checking', 'Checks in progress', 'Running', 'Clear', 'Medium'],
  ['Run tests on Node 22', 'Blocked', 'CI failed', 'Fail', 'Stale', 'High'],
  ['Display author initials', 'Needs you', 'Security · incomplete', 'Pass', 'Incomplete', 'Medium'],
  ['Clarify setup instructions', 'Ready', 'Checks passed · manual merge', 'Pass', 'Clear', 'Low'],
].map(([title, lane, why, ci, security, risk], i) => ({
  title,
  repo: repos[i % 3],
  number: 630 - i,
  created: since(80 + 100 * i),
  author: 'dev',
  head: 'b'.repeat(40),
  base: 'main',
  additions: 14,
  deletions: 2,
  review: 'APPROVED',
  paths: [risk === 'Low' ? 'README.md' : 'src/app.ts'],
  lane,
  why,
  ci,
  security,
  risk,
}));

async function run() {
  const { serve } = await import('../dist/dashboard/server.js');
  const { server, url } = await serve(async () => ({
    at: since(0),
    repos,
    merged,
    open,
    jobs: merged
      .slice(0, 52)
      .map((m, i) => ({
        repo: m.repo,
        pr: m.number,
        at: m.merged,
        outcome: i % 12 ? 'posted' : 'failed',
        durationMs: 47000,
      })),
    warnings: [],
    mode: 'full',
  }));
  let browser;
  try {
    assert.equal((await fetch(new URL('/api', url))).status, 404);
    assert.equal((await fetch(url + 'api', { method: 'POST' })).status, 404);
    await mkdir('proof', { recursive: true });
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(url);
    await page.locator('.tile').first().waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.tile').count(), 8);
    assert.equal(await page.locator('.graph').count(), 2);
    assert.equal(await page.locator('.proof').count(), 6);
    await page.screenshot({ path: 'proof/overview.png', fullPage: true });
    await page.getByRole('button', { name: 'Last 7 days' }).click();
    assert.equal(await page.locator('[data-stack]').count(), 7);
    await page.getByLabel('Time metric').selectOption('1');
    await page.getByRole('button', { name: /Filter High risk/ }).click();
    assert.equal(await page.locator('.tile').count(), 2);
    await page.locator('.tile').first().click();
    await page.getByText('Open on GitHub').waitFor();
    await page.getByText('Back to overview').click();
    await page.getByRole('button', { name: 'Clear active filter' }).click();
    await page.getByLabel('Project', { exact: true }).selectOption(repos[0]);
    assert.equal(await page.locator('.tile').count(), 3);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'proof/mobile.png', fullPage: true });
    await page.locator('.proof').first().click();
    await page.getByText('No preview attached to this merge.').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Dashboard proof passed: local access, charts, ranges, metric, filters, details and merged items.',
    );
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
